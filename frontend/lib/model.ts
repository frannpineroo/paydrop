export type Role = "freelancer" | "client" | "arbiter" | "visitor";
export type Status =
  | "Pending"
  | "Delivered"
  | "Disputed"
  | "Paid"
  | "Refunded"
  | "Resolved";
export type Action =
  | "Accept"
  | "Withdraw"
  | "Deliver"
  | "Approve"
  | "ClaimTimeout"
  | "Dispute"
  | "Resolve"
  | "DisputeTimeout"
  | "Refund"
  | "Close";
export type Currency = "ADA" | "tUSD" | "Token";
export type Proposal = {
  version: 1;
  title: string;
  client: string;
  freelancer: string;
  currency: Currency;
  asset: { policy: string; name: string; decimals: number };
  reviewPeriod: number;
  milestones: {
    title: string;
    description: string;
    amount: string;
    deadline: number;
  }[];
};
export type Milestone = Proposal["milestones"][number] & {
  status: Status;
  at?: number;
  proof?: string;
  reason?: string;
  freelancerPayout?: string;
};
export type Contract = Omit<Proposal, "milestones"> & {
  token: string;
  accepted: boolean;
  closed: boolean;
  feeAddress?: string;
  feeBps: number;
  disputeFeeBps: number;
  disputeTimeout: number;
  ref?: { txHash: string; outputIndex: number };
  termsHash?: string;
  termsVerified?: boolean;
  metadataWarning?: string;
  milestones: Milestone[];
  history: { action: string; time: number; note: string; txHash?: string }[];
};
export const DAY = 86_400_000;
export const FINAL: Status[] = ["Paid", "Refunded", "Resolved"];
export const statusText: Record<Status, string> = {
  Pending: "Por entregar",
  Delivered: "En revisión",
  Disputed: "En disputa",
  Paid: "Pagado",
  Refunded: "Reembolsado",
  Resolved: "Resuelto",
};
export const actionText: Record<Action, string> = {
  Accept: "Aceptar contrato",
  Withdraw: "Retirar depósito",
  Deliver: "Registrar entrega",
  Approve: "Aprobar y liberar pago",
  ClaimTimeout: "Reclamar pago",
  Dispute: "Abrir disputa",
  Resolve: "Resolver disputa",
  DisputeTimeout: "Ejecutar reparto 50/50",
  Refund: "Recuperar fondos",
  Close: "Cerrar contrato",
};
export function allowedActions(
  c: Contract,
  m: Milestone | undefined,
  role: Role,
  now: number,
): Action[] {
  if (c.closed || role === "visitor") return [];
  if (!m) {
    if (!c.accepted)
      return role === "client"
        ? ["Withdraw"]
        : role === "freelancer"
          ? ["Accept"]
          : [];
    return role === "client" &&
      c.milestones.every((m) => FINAL.includes(m.status))
      ? ["Close"]
      : [];
  }
  if (!c.accepted) return [];
  if (m.status === "Pending") {
    if (role === "freelancer" && now <= m.deadline) return ["Deliver"];
    if (role === "client" && now > m.deadline) return ["Refund"];
  }
  if (m.status === "Delivered") {
    if (role === "client")
      return now <= (m.at ?? 0) + c.reviewPeriod
        ? ["Approve", "Dispute"]
        : ["Approve"];
    if (role === "freelancer" && now > (m.at ?? 0) + c.reviewPeriod)
      return ["ClaimTimeout"];
  }
  if (m.status === "Disputed") {
    if (role === "arbiter") return ["Resolve"];
    if (
      (role === "client" || role === "freelancer") &&
      now > (m.at ?? 0) + c.disputeTimeout
    )
      return ["DisputeTimeout"];
  }
  return [];
}
export function fee(amount: bigint, bps: number) {
  return (amount * BigInt(bps)) / 10_000n;
}
export function total(c: Pick<Proposal, "milestones">) {
  return c.milestones.reduce((sum, m) => sum + BigInt(m.amount), 0n);
}
export function money(amount: string | bigint, decimals = 6): string {
  const n = BigInt(amount),
    base = 10n ** BigInt(decimals);
  const fraction = (n % base)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");
  return `${(n / base).toLocaleString("es-AR")}${fraction && decimals > 0 ? `,${fraction}` : ""}`;
}
export function parseAmount(value: string, decimals: number): string {
  if (!/^\d+(\.\d+)?$/.test(value))
    throw new Error("Ingresá un monto positivo con punto decimal.");
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals)
    throw new Error(`Usá como máximo ${decimals} decimales.`);
  const amount =
    BigInt(whole) * 10n ** BigInt(decimals) +
    BigInt(fraction.padEnd(decimals, "0") || "0");
  if (amount <= 0n) throw new Error("El monto debe ser mayor que cero.");
  return amount.toString();
}
export const shortAddress = (value: string) =>
  value.length > 24 ? `${value.slice(0, 12)}…${value.slice(-6)}` : value;
export const date = (time: number) =>
  new Intl.DateTimeFormat("es-AR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(time);
export function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "info" in error)
    return String(error.info);
  return "No se pudo completar la operación. Volvé a intentar.";
}
