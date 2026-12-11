import { describe, expect, it } from "vitest";
import { paymentKeyHash, sameWallet } from "../lib/address";

describe("address helpers", () => {
  it("never throws on invalid addresses", () => {
    expect(paymentKeyHash("nope")).toBe("");
    expect(paymentKeyHash("")).toBe("");
    expect(sameWallet("nope", "nope")).toBe(false);
    expect(sameWallet("", "")).toBe(false);
  });
});
