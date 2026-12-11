import {
  pubKeyAddress,
  resolveScriptHash,
  serializeAddressObj,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  alignDown,
  createDatum,
  escrowScripts,
  hasBundledBlueprint,
  payoutsFor,
  sameKey,
  type SettingsRef,
  tokenNameFor,
} from "./contract.js";
import type { EscrowDatum, PaydropConfig } from "./datum.js";
import { termsHash } from "./metadata.js";
import { settingsRefFor } from "./settings.js";

// Offline: script derivation, datum construction and payout math are pure.
const bundled = hasBundledBlueprint();

const addr = (byte: string) => serializeAddressObj(pubKeyAddress(byte.repeat(28)), 0);
const CLIENT = addr("c1");
const FREELANCER = addr("f1");
const FEE = addr("fe");
const USD = { policy: "75".repeat(28), name: "74555344" };

const CONFIG: PaydropConfig = {
  pauseProtocol: false,
  feeBps: 150n,
  disputeFeeBps: 300n,
  feeAddress: FEE,
  arbiters: ["a1", "a2", "a3"].map((b) => b.repeat(28)),
  arbiterThreshold: 2n,
  disputeTimeout: 1_209_600_000n,
};

function settingsRef(outputIndex: number): SettingsRef {
  return settingsRefFor(
    {
      seedUtxo: { txHash: "00".repeat(32), outputIndex },
      authKeyHash: "00".repeat(28),
      applyDelay: 0,
    },
    0,
  );
}

const TERMS = { title: "Site", milestones: [{ title: "A", description: "a" }, { title: "B", description: "b" }] };

const DATUM: EscrowDatum = createDatum({
  config: CONFIG,
  client: CLIENT,
  freelancer: FREELANCER,
  asset: USD,
  reviewPeriod: 10_000n,
  milestones: [
    { amount: 1000n, deadline: 100_000n },
    { amount: 2000n, deadline: 200_000n },
  ],
  terms: TERMS,
});

const withStatus = (d: EscrowDatum, i: number, status: EscrowDatum["milestones"][number]["status"]) => ({
  ...d,
  milestones: d.milestones.map((m, j) => (j === i ? { ...m, status } : m)),
});

describe("PaydropContract (offline)", () => {
  it.runIf(bundled)("derives the escrow policy id and script address", () => {
    const s = escrowScripts(settingsRef(0), "preview");
    expect(s.policyId).toBe(resolveScriptHash(s.cbor, "V3"));
    expect(s.address.startsWith("addr_test1w")).toBe(true);
  });

  it.runIf(bundled)("binds the escrow to the Settings instance", () => {
    expect(escrowScripts(settingsRef(1), "preview").policyId).not.toBe(
      escrowScripts(settingsRef(0), "preview").policyId,
    );
  });

  it("names the thread token like Aiken's token_name_for", () => {
    expect(tokenNameFor({ txHash: "00".repeat(32), outputIndex: 0 })).toBe(
      "a2e5e227858e84f1a8f9b0c1246e6cbc9336d707d43ba43d0e1cb7c51c45f4c9",
    );
    expect(tokenNameFor({ txHash: "11".repeat(32), outputIndex: 300 })).toBe(
      "b3b04ef1581f4579c4d02f71b2af0f03e00e72b6712f88c72131925a73266d9a",
    );
  });

  it("builds the create datum with the fees of the Settings config", () => {
    expect(DATUM).toEqual({
      client: CLIENT,
      freelancer: FREELANCER,
      assetPolicy: USD.policy,
      assetName: USD.name,
      termsHash: termsHash(TERMS),
      feeBps: 150n,
      disputeFeeBps: 300n,
      feeAddress: FEE,
      disputeTimeout: 1_209_600_000n,
      reviewPeriod: 10_000n,
      accepted: false,
      milestones: [
        { amount: 1000n, deadline: 100_000n, status: { kind: "Pending" } },
        { amount: 2000n, deadline: 200_000n, status: { kind: "Pending" } },
      ],
    });
  });

  it("pays an approved milestone minus the fee", () => {
    const d = withStatus(DATUM, 0, { kind: "Delivered", at: 1n });
    expect(payoutsFor(d, { kind: "Approve", i: 0 })).toEqual({
      paid: 1000n,
      payouts: [
        { address: FREELANCER, qty: 985n },
        { address: FEE, qty: 15n },
      ],
    });
  });

  it("splits a 70/30 resolution after the dispute fee", () => {
    const d = withStatus(DATUM, 0, { kind: "Disputed", at: 1n });
    expect(payoutsFor(d, { kind: "Resolve", i: 0, toFreelancer: 679n })).toEqual({
      paid: 1000n,
      payouts: [
        { address: FREELANCER, qty: 669n },
        { address: CLIENT, qty: 291n },
        { address: FEE, qty: 40n },
      ],
    });
  });

  it("halves an expired dispute, floor to the freelancer", () => {
    const d = withStatus(
      { ...DATUM, milestones: [{ ...DATUM.milestones[0]!, amount: 1001n }, DATUM.milestones[1]!] },
      0,
      { kind: "Disputed", at: 1n },
    );
    expect(payoutsFor(d, { kind: "DisputeTimeout", i: 0 })).toEqual({
      paid: 1001n,
      payouts: [
        { address: FREELANCER, qty: 493n },
        { address: CLIENT, qty: 501n },
        { address: FEE, qty: 7n },
      ],
    });
  });

  it("merges dues to one address (fee address = freelancer)", () => {
    const d = withStatus({ ...DATUM, feeAddress: FREELANCER }, 0, { kind: "Delivered", at: 1n });
    expect(payoutsFor(d, { kind: "Approve", i: 0 })).toEqual({
      paid: 1000n,
      payouts: [{ address: FREELANCER, qty: 1000n }],
    });
  });

  it("refunds and withdraws to the client", () => {
    expect(payoutsFor(DATUM, { kind: "Refund", i: 1 })).toEqual({
      paid: 2000n,
      payouts: [{ address: CLIENT, qty: 2000n }],
    });
    expect(payoutsFor(DATUM, { kind: "Withdraw" })).toEqual({
      paid: 3000n,
      payouts: [{ address: CLIENT, qty: 3000n }],
    });
  });

  it("withdraws only what was not refunded", () => {
    const d = withStatus(DATUM, 0, { kind: "Refunded" });
    expect(payoutsFor(d, { kind: "Withdraw" })).toEqual({
      paid: 2000n,
      payouts: [{ address: CLIENT, qty: 2000n }],
    });
  });

  it("aligns a time down to a slot start", () => {
    const slots = { zeroTime: 1_000, zeroSlot: 0, slotLength: 1_000 };
    expect(alignDown(5_999, slots)).toBe(5_000);
    expect(alignDown(6_000, slots)).toBe(6_000);
  });
});

describe("sameKey", () => {
  const withStake = serializeAddressObj(pubKeyAddress("f1".repeat(28), "5a".repeat(28)), 0);
  it("matches addresses sharing a payment key, whatever the stake part", () => {
    expect(sameKey(withStake, FREELANCER)).toBe(true);
    expect(sameKey(FREELANCER, FREELANCER)).toBe(true);
  });
  it("rejects other keys and never throws on garbage", () => {
    expect(sameKey(withStake, CLIENT)).toBe(false);
    expect(sameKey("not-an-address", FREELANCER)).toBe(false);
  });
});
