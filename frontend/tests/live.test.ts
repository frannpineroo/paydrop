import { describe, expect, it } from "vitest";
import { termsHash, type Deployment, type EscrowDatum } from "paydrop-offchain";
import {
  decodeTransactionMetadata,
  findConsumedInputs,
  proposalMatchesDatum,
  viewToContract,
} from "../lib/live";
import { demoContracts } from "../lib/demo";

const proposal = demoContracts()[0];
const terms = {
  title: proposal.title,
  milestones: proposal.milestones.map((m) => ({
    title: m.title,
    description: m.description,
  })),
};
const datum: EscrowDatum = {
  client: proposal.client,
  freelancer: proposal.freelancer,
  assetPolicy: proposal.asset.policy,
  assetName: proposal.asset.name,
  termsHash: termsHash(terms),
  feeBps: 150n,
  disputeFeeBps: 300n,
  feeAddress: proposal.client,
  disputeTimeout: 1209600000n,
  reviewPeriod: BigInt(proposal.reviewPeriod),
  accepted: false,
  milestones: proposal.milestones.map((m) => ({
    amount: BigInt(m.amount),
    deadline: BigInt(m.deadline),
    status: { kind: "Pending" },
  })),
};
const deployment = { tUSDPolicy: proposal.asset.policy } as Deployment;
const view = {
  datum,
  tokenName: "a".repeat(64),
  ref: { txHash: "b".repeat(64), outputIndex: 0 },
};
describe("on-chain frontend adapter", () => {
  it("reads typed metadata returned by Mesh fromCbor", () => {
    expect(
      decodeTransactionMetadata({
        type: "MAP",
        value: [
          [
            { type: "STRING", value: "action" },
            { type: "STRING", value: "Resolve" },
          ],
          [
            { type: "STRING", value: "milestone" },
            { type: "INT", value: 2n },
          ],
          [
            { type: "STRING", value: "note" },
            {
              type: "LIST",
              value: [
                { type: "STRING", value: "Evidence " },
                { type: "STRING", value: "reviewed" },
              ],
            },
          ],
        ],
      }),
    ).toEqual({
      action: "Resolve",
      milestone: 2n,
      note: ["Evidence ", "reviewed"],
    });
  });
  it("compares amounts, deadlines and the canonical terms hash", () => {
    expect(proposalMatchesDatum(proposal, datum)).toBe(true);
    expect(
      proposalMatchesDatum(proposal, { ...datum, termsHash: "0".repeat(64) }),
    ).toBe(false);
    expect(
      proposalMatchesDatum(proposal, {
        ...datum,
        milestones: datum.milestones.map((m, i) =>
          i === 0 ? { ...m, amount: m.amount + 1n } : m,
        ),
      }),
    ).toBe(false);
    expect(
      proposalMatchesDatum(proposal, { ...datum, client: "another-client" }),
    ).toBe(false);
  });
  it("blocks acceptance when metadata is absent or does not match the datum", () => {
    expect(viewToContract(view, [], deployment).termsVerified).toBe(false);
    const history = [
      {
        action: "Create",
        metadata: { ...terms, title: "Different terms" },
        txHash: "c".repeat(64),
        time: 1,
      },
    ];
    expect(viewToContract(view, history, deployment).termsVerified).toBe(false);
  });
  it("verifies chunked metadata and displays tUSD as native integer units", () => {
    const history = [
      {
        action: "Create",
        metadata: {
          ...terms,
          title: [terms.title.slice(0, 5), terms.title.slice(5)],
        },
        txHash: "c".repeat(64),
        time: 1,
      },
    ];
    const result = viewToContract(view, history, deployment);
    expect(result.termsVerified).toBe(true);
    expect(result.title).toBe(proposal.title);
    expect(result.asset.decimals).toBe(0);
    expect(result.currency).toBe("tUSD");
    expect(result.feeAddress).toBe(datum.feeAddress);
  });
  it("does not label an unknown policy as tUSD", () => {
    expect(
      viewToContract(
        { ...view, datum: { ...datum, assetPolicy: "e".repeat(56) } },
        [],
        deployment,
      ).currency,
    ).toBe("Token");
  });
});

describe("findConsumedInputs", () => {
  const a = "a".repeat(64),
    b = "b".repeat(64),
    c = "c".repeat(64);
  it("reports spent inputs and collateral, skipping unspent and 404", async () => {
    const calls: string[] = [];
    const get = async (path: string) => {
      calls.push(path);
      if (path === `txs/${a}/utxos`)
        return {
          outputs: [
            { output_index: 0, consumed_by_tx: "f".repeat(64) },
            { output_index: 1, consumed_by_tx: null },
          ],
        };
      if (path === `txs/${b}/utxos`)
        return { outputs: [{ output_index: 0, consumed_by_tx: null }] };
      throw Object.assign(new Error("404"), { response: { status: 404 } });
    };
    const stale = await findConsumedInputs(
      {
        inputs: [
          { txHash: a, outputIndex: 0 },
          { txHash: a, outputIndex: 1 },
          { txHash: b, outputIndex: 0 },
          { txHash: c, outputIndex: 0 },
        ],
        collateral: { inputs: [{ txHash: a, outputIndex: 0 }] },
      },
      get,
    );
    expect(stale).toEqual([{ txHash: a, outputIndex: 0 }]);
    expect(calls.sort()).toEqual(
      [`txs/${a}/utxos`, `txs/${b}/utxos`, `txs/${c}/utxos`].sort(),
    );
  });
  it("returns nothing when no collateral and all unspent", async () => {
    const get = async () => ({
      outputs: [{ output_index: 0, consumed_by_tx: null }],
    });
    expect(
      await findConsumedInputs(
        { inputs: [{ txHash: a, outputIndex: 0 }] },
        get,
      ),
    ).toEqual([]);
  });
});
