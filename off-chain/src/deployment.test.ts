import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseDeployment } from "./deployment.js";

// The preprod deployment record written by `deploy-preprod`. Skipped until the
// deployment exists.
const FILE = "../deployments/preprod.json";
const deployed = existsSync(FILE);

describe("preprod deployment", () => {
  it("rejects a record with a missing field", () => {
    expect(() => parseDeployment({ network: "preprod" })).toThrow(/missing settingsPolicy/);
  });

  it("accepts a complete record", () => {
    const d = parseDeployment({
      network: "preprod",
      settingsPolicy: "11".repeat(28),
      settingsTokenName: "73657474696e6773",
      settingsAddress: "addr_test1wz",
      escrowPolicyId: "22".repeat(28),
      escrowAddress: "addr_test1wq",
      tUSDPolicy: "33".repeat(28),
      txs: { settings: "44".repeat(32), tUSD: "55".repeat(32) },
    });
    expect(d.escrowPolicyId).toBe("22".repeat(28));
  });

  it.runIf(deployed)("parses deployments/preprod.json and the README lists it", () => {
    const d = parseDeployment(JSON.parse(readFileSync(FILE, "utf-8")));
    expect(d.network).toBe("preprod");
    for (const h of [d.settingsPolicy, d.escrowPolicyId, d.tUSDPolicy]) {
      expect(h).toMatch(/^[0-9a-f]{56}$/);
    }
    expect(d.settingsTokenName).toMatch(/^([0-9a-f]{2})*$/);
    for (const a of [d.settingsAddress, d.escrowAddress]) expect(a).toMatch(/^addr_test1[a-z0-9]+$/);
    for (const tx of [d.txs.settings, d.txs.tUSD]) expect(tx).toMatch(/^[0-9a-f]{64}$/);
    const readme = readFileSync("../README.md", "utf-8");
    expect(readme).toContain(d.escrowPolicyId);
    expect(readme).toContain(d.escrowAddress);
    expect(readme).toContain(d.settingsPolicy);
    expect(readme).toContain(d.tUSDPolicy);
    expect(readme).toContain(d.txs.settings);
    expect(readme).toContain(d.txs.tUSD);
  });
});
