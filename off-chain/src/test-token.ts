import {
  type BuiltTx,
  deserializeAddress,
  mint,
  type NativeScript,
  resolveNativeScriptHash,
  stringToHex,
  TxBuilder,
} from "@meshsdk/core";

import type { SettingsInput } from "./settings.js";

// "tUSD": a test stablecoin for devnet and preprod demos (real stablecoins are
// not on preprod). Its policy is a native script: the admin wallet's key
// signs. Minted tokens go to the wallet.

export const TEST_TOKEN_NAME = "tUSD" as const;

/** The tUSD minting policy of the wallet whose payment key is `keyHash`. */
export function testTokenPolicy(keyHash: string): { script: NativeScript; policy: string } {
  const script: NativeScript = { type: "sig", keyHash };
  return { script, policy: resolveNativeScriptHash(script) };
}

/** Build the transaction that mints `amount` tUSD (smallest unit) to the wallet. */
export async function mintTestToken(
  input: SettingsInput & { amount: bigint },
): Promise<{ built: BuiltTx; policy: string; name: typeof TEST_TOKEN_NAME; unit: string }> {
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { changeAddress } = await builder.readPayer(input.wallet);
  const { pubKeyHash } = deserializeAddress(changeAddress);
  if (!pubKeyHash) throw new Error("The wallet's change address has no payment key");
  const { script, policy } = testTokenPolicy(pubKeyHash);
  const nameHex = stringToHex(TEST_TOKEN_NAME);
  const built = await builder.build(
    [mint.native({ script, assets: { [nameHex]: input.amount } })],
    { payer: input.wallet },
  );
  return { built, policy, name: TEST_TOKEN_NAME, unit: policy + nameHex };
}
