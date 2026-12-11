import { describe, expect, it } from "vitest";
import { termsHash, type Deployment, type EscrowDatum } from "paydrop-offchain";
import {
  decodeTransactionMetadata,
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
