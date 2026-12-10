import { type Proposal } from "./model";

export function validateProposal(raw: unknown): Proposal {
  if (!raw || typeof raw !== "object")
    throw new Error("El link no contiene una propuesta válida.");
  const p = raw as Proposal;
  if (
    p.version !== 1 ||
    typeof p.title !== "string" ||
    !p.title.trim() ||
    p.title.length > 120 ||
    typeof p.client !== "string" ||
    !p.client.trim() ||
    p.client.length > 200 ||
    typeof p.freelancer !== "string" ||
    !p.freelancer.trim() ||
    p.freelancer.length > 200 ||
    p.client === p.freelancer ||
    !["ADA", "tUSD"].includes(p.currency) ||
    !Number.isSafeInteger(p.reviewPeriod) ||
    p.reviewPeriod <= 0 ||
    !p.asset ||
    !Number.isInteger(p.asset.decimals) ||
    p.asset.decimals < 0 ||
    p.asset.decimals > 12 ||
    !/^(|[a-f0-9]{56})$/.test(p.asset.policy) ||
    !/^(?:[a-f0-9]{2}){0,32}$/.test(p.asset.name) ||
    (p.currency === "ADA" &&
      (p.asset.policy !== "" ||
        p.asset.name !== "" ||
        p.asset.decimals !== 6)) ||
    (p.currency === "tUSD" && !p.asset.policy) ||
    !Array.isArray(p.milestones) ||
    p.milestones.length < 1 ||
    p.milestones.length > 20
  ) {
    throw new Error(
      "La propuesta tiene campos inválidos o una versión incompatible.",
    );
  }
  for (const m of p.milestones) {
    if (
      typeof m.title !== "string" ||
      !m.title.trim() ||
      m.title.length > 120 ||
      typeof m.description !== "string" ||
      m.description.length > 2000 ||
      typeof m.amount !== "string" ||
      !/^[1-9]\d{0,24}$/.test(m.amount) ||
      !Number.isSafeInteger(m.deadline) ||
      !Number.isFinite(new Date(m.deadline).getTime()) ||
      m.deadline <= 0
    )
      throw new Error("Hay un hito inválido en la propuesta.");
  }
  return p;
}
export function encodeProposal(proposal: Proposal): string {
  const bytes = new TextEncoder().encode(
    JSON.stringify(validateProposal(proposal)),
  );
  if (bytes.length > 24_000)
    throw new Error("La propuesta es demasiado larga para compartir por link.");
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export function decodeProposal(encoded: string): Proposal {
  if (!encoded || encoded.length > 32_000 || !/^[\w-]+$/.test(encoded))
    throw new Error("El link de propuesta está incompleto o es inválido.");
  try {
    const bytes = Uint8Array.from(
      atob(encoded.replaceAll("-", "+").replaceAll("_", "/")),
      (c) => c.charCodeAt(0),
    );
    return validateProposal(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
    );
  } catch {
    throw new Error(
      "No pudimos leer la propuesta. Pedí un nuevo link al freelancer.",
    );
  }
}
// Compare every agreed field, not just the project title or total amount.
export function proposalMatches(p: Proposal, c: Proposal): boolean {
  return (
    p.client === c.client &&
    p.freelancer === c.freelancer &&
    p.title === c.title &&
    p.currency === c.currency &&
    p.asset.policy === c.asset.policy &&
    p.asset.name === c.asset.name &&
    p.asset.decimals === c.asset.decimals &&
    p.reviewPeriod === c.reviewPeriod &&
    p.milestones.length === c.milestones.length &&
    p.milestones.every((m, i) => {
      const n = c.milestones[i];
      return (
        m.amount === n.amount &&
        m.deadline === n.deadline &&
        m.title === n.title &&
        m.description === n.description
      );
    })
  );
}
