import { describe, expect, it } from "vitest";

import { deploymentFile, deploymentTag, type PaydropEnv, testTokenFile } from "./node.js";

const env = (provider: PaydropEnv["provider"], network: PaydropEnv["network"] = "preprod"): PaydropEnv => ({
  network,
  networkId: 0,
  provider,
  mnemonic: [],
});

describe("per-network deployment files", () => {
  it("keeps a local devnet apart from the public network named in CARDANO_NETWORK", () => {
    const devnet = env({ kind: "yaci", url: "http://localhost:8080/api/v1/" });
    const preprod = env({ kind: "blockfrost", url: "https://x" });
    expect(deploymentTag(devnet)).toBe("devnet");
    expect(deploymentTag(preprod)).toBe("preprod");
    expect(deploymentFile(devnet)).toBe("settings.devnet.json");
    expect(deploymentFile(preprod)).toBe("settings.preprod.json");
    expect(testTokenFile(devnet)).toBe("test-token.devnet.json");
    expect(testTokenFile(preprod)).toBe("test-token.preprod.json");
  });
});
