import { blake2b } from "@noble/hashes/blake2b";

// Paydrop's transaction metadata (spec §5.5): a permanent record of the terms,
// delivery proofs, dispute reasons and arbiter notes. The contract does not
// validate it; it only stores `termsHash(terms)` in the datum. Ledger rules cap
// metadata strings at 64 bytes, so longer strings become arrays of chunks
// (join them to read). No Node-only dependencies.

/** Paydrop's metadata label. */
export const PAYDROP_LABEL = 8463;

/** The full terms of a contract, published at creation. */
export type Terms = {
  title: string;
  milestones: { title: string; description: string }[];
};

/** A metadata string: as is when it fits in 64 bytes, else 64-byte chunks. */
export type MetaText = string | string[];

const encoder = new TextEncoder();

/** Split `s` into chunks of at most 64 UTF-8 bytes, never inside a character. */
export function chunk(s: string): MetaText {
  if (encoder.encode(s).length <= 64) return s;
  const chunks: string[] = [];
  let current = "";
  for (const ch of s) {
    if (encoder.encode(current + ch).length > 64) {
      chunks.push(current);
      current = "";
    }
    current += ch;
  }
  if (current !== "") chunks.push(current);
  return chunks;
}

/** Join a metadata string written by `chunk`. */
export function unchunk(t: MetaText | undefined): string {
  return Array.isArray(t) ? t.join("") : (t ?? "");
}

export function termsMetadata(terms: Terms) {
  return {
    action: "Create",
    title: chunk(terms.title),
    milestones: terms.milestones.map((m) => ({
      title: chunk(m.title),
      description: chunk(m.description),
    })),
  };
}

export function deliveryMetadata(i: number, proof: string) {
  return { action: "Deliver", milestone: i, proof: chunk(proof) };
}

export function disputeMetadata(i: number, reason: string) {
  return { action: "Dispute", milestone: i, reason: chunk(reason) };
}

export function resolveMetadata(i: number, note: string) {
  return { action: "Resolve", milestone: i, note: chunk(note) };
}

/** JSON with object keys sorted at every level. */
function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonicalJson(x)}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/** blake2b-256 (hex) of the terms' canonical JSON: the datum's `terms_hash`. */
export function termsHash(terms: Terms): string {
  const digest = blake2b(encoder.encode(canonicalJson(terms)), { dkLen: 32 });
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}
