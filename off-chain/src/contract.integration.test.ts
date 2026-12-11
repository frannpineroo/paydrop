import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { type BuiltTx, deserializeAddress, MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint, PaydropContract } from "./contract.js";
import type { EscrowDatum } from "./datum.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { chainTime, defaultConfig, launchSettings, ProtocolSettings, withArbiters } from "./settings.js";
import { mintTestToken } from "./test-token.js";

// End-to-end flow against a real local devnet (Yaci DevKit): Settings with a
// 2-of-3 arbiter panel, a tUSD contract with four milestones that ends through
// approve, claim-timeout, arbiter resolution and the dispute-timeout exit, a
// withdraw before accept, a refund after a missed deadline, pause semantics,
// and close. Runs ONLY when a devnet is up (INDEXER_URL) and the blueprint is
// bundled; otherwise it skips so `just test` stays green.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("Paydrop on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error("Devnet is live but no bundled blueprint — build on-chain first.");
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function poll<T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 60): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(1000);
  }
  throw new Error("timed out waiting for the devnet");
}

const REVIEW_MS = 20_000n;
const DISPUTE_TIMEOUT_MS = 30_000n;

(canRun ? describe : describe.skip)("Paydrop on a Yaci devnet", () => {
  it("runs every path of the escrow", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);

    // The Yaci faucet spends its own change output: a topup right after
    // another one (the readiness probe in devnet-test.sh, or the previous
    // call here) can fail with "Topup failed" until that tx is in a block.
    async function topup(address: string, ada: string) {
      for (let attempt = 1; ; attempt++) {
        try {
          return await provider.addressTopup(address, ada);
        } catch (err) {
          if (attempt >= 10) throw err;
          await new Promise((r) => setTimeout(r, 2_000));
        }
      }
    }

    async function newWallet(ada: string) {
      const brewed = MeshWallet.brew();
      const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
      const wallet = new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words },
      });
      await wallet.init();
      const address = await wallet.getChangeAddress();
      await topup(address, "10"); // collateral
      await topup(address, ada);
      await poll(() => provider.fetchAddressUTxOs(address), (u) => u.length >= 2);
      return { wallet, address, keyHash: deserializeAddress(address).pubKeyHash, words };
    }

    const admin = await newWallet("10000");
    const client = await newWallet("10000");
    const freelancer = await newWallet("1000");
    const arbiter1 = await newWallet("1000");
    const arbiter2 = await newWallet("1000");
    const arbiter3Key = "a3".repeat(28); // key only: never signs

    const network = await resolveNetwork(
      {
        network: "preview",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: admin.words,
      },
      provider,
    );

    async function submit(built: BuiltTx, address: string): Promise<string> {
      await built.sign();
      try {
        await built.submit();
      } catch (err) {
        // Surface the ledger's reason (the error message alone is generic).
        const e = err as { details?: unknown; cause?: unknown };
        console.error("submit failed:", JSON.stringify(e.details ?? null, null, 1), e.cause);
        throw err;
      }
      await waitForTx(provider, built.txHash, address);
      return built.txHash;
    }

    // --- Settings: 2-of-3 arbiters, short dispute timeout, fees to admin ---
    const launch = await launchSettings({
      provider,
      wallet: admin.wallet,
      network,
      applyDelay: 0,
      config: defaultConfig({
        feeAddress: admin.address,
        arbiters: [arbiter1.keyHash, arbiter2.keyHash, arbiter3Key],
        disputeTimeout: DISPUTE_TIMEOUT_MS,
      }),
    });
    await submit(launch.built, admin.address);
    const settings = new ProtocolSettings({
      provider,
      wallet: admin.wallet,
      network,
      deployment: launch.deployment,
    });
    expect((await settings.read()).config.arbiterThreshold).toBe(2n);

    // Change the panel in place (what `set-arbiters` does): 3-of-3, then back to 2-of-3.
    const panel = (await settings.read()).config.arbiters;
    for (const threshold of [3n, 2n]) {
      const current = (await settings.read()).config;
      const proposal = await settings.proposeConfig(withArbiters(current, panel, threshold));
      await submit(proposal.built, admin.address);
      await waitUntil(provider, proposal.applyAfter);
      await submit(await settings.apply(), admin.address);
      const after = (await settings.read()).config;
      expect(after.arbiterThreshold).toBe(threshold);
      expect(after.arbiters).toEqual(panel);
      expect(after.feeBps).toBe(current.feeBps);
    }

    const setPaused = async (paused: boolean) => {
      const proposal = await settings.proposePaused(paused);
      await submit(proposal.built, admin.address);
      await waitUntil(provider, proposal.applyAfter);
      await submit(await settings.apply(), admin.address);
      expect((await settings.read()).config.pauseProtocol).toBe(paused);
    };

    const contractFor = (w: MeshWallet) =>
      new PaydropContract({ provider, wallet: w, network, settings: settings.ref });
    const asClient = contractFor(client.wallet);
    const asFreelancer = contractFor(freelancer.wallet);
    const asArbiter = contractFor(arbiter1.wallet);

    // --- tUSD, minted by the client ---
    const tusd = await mintTestToken({
      provider,
      wallet: client.wallet,
      network,
      amount: 1_000_000n,
    });
    await submit(tusd.built, client.address);
    const asset = { policy: tusd.policy, name: tusd.unit.slice(56) };
    const balance = async (address: string) =>
      (await provider.fetchAddressUTxOs(address))
        .flatMap((u) => u.output.amount)
        .filter((a) => a.unit === tusd.unit)
        .reduce((s, a) => s + BigInt(a.quantity), 0n);

    const terms = (n: number) => ({
      title: "Landing page",
      milestones: Array.from({ length: n }, (_, i) => ({ title: `M${i}`, description: `Part ${i}` })),
    });

    async function open(milestones: { amount: bigint; deadline: bigint }[]) {
      const { built, tokenName } = await asClient.create({
        freelancer: freelancer.address,
        asset,
        reviewPeriod: REVIEW_MS,
        milestones,
        terms: terms(milestones.length),
      });
      await submit(built, client.address);
      return tokenName;
    }

    const live = async (token: string) => {
      const v = await asClient.find(token);
      expect(v, `contract ${token.slice(0, 8)} should be live`).toBeDefined();
      return v!;
    };
    const status = async (token: string, i: number) => (await live(token)).datum.milestones[i]!.status;

    let now = BigInt(await chainTime(provider));

    // --- Contract B: withdraw before accept ---
    const b = await open([{ amount: 500n, deadline: now + 600_000n }]);
    const beforeWithdraw = await balance(client.address);
    await submit(await asClient.withdraw((await live(b)).ref), client.address);
    expect(await asClient.find(b)).toBeUndefined();
    expect(await balance(client.address)).toBe(beforeWithdraw + 500n);

    // --- Contract C: missed deadline → refund → close ---
    now = BigInt(await chainTime(provider));
    const cDeadline = now + 15_000n;
    const c = await open([{ amount: 100n, deadline: cDeadline }]);
    await submit(await asFreelancer.accept((await live(c)).ref), freelancer.address);

    // --- Contract A: four milestones ---
    now = BigInt(await chainTime(provider));
    const deadline = now + 600_000n;
    const a = await open([
      { amount: 1000n, deadline },
      { amount: 2000n, deadline },
      { amount: 3000n, deadline },
      { amount: 1001n, deadline },
    ]);
    const datumA: EscrowDatum = (await live(a)).datum;
    expect(datumA.feeBps).toBe(150n);
    expect(datumA.accepted).toBe(false);
    await submit(await asFreelancer.accept((await live(a)).ref), freelancer.address);
    expect((await live(a)).datum.accepted).toBe(true);

    // m0: deliver, then approve while paused (creation is blocked meanwhile).
    await submit(await asFreelancer.deliver((await live(a)).ref, 0, "https://example.com/m0"), freelancer.address);
    expect((await status(a, 0)).kind).toBe("Delivered");
    await setPaused(true);
    await expect(
      asClient.create({
        freelancer: freelancer.address,
        asset,
        reviewPeriod: REVIEW_MS,
        milestones: [{ amount: 1n, deadline }],
        terms: terms(1),
      }),
    ).rejects.toThrow(/paused/);
    const f0 = await balance(freelancer.address);
    const fee0 = await balance(admin.address);
    await submit(await asClient.approve((await live(a)).ref, 0), client.address);
    expect((await status(a, 0)).kind).toBe("Paid");
    expect(await balance(freelancer.address)).toBe(f0 + 985n);
    expect(await balance(admin.address)).toBe(fee0 + 15n);
    await setPaused(false);

    // C: refund once its deadline has passed (works on a missed deadline).
    await waitUntil(provider, Number(cDeadline) + 3_000);
    const beforeRefund = await balance(client.address);
    await submit(await asClient.refund((await live(c)).ref, 0), client.address);
    expect(await balance(client.address)).toBe(beforeRefund + 100n);
    await submit(await asClient.close((await live(c)).ref), client.address);
    expect(await asClient.find(c)).toBeUndefined();

    // m1: deliver, client silent, freelancer claims after the review period.
    await submit(await asFreelancer.deliver((await live(a)).ref, 1, "proof m1"), freelancer.address);
    const m1 = await status(a, 1);
    if (m1.kind !== "Delivered") throw new Error("m1 not delivered");
    await waitUntil(provider, Number(m1.at + REVIEW_MS) + 3_000);
    const f1 = await balance(freelancer.address);
    await submit(await asFreelancer.claimTimeout((await live(a)).ref, 1), freelancer.address);
    expect(await balance(freelancer.address)).toBe(f1 + 2000n - 30n);

    // m2: deliver, dispute, arbiters 1 and 2 resolve 70/30 of what is left.
    await submit(await asFreelancer.deliver((await live(a)).ref, 2, "proof m2"), freelancer.address);
    await submit(await asClient.dispute((await live(a)).ref, 2, "incomplete"), client.address);
    expect((await status(a, 2)).kind).toBe("Disputed");
    // 3000: dispute fee 90; 70% of 2910 = 2037 → freelancer 2037 − 30, client 873, fee 120.
    const [f2, c2, fee2] = await Promise.all([
      balance(freelancer.address),
      balance(client.address),
      balance(admin.address),
    ]);
    const resolve = await asArbiter.resolve((await live(a)).ref, 2, 2037n, "70/30", [
      arbiter1.wallet,
      arbiter2.wallet,
    ]);
    await submit(resolve, arbiter1.address);
    expect((await status(a, 2)).kind).toBe("Resolved");
    expect(await balance(freelancer.address)).toBe(f2 + 2007n);
    expect(await balance(client.address)).toBe(c2 + 873n);
    expect(await balance(admin.address)).toBe(fee2 + 120n);

    // m3: deliver, dispute, nobody resolves: the freelancer takes the 50/50 exit.
    await submit(await asFreelancer.deliver((await live(a)).ref, 3, "proof m3"), freelancer.address);
    await submit(await asClient.dispute((await live(a)).ref, 3, "late"), client.address);
    const m3 = await status(a, 3);
    if (m3.kind !== "Disputed") throw new Error("m3 not disputed");
    await waitUntil(provider, Number(m3.at + DISPUTE_TIMEOUT_MS) + 3_000);
    const [f3, c3] = await Promise.all([balance(freelancer.address), balance(client.address)]);
    await submit(await asFreelancer.disputeTimeout((await live(a)).ref, 3), freelancer.address);
    expect(await balance(freelancer.address)).toBe(f3 + 493n);
    expect(await balance(client.address)).toBe(c3 + 501n);

    // Close: every milestone is final; the token is burned.
    await submit(await asClient.close((await live(a)).ref), client.address);
    expect(await asClient.find(a)).toBeUndefined();
  }, 1_200_000);
});
