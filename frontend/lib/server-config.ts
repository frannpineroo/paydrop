import "server-only";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parse } from "dotenv";
import {
  parseDeployment,
  escrowScripts,
  type Deployment,
} from "paydrop-offchain";

async function envFile(path: string): Promise<Record<string, string>> {
  try {
    return parse(await readFile(resolve(process.cwd(), path)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
}
export async function connection() {
  const [shared, rootLocal, offchainLocal] = await Promise.all([
    envFile("../.env"),
    envFile("../.env.local"),
    envFile("../off-chain/.env.local"),
  ]);
  const network =
    process.env.CARDANO_NETWORK?.trim() ||
    shared.CARDANO_NETWORK?.trim() ||
    "preprod";
  if (network !== "preview" && network !== "preprod" && network !== "mainnet")
    throw new Error("CARDANO_NETWORK inválida.");
  const indexer = process.env.INDEXER_URL?.trim() || shared.INDEXER_URL?.trim();
  // Only the provider key is reused; mnemonics are never copied or returned.
  const key =
    process.env.DEMETER_API_KEY?.trim() ||
    rootLocal.DEMETER_API_KEY?.trim() ||
    offchainLocal.DEMETER_API_KEY?.trim();
  return {
    network: network as "preview" | "preprod" | "mainnet",
    local: Boolean(indexer),
    upstream:
      indexer ||
      (key
        ? `https://${key}.cardano-${network}.blockfrost-m1.dmtr.host/api/v0`
        : undefined),
  };
}
export async function publicConfig() {
  const config = await connection();
  const deploymentNetwork = config.local ? "devnet" : config.network;
  let deployment: Deployment | undefined,
    unavailable = "";
  try {
    deployment = parseDeployment(
      JSON.parse(
        await readFile(
          resolve(process.cwd(), `../deployments/${deploymentNetwork}.json`),
          "utf8",
        ),
      ),
    );
    if (deployment.network !== deploymentNetwork)
      throw new Error("Red incompatible.");
    const scripts = escrowScripts(
      {
        policyId: deployment.settingsPolicy,
        tokenName: deployment.settingsTokenName,
        address: deployment.settingsAddress,
      },
      config.network,
    );
    if (
      scripts.policyId !== deployment.escrowPolicyId ||
      scripts.address !== deployment.escrowAddress
    )
      throw new Error("Blueprint incompatible.");
  } catch (e) {
    deployment = undefined;
    unavailable =
      (e as NodeJS.ErrnoException).code === "ENOENT"
        ? `No hay despliegue para ${deploymentNetwork}.`
        : "El despliegue no coincide con el blueprint disponible.";
  }
  if (!config.upstream)
    unavailable =
      "Falta el proveedor de red. Configurá DEMETER_API_KEY o iniciá el devnet.";
  return {
    network: config.network,
    local: config.local,
    providerReady: Boolean(config.upstream),
    deployment,
    transactionsEnabled: Boolean(config.upstream && deployment),
    unavailable,
  };
}
