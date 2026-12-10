import { BlockfrostProvider } from "@meshsdk/core";

/** Browser-safe reads through the same-origin proxy; no provider keys here. */
export class PaydropProvider extends BlockfrostProvider {
  constructor(origin: string) {
    super(`${new URL(origin).origin}/api/chain`);
  }
}
