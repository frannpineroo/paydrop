// The public record of a Paydrop deployment (`deploy-preprod` writes it to
// ../deployments/<network>.json): script address, policy ids, the Settings NFT
// and the tUSD test token. Public chain data only. No Node-only dependencies.

export type Deployment = {
  network: string;
  settingsPolicy: string;
  settingsTokenName: string;
  settingsAddress: string;
  escrowPolicyId: string;
  escrowAddress: string;
  tUSDPolicy: string;
  txs: { settings: string; tUSD: string };
};

const FIELDS = [
  "network",
  "settingsPolicy",
  "settingsTokenName",
  "settingsAddress",
  "escrowPolicyId",
  "escrowAddress",
  "tUSDPolicy",
] as const;

/** Check a parsed JSON value is a complete `Deployment`. */
export function parseDeployment(value: unknown): Deployment {
  const v = (value ?? {}) as Record<string, unknown>;
  for (const f of FIELDS) {
    if (typeof v[f] !== "string" || v[f] === "") throw new Error(`Deployment is missing ${f}`);
  }
  const txs = (v.txs ?? {}) as Record<string, unknown>;
  if (typeof txs.settings !== "string" || typeof txs.tUSD !== "string") {
    throw new Error("Deployment is missing txs.settings / txs.tUSD");
  }
  return v as unknown as Deployment;
}
