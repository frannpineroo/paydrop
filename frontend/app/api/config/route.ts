import { connection } from "@/lib/server-config";
import * as sdk from "paydrop-offchain";

export const dynamic = "force-dynamic";
export function GET() {
  try {
    const config = connection();
    return Response.json({
      network: config.network,
      local: config.local,
      providerReady: Boolean(config.upstream),
      escrowSdkReady: Reflect.has(sdk, "PaydropContract"),
      // Task 9 is a UI foundation until the escrow builders/deployment land.
      transactionsEnabled: false,
    });
  } catch {
    return Response.json(
      { error: "Revisá CARDANO_NETWORK en el .env raíz." },
      { status: 503 },
    );
  }
}
