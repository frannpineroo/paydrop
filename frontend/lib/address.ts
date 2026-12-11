import { deserializeAddress } from "@meshsdk/core";

/** Payment key hash of a bech32 address, or "" if it is invalid or has none. */
export function paymentKeyHash(address: string): string {
  try {
    return deserializeAddress(address).pubKeyHash || "";
  } catch {
    return "";
  }
}

/** True when both addresses are valid and share the same payment key hash. */
export function sameWallet(a: string, b: string): boolean {
  const key = paymentKeyHash(a);
  return Boolean(key) && key === paymentKeyHash(b);
}
