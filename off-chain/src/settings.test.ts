import { mConStr0, pubKeyAddress, scriptAddress, serializeAddressObj, serializeData } from "@meshsdk/core";
import { settingsDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { type PaydropConfig, paydropConfigToData } from "./datum.js";
import {
  applyReadiness,
  decodeSettings,
  defaultConfig,
  formatDuration,
  paymentKeyHashOfAddress,
  type SettingsDeployment,
  settingsRefFor,
  validateArbiters,
  withArbiters,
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

describe("arbiter panel admin helpers", () => {
  const H = ["a1", "b2", "c3"].map((b) => b.repeat(28));

  it("accepts a valid panel and lowercases hashes", () => {
    expect(validateArbiters([H[0]!.toUpperCase(), H[1]!], 2n)).toEqual([H[0], H[1]]);
  });

  it.each([
    [[], 1n, /At least one/],
    [["abc"], 1n, /56 hex/],
    [["zz".repeat(28)], 1n, /56 hex/],
    [["a1".repeat(28), "a1".repeat(28)], 1n, /Duplicate/],
    [["a1".repeat(28)], 0n, /Threshold/],
    [["a1".repeat(28)], 2n, /Threshold/],
  ] as const)("rejects %j / %s", (hashes, threshold, msg) => {
    expect(() => validateArbiters([...hashes], threshold)).toThrow(msg);
  });

  it("changes only the panel and threshold", () => {
    const next = withArbiters({ ...CONFIG, pauseProtocol: true }, H, 3n);
    expect(next).toEqual({ ...CONFIG, pauseProtocol: true, arbiters: H, arbiterThreshold: 3n });
  });

  it("reports apply readiness", () => {
    const pending = { config: CONFIG, applyAfter: 1000 };
    const st = { config: CONFIG, pending };
    expect(applyReadiness({ config: CONFIG, pending: null }, 5)).toEqual({ kind: "none" });
    expect(applyReadiness(st, 400)).toEqual({ kind: "wait", remainingMs: 600, applyAfter: 1000 });
    expect(applyReadiness(st, 1000)).toEqual({ kind: "ready" });
    expect(formatDuration(86_400_000 - 60_000)).toBe("23 h 59 min");
  });

  it("derives key hashes from addresses, rejecting scripts", () => {
    const key = "ab".repeat(28);
    const enterprise = serializeAddressObj(pubKeyAddress(key), 0);
    expect(paymentKeyHashOfAddress(enterprise)).toBe(key);
    const based = serializeAddressObj(pubKeyAddress(key, "cd".repeat(28)), 0);
    expect(paymentKeyHashOfAddress(based)).toBe(key);
    const script = serializeAddressObj(scriptAddress("ef".repeat(28)), 0);
    expect(() => paymentKeyHashOfAddress(script)).toThrow(/Script address/);
  });
});
