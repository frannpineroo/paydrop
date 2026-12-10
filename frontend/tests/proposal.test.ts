import { describe, expect, it } from "vitest";
import {
  decodeProposal,
  encodeProposal,
  proposalMatches,
} from "../lib/proposal";
import { money, parseAmount } from "../lib/model";
import { demoContracts } from "../lib/demo";

describe("shareable proposal", () => {
  it("round-trips Spanish and emoji through a URL-safe hash without rounding amounts", () => {
    const proposal = {
      ...demoContracts()[0],
      title: "Diseño para Córdoba 🧉",
      milestones: [
        { ...demoContracts()[0].milestones[0], amount: "90071992547409931234" },
      ],
    };
    const encoded = encodeProposal(proposal);
    expect(encoded).toMatch(/^[\w-]+$/);
    expect(decodeProposal(encoded)).toEqual(proposal);
  });
  it("rejects corrupt links, unsupported versions, and fractional smallest-unit amounts", () => {
    expect(() => decodeProposal("not-a-valid-proposal")).toThrow();
    expect(() =>
      encodeProposal({ ...demoContracts()[0], version: 2 as 1 }),
    ).toThrow();
    const p = demoContracts()[0];
    expect(() =>
      encodeProposal({
        ...p,
        milestones: [{ ...p.milestones[0], amount: "1.5" }],
      }),
    ).toThrow();
  });
  it("compares each agreed term even when totals remain the same", () => {
    const p = demoContracts()[0],
      changed = structuredClone(p);
    changed.milestones[0].amount = "450000001";
    changed.milestones[1].amount = "749999999";
    expect(proposalMatches(p, changed)).toBe(false);
    changed.milestones = structuredClone(p.milestones);
    changed.asset.policy = "a".repeat(56);
    expect(proposalMatches(p, changed)).toBe(false);
  });
  it("uses integer units and rejects precision loss", () => {
    expect(money("1", 6)).toBe("0,000001");
    expect(parseAmount("9007199254740993.123456", 6)).toBe(
      "9007199254740993123456",
    );
    expect(() => parseAmount("0.0000001", 6)).toThrow();
    expect(() => parseAmount("-1", 6)).toThrow();
    expect(() => parseAmount("0", 6)).toThrow();
  });
});
