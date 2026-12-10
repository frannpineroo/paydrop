import { describe, expect, it } from "vitest";

import {
  deliveryMetadata,
  disputeMetadata,
  PAYDROP_LABEL,
  resolveMetadata,
  type Terms,
  termsHash,
  termsMetadata,
} from "./metadata.js";

const LONG = "ñ".repeat(100); // 200 bytes of UTF-8

const TERMS: Terms = {
  title: "Landing page " + LONG,
  milestones: [
    { title: "Design", description: "Figma mockups " + LONG },
    { title: "Build", description: "Next.js site" },
  ],
};

function strings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === "object") return Object.values(v).flatMap(strings);
  return [];
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

describe("Paydrop metadata", () => {
  it("uses Paydrop's label", () => {
    expect(PAYDROP_LABEL).toBe(8463);
  });

  it.each([
    ["terms", termsMetadata(TERMS)],
    ["delivery", deliveryMetadata(0, "https://example.com/" + LONG)],
    ["dispute", disputeMetadata(1, LONG)],
    ["resolve", resolveMetadata(2, LONG)],
  ])("chunks every %s string to at most 64 bytes, losslessly", (_, meta) => {
    for (const s of strings(meta)) expect(bytes(s)).toBeLessThanOrEqual(64);
    expect(strings(meta).join("")).toContain(LONG);
  });

  it("hashes terms independently of key order", () => {
    const reordered = JSON.parse(
      JSON.stringify({ milestones: TERMS.milestones.map((m) => ({ description: m.description, title: m.title })), title: TERMS.title }),
    ) as Terms;
    expect(termsHash(reordered)).toBe(termsHash(TERMS));
    expect(termsHash(TERMS)).toMatch(/^[0-9a-f]{64}$/);
    expect(termsHash({ ...TERMS, title: "other" })).not.toBe(termsHash(TERMS));
  });
});
