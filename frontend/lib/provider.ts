import { BlockfrostProvider } from "@meshsdk/core";

/** Browser-safe reads through the same-origin proxy; no provider keys here. */
export class PaydropProvider extends BlockfrostProvider {
  constructor(origin: string) {
    super(`${new URL(origin).origin}/api/chain`);
  }
  // Deliberately gate submissions while the escrow builders are unavailable.
  override async submitTx(_tx: string): Promise<string> {
    throw new Error(
      "Las transacciones de escrow se habilitarán al integrar PaydropContract y su deploy.",
    );
  }
}
