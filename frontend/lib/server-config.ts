import "server-only";

export function connection() {
  const network = process.env.CARDANO_NETWORK?.trim() || "preprod";
  if (!["preview", "preprod", "mainnet"].includes(network))
    throw new Error("CARDANO_NETWORK inválida.");
  const indexer = process.env.INDEXER_URL?.trim();
  const key = process.env.DEMETER_API_KEY?.trim();
  return {
    network,
    local: Boolean(indexer),
    // Keep credentials and local endpoint URLs exclusively on the server.
    upstream:
      indexer ||
      (key
        ? `https://${key}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`
        : undefined),
  };
}
