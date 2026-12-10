import { describe, expect, it } from "vitest";
import { PaydropContract } from "./contract.js";

describe("resolution signer quorum", () => {
  const ref = { txHash: "0".repeat(64), outputIndex: 0 };
  const hashes = ["a".repeat(56), "b".repeat(56), "c".repeat(56)];
  function contract() {
    const sdk = Object.create(PaydropContract.prototype) as PaydropContract;
    sdk.config = async () => ({
      utxo: undefined as never,
      config: {
        pauseProtocol: false,
        feeBps: 150n,
        disputeFeeBps: 300n,
        feeAddress: "",
        arbiters: hashes,
        arbiterThreshold: 2n,
        disputeTimeout: 1n,
      },
    });
    return sdk;
  }
  it("rejects duplicate keys before reading or building a transaction", async () => {
    await expect(
      contract().resolveUnsigned(ref, 0, 1n, "note", [hashes[0], hashes[0]]),
    ).rejects.toThrow("quorum");
  });
  it("rejects non-members even when the requested signer count meets the threshold", async () => {
    await expect(
      contract().resolveUnsigned(ref, 0, 1n, "note", [
        hashes[0],
        "d".repeat(56),
      ]),
    ).rejects.toThrow("quorum");
  });
});
