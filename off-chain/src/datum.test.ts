import {
  deserializeDatum,
  pubKeyAddress,
  serializeAddressObj,
  serializeData,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  decodeEscrowDatum,
  decodePaydropConfig,
  type EscrowAction,
  escrowActionToData,
  type EscrowDatum,
  escrowDatumToData,
  type MintAction,
  mintActionToData,
  type PaydropConfig,
  paydropConfigToData,
} from "./datum.js";

// CBOR vectors produced by Aiken (cbor.serialise of the on-chain types, built
// from on-chain/lib/paydrop/fixtures.ak). Comparing decoded structures, not
// bytes, keeps the check independent of definite/indefinite list encoding.
const CONFIG_CBOR = "D8799FD8799FD87980189619012CD8799FD8799F581CFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFFD87A80FF9F581CA1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1581CA2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2581CA3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3A3FF021A48190800FFFF";
const DATUM_CBOR = "D8799FD8799FD8799F581CC1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1FFD87A80FFD8799FD8799F581CF1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1FFD87A80FF581C75757575757575757575757575757575757575757575757575757575447455534441AA189619012CD8799FD8799F581CFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFEFFD87A80FF1A48190800192710D879809FD8799F010AD87980FFD8799F0214D87A9F0BFFFFD8799F03181ED87B9F0CFFFFD8799F041828D87C80FFD8799F051832D87D80FFD8799F06183CD87E80FFFFFF";
const ACTIONS_CBOR = "9FD87980D87A80D87B9F00FFD87C9F01FFD87D9F02FFD87E9F03FFD87F9F041901F4FFD905009F05FFD905019F06FFD9050280FF";
const MINTS_CBOR = "9FD8799FD8799F5820000000000000000000000000000000000000000000000000000000000000000000FFFFD87A80FF";

const addr = (byte: string) => serializeAddressObj(pubKeyAddress(byte.repeat(28)), 0);
const same = (a: string, b: string) =>
  expect(JSON.parse(JSON.stringify(deserializeDatum(a), big))).toEqual(
    JSON.parse(JSON.stringify(deserializeDatum(b), big)),
  );
const big = (_: string, v: unknown) => (typeof v === "bigint" ? Number(v) : v);

const CONFIG: PaydropConfig = {
  pauseProtocol: false,
  feeBps: 150n,
  disputeFeeBps: 300n,
  feeAddress: addr("fe"),
  arbiters: ["a1", "a2", "a3"].map((b) => b.repeat(28)),
  arbiterThreshold: 2n,
  disputeTimeout: 1_209_600_000n,
};

const DATUM: EscrowDatum = {
  client: addr("c1"),
  freelancer: addr("f1"),
  assetPolicy: "75".repeat(28),
  assetName: "74555344", // "tUSD"
  termsHash: "aa",
  feeBps: 150n,
  disputeFeeBps: 300n,
  feeAddress: addr("fe"),
  disputeTimeout: 1_209_600_000n,
  reviewPeriod: 10_000n,
  accepted: false,
  milestones: [
    { amount: 1n, deadline: 10n, status: { kind: "Pending" } },
    { amount: 2n, deadline: 20n, status: { kind: "Delivered", at: 11n } },
    { amount: 3n, deadline: 30n, status: { kind: "Disputed", at: 12n } },
    { amount: 4n, deadline: 40n, status: { kind: "Paid" } },
    { amount: 5n, deadline: 50n, status: { kind: "Refunded" } },
    { amount: 6n, deadline: 60n, status: { kind: "Resolved" } },
  ],
};

const ACTIONS: EscrowAction[] = [
  { kind: "Accept" },
  { kind: "Withdraw" },
  { kind: "Deliver", i: 0 },
  { kind: "Approve", i: 1 },
  { kind: "ClaimTimeout", i: 2 },
  { kind: "Dispute", i: 3 },
  { kind: "Resolve", i: 4, toFreelancer: 500n },
  { kind: "DisputeTimeout", i: 5 },
  { kind: "Refund", i: 6 },
  { kind: "Close" },
];

const MINTS: MintAction[] = [
  { kind: "Create", seed: { txHash: "00".repeat(32), outputIndex: 0 } },
  { kind: "Burn" },
];

describe("Paydrop datum codecs", () => {
  it("encodes ProtocolSettings { config } like Aiken", () => {
    same(serializeData(paydropConfigToData(CONFIG), "Mesh"), CONFIG_CBOR);
  });

  it("decodes the Aiken config", () => {
    expect(decodePaydropConfig(CONFIG_CBOR)).toEqual(CONFIG);
  });

  it("encodes an EscrowDatum with every Status like Aiken", () => {
    same(serializeData(escrowDatumToData(DATUM), "Mesh"), DATUM_CBOR);
  });

  it("decodes the Aiken EscrowDatum", () => {
    expect(decodeEscrowDatum(DATUM_CBOR)).toEqual(DATUM);
  });

  it("round-trips the datum", () => {
    const accepted = { ...DATUM, accepted: true };
    expect(decodeEscrowDatum(serializeData(escrowDatumToData(accepted), "Mesh"))).toEqual(
      accepted,
    );
  });

  it("encodes every EscrowAction like Aiken", () => {
    same(serializeData(ACTIONS.map(escrowActionToData), "Mesh"), ACTIONS_CBOR);
  });

  it("encodes every MintAction like Aiken", () => {
    same(serializeData(MINTS.map(mintActionToData), "Mesh"), MINTS_CBOR);
  });

  it("rejects a datum that is not an EscrowDatum", () => {
    expect(() => decodeEscrowDatum(CONFIG_CBOR)).toThrow(/EscrowDatum/);
  });
});
