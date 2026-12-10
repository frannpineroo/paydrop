import { mConStr0, pubKeyAddress, serializeAddressObj, serializeData } from "@meshsdk/core";
import { settingsDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { type PaydropConfig, paydropConfigToData } from "./datum.js";
import {
  decodeSettings,
  defaultConfig,
  type SettingsDeployment,
  settingsRefFor,
} from "./settings.js";

const CONFIG: PaydropConfig = {
  pauseProtocol: false,
  feeBps: 150n,
  disputeFeeBps: 300n,
  feeAddress: serializeAddressObj(pubKeyAddress("fe".repeat(28)), 0),
  arbiters: ["a1", "a2", "a3"].map((b) => b.repeat(28)),
  arbiterThreshold: 2n,
  disputeTimeout: 1_209_600_000n,
};

// Offline: Settings script derivation and datum encoding are pure.
const DEPLOYMENT: SettingsDeployment = {
  seedUtxo: {
    txHash: "0000000000000000000000000000000000000000000000000000000000000000",
    outputIndex: 0,
  },
  authKeyHash: "00000000000000000000000000000000000000000000000000000000",
  applyDelay: 0,
};

describe("ProtocolSettings off-chain", () => {
  it("derives the settings NFT and address from a deployment", () => {
    const ref = settingsRefFor(DEPLOYMENT, 0);
    expect(ref.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(ref.tokenName).toBe("73657474696e6773"); // "settings"
    expect(ref.address.startsWith("addr_test")).toBe(true);
  });

  it("binds the instance to its seed UTxO", () => {
    const other = { ...DEPLOYMENT, seedUtxo: { ...DEPLOYMENT.seedUtxo, outputIndex: 1 } };
    expect(settingsRefFor(other, 0).policyId).not.toBe(
      settingsRefFor(DEPLOYMENT, 0).policyId,
    );
  });

  it.each([true, false])("round-trips a config with pause_protocol = %s", (paused) => {
    const current = { ...CONFIG, pauseProtocol: paused };
    const next = { ...CONFIG, pauseProtocol: !paused, feeBps: 100n };
    const cbor = serializeData(
      settingsDatumToData({
        current: paydropConfigToData(current),
        next: paydropConfigToData(next),
        nextApply: 1_700_000_000_000,
      }),
      "Mesh",
    );
    expect(decodeSettings(cbor).state).toEqual({
      config: current,
      pending: { config: next, applyAfter: 1_700_000_000_000 },
    });
  });

  it("decodes a datum with no pending proposal", () => {
    const cbor = serializeData(
      settingsDatumToData({
        current: paydropConfigToData(CONFIG),
        next: null,
        nextApply: null,
      }),
      "Mesh",
    );
    expect(decodeSettings(cbor).state).toEqual({ config: CONFIG, pending: null });
  });

  it("builds the default config from the plan's defaults", () => {
    const c = defaultConfig({ feeAddress: CONFIG.feeAddress, arbiters: CONFIG.arbiters });
    expect(c).toEqual(CONFIG);
  });

  it("rejects a value that is not a ProtocolSettings record", () => {
    const cbor = serializeData(
      settingsDatumToData({ current: mConStr0([5]), next: null, nextApply: null }),
      "Mesh",
    );
    expect(() => decodeSettings(cbor)).toThrow(/not a ProtocolSettings record/);
  });
});
