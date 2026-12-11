import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { deserializeAddress, MeshWallet, stringToHex } from "@meshsdk/core";

import { type ContractView, hasBundledBlueprint, type PaydropContract } from "./contract.js";
import type { PaydropConfig } from "./datum.js";
import type { Deployment } from "./deployment.js";
import { unchunk } from "./metadata.js";
import {
  createPaydropFromEnv,
  createWalletFromEnv,
  deploymentFile,
  loadDeployment,
  loadEnv,
  loadTestToken,
  type PaydropEnv,
  resolveNetwork,
  saveDeployment,
  saveTestToken,
  testTokenFile,
  topupOnDevnet,
  waitForTx,
  waitUntil,
} from "./node.js";
import {
  applyReadiness,
  chainTime,
  defaultConfig,
  formatDuration,
  launchSettings,
  paymentKeyHashOfAddress,
  type ProtocolSettings,
  withArbiters,
} from "./settings.js";
import { mintTestToken } from "./test-token.js";

// Paydrop CLI (`npm start -- <command>`, or the off-chain Justfile recipes).
// Submits real transactions when the blueprint is bundled and the environment
// is set (see .env.example); degrades to guidance otherwise.
//
//   status                                  blueprint, env, Settings, script address
//   settings-init [applyDelayMs]            launch Settings (ARBITER_KEY_HASHES, FEE_ADDRESS)
//   pause | unpause                         propose pause_protocol (+ apply if the delay is 0)
//   set-arbiters <hashes> <threshold>       propose a new arbiter panel (comma-separated key hashes)
//   apply-config                            apply the pending proposal once its delay has passed
//   key-hash <address>                      payment key hash of a base/enterprise address
//   mint-test-token <amount>                mint tUSD to the wallet
//   create <proposal.json>                  client deposits and opens a contract
//   accept | withdraw | close <token>
//   deliver <token> <i> <proof>
//   approve | claim-timeout | refund | dispute-timeout <token> <i>
//   dispute <token> <i> <reason>
//   resolve <token> <i> <toFreelancer> <note>   (ARBITER_MNEMONICS co-sign)
//   list [address]                          contracts of an address (default: wallet)
//   history <token>                         the contract's transactions + metadata
//   deploy-preprod [--force] [--apply-delay-ms <ms>]
//                                           settings-init (apply delay default 24 h) + mint tUSD;
//                                           writes ../deployments/preprod.json

function requireEnv(): PaydropEnv {
  if (!hasBundledBlueprint()) {
    throw new Error("No blueprint bundled. Build on-chain first: just -f ../on-chain/Justfile build");
  }
  const env = loadEnv();
  if (!env.ok) {
    throw new Error(`Missing required configuration: ${env.missing.join(", ")}. See .env.example.`);
  }
  return env.env;
}

async function connect() {
  const env = requireEnv();
  const file = deploymentFile(env);
  const deployment = loadDeployment(file);
  if (deployment === null) {
    throw new Error(`No Settings instance (${file} missing). Run settings-init first.`);
  }
  return createPaydropFromEnv({ env, deployment });
}

const csv = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");

function formatConfig(c: PaydropConfig): string {
  return [
    `pause_protocol = ${c.pauseProtocol}`,
    `fee = ${c.feeBps} bps, dispute fee = ${c.disputeFeeBps} bps`,
    `fee address = ${c.feeAddress}`,
    `arbiters (${c.arbiterThreshold} of ${c.arbiters.length}) = ${c.arbiters.join(", ")}`,
    `dispute timeout = ${Number(c.disputeTimeout) / 3_600_000} h`,
  ].join("\n  ");
}

async function printStatus(): Promise<void> {
  if (!hasBundledBlueprint()) {
    console.log("No blueprint bundled. Build the on-chain component first:");
    console.log("  just -f ../on-chain/Justfile build");
    return;
  }
  console.log("Bundled blueprint: escrow (mint + spend).");
  const env = loadEnv();
  if (!env.ok) {
    console.log("To submit transactions, set (see .env.example):");
    for (const key of env.missing) console.log(`  - ${key}`);
    return;
  }
  const deployment = loadDeployment(deploymentFile(env.env));
  if (deployment === null) {
    console.log("Environment ready. No Settings instance yet: run settings-init.");
    return;
  }
  const { settings, contract } = await connect();
  const s = contract.scripts();
  console.log(`Network: ${env.env.network}`);
  console.log(`Escrow script address: ${s.address}`);
  console.log(`Escrow policy id:      ${s.policyId}`);
  console.log(`Settings NFT:          ${settings.ref.policyId}.${settings.ref.tokenName}`);
  try {
    const state = await settings.read();
    console.log(`Settings:\n  ${formatConfig(state.config)}`);
    if (state.pending) {
      console.log(`  pending (apply after ${new Date(state.pending.applyAfter).toISOString()}):`);
      console.log(`  ${formatConfig(state.pending.config)}`);
    }
  } catch (err) {
    console.log(err instanceof Error ? err.message : String(err));
  }
  const token = loadTestToken(testTokenFile(env.env));
  if (token) console.log(`tUSD: ${token.unit}`);
}

/** The Settings config from the environment (defaults: see Global Constraints). */
function configFromEnv(walletAddress: string, walletKey: string): PaydropConfig {
  const arbiters = csv(process.env.ARBITER_KEY_HASHES);
  if (arbiters.length === 0) {
    console.log("ARBITER_KEY_HASHES not set: the admin key is the only arbiter (1 of 1).");
  }
  const panel = arbiters.length > 0 ? arbiters : [walletKey];
  const threshold = BigInt(process.env.ARBITER_THRESHOLD || Math.min(2, panel.length));
  const disputeTimeout = process.env.DISPUTE_TIMEOUT_MS;
  return defaultConfig({
    feeAddress: (process.env.FEE_ADDRESS ?? "").trim() || walletAddress,
    arbiters: panel,
    arbiterThreshold: threshold,
    ...(disputeTimeout ? { disputeTimeout: BigInt(disputeTimeout) } : {}),
  });
}

async function settingsInit(applyDelay: number): Promise<{ txHash: string }> {
  const env = requireEnv();
  const { wallet, provider } = await createWalletFromEnv(env);
  const address = await wallet.getChangeAddress();
  if (await topupOnDevnet(provider, address, "10000")) {
    console.log(`Funded ${address.slice(0, 20)}… from the devnet faucet.`);
  }
  const key = deserializeAddress(address).pubKeyHash;
  const config = configFromEnv(address, key);
  const { built, deployment } = await launchSettings({
    provider,
    wallet,
    network: await resolveNetwork(env, provider),
    applyDelay,
    config,
  });
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash, address);
  saveDeployment(deployment, deploymentFile(env));
  console.log(`Settings launched:\n  ${formatConfig(config)}`);
  console.log(`  tx: ${built.txHash}`);
  console.log(`  saved to ${deploymentFile(env)}; escrow contracts are bound to it.`);
  return { txHash: built.txHash };
}

/**
 * Apply the pending proposal now (its delay must have passed), print the result.
 */
async function applyPending(settings: ProtocolSettings, provider: Parameters<typeof waitForTx>[0], address: string): Promise<void> {
  const apply = await settings.apply();
  await apply.sign();
  await apply.submit();
  await waitForTx(provider, apply.txHash, address);
  const state = await settings.read();
  console.log(`Applied.\n  tx: ${apply.txHash}\n  ${formatConfig(state.config)}`);
}

/**
 * Propose `config`. With an apply delay of 0 apply it right away; otherwise
 * print when it becomes applicable and leave `apply-config` to the user.
 */
async function proposeAndMaybeApply(config: PaydropConfig, label: string): Promise<void> {
  const { settings, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();
  const proposal = await settings.proposeConfig(config);
  await proposal.built.sign();
  await proposal.built.submit();
  console.log(`Proposed ${label}.\n  tx: ${proposal.built.txHash}`);
  await waitForTx(provider, proposal.built.txHash, address);
  if (settings.applyDelay === 0) {
    await waitUntil(provider, proposal.applyAfter);
    await applyPending(settings, provider, address);
    return;
  }
  console.log(
    `Applicable after ${new Date(proposal.applyAfter).toISOString()} ` +
      `(apply delay ${formatDuration(settings.applyDelay)}). Then run: just apply-config`,
  );
}

async function setPaused(paused: boolean): Promise<void> {
  const { settings } = await connect();
  const state = await settings.read();
  if (state.config.pauseProtocol === paused && state.pending === null) {
    console.log(`Already pause_protocol = ${paused}; nothing to do.`);
    return;
  }
  if (state.pending?.config.pauseProtocol === paused) {
    console.log(`pause_protocol = ${paused} is already proposed; applying it.`);
    return applyConfig();
  }
  if (state.pending !== null) console.log("Note: this replaces the pending proposal.");
  return proposeAndMaybeApply({ ...state.config, pauseProtocol: paused }, `pause_protocol = ${paused}`);
}

async function setArbiters(hashes: string[], threshold: bigint): Promise<void> {
  const { settings } = await connect();
  const state = await settings.read();
  const config = withArbiters(state.config, hashes, threshold);
  if (state.pending !== null) console.log("Note: this replaces the pending proposal.");
  console.log(`New panel:\n  ${formatConfig(config)}`);
  return proposeAndMaybeApply(config, `arbiters (${threshold} of ${config.arbiters.length})`);
}

async function applyConfig(): Promise<void> {
  const { settings, provider, wallet } = await connect();
  const state = await settings.read();
  const ready = applyReadiness(state, await chainTime(provider));
  if (ready.kind === "none") throw new Error("No pending proposal to apply.");
  if (ready.kind === "wait") {
    throw new Error(
      `Not applicable yet: ${formatDuration(ready.remainingMs)} left ` +
        `(after ${new Date(ready.applyAfter).toISOString()}).`,
    );
  }
  await applyPending(settings, provider, await wallet.getChangeAddress());
}

async function mintTestTokenCmd(amount: bigint) {
  const env = requireEnv();
  const { wallet, provider } = await createWalletFromEnv(env);
  const address = await wallet.getChangeAddress();
  await topupOnDevnet(provider, address, "10000");
  const minted = await mintTestToken({
    provider,
    wallet,
    network: await resolveNetwork(env, provider),
    amount,
  });
  await minted.built.sign();
  await minted.built.submit();
  await waitForTx(provider, minted.built.txHash, address);
  saveTestToken({ policy: minted.policy, name: minted.name, unit: minted.unit }, testTokenFile(env));
  console.log(`Minted ${amount} tUSD.\n  unit: ${minted.unit}\n  tx: ${minted.built.txHash}`);
  console.log(`  saved to ${testTokenFile(env)}`);
  return { txHash: minted.built.txHash, policy: minted.policy };
}

const DEPLOY_FILE = "../deployments/preprod.json";

/**
 * Minimum ms between proposing a Settings change and applying it on preprod:
 * 24 h, so users can see (and exit before) a change to the arbiter panel.
 */
const PREPROD_APPLY_DELAY_MS = 86_400_000;

/** The value after `--<name>` in `args`, if given. */
function flagValue(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

/**
 * Deploy Paydrop on preprod: launch Settings (defaults from the environment),
 * mint tUSD for demos, and record the public identifiers for the README.
 */
async function deployPreprod(force: boolean, applyDelay: number): Promise<void> {
  const env = requireEnv();
  if (env.network !== "preprod") throw new Error("deploy-preprod needs CARDANO_NETWORK=preprod");
  if (env.provider.kind !== "blockfrost") {
    throw new Error("A local devnet is configured (INDEXER_URL in ../.env); clear it to deploy to preprod");
  }
  if (existsSync(DEPLOY_FILE) && !force) {
    throw new Error(`${DEPLOY_FILE} exists. Re-run with --force to deploy a new instance.`);
  }
  const settingsTx = await settingsInit(applyDelay);
  const tusd = await mintTestTokenCmd(1_000_000_000_000n); // 1,000,000 tUSD (6 decimals)
  const { contract, settings } = await connect();
  const s = contract.scripts();
  const record: Deployment = {
    network: "preprod",
    settingsPolicy: settings.ref.policyId,
    settingsTokenName: settings.ref.tokenName,
    settingsAddress: settings.ref.address,
    escrowPolicyId: s.policyId,
    escrowAddress: s.address,
    tUSDPolicy: tusd.policy,
    txs: { settings: settingsTx.txHash, tUSD: tusd.txHash },
  };
  mkdirSync("../deployments", { recursive: true });
  writeFileSync(DEPLOY_FILE, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`\nDeployed to preprod (${DEPLOY_FILE}):`);
  for (const [k, v] of Object.entries(record)) console.log(`  ${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
  console.log(`  explorer: https://preprod.cardanoscan.io/address/${s.address}`);
}

/**
 * A proposal file:
 * { "title", "freelancer": "addr…", "asset": "tUSD" | "ADA" | { "policy", "name" (text) },
 *   "reviewPeriodMs", "milestones": [{ "title", "description", "amount", "deadline" (ISO or ms) }] }
 */
type ProposalFile = {
  title: string;
  freelancer: string;
  asset: "tUSD" | "ADA" | { policy: string; name: string };
  reviewPeriodMs: number | string;
  milestones: { title: string; description: string; amount: number | string; deadline: number | string }[];
};

function assetOf(env: PaydropEnv, a: ProposalFile["asset"]): { policy: string; name: string } {
  if (a === "ADA") return { policy: "", name: "" };
  if (a === "tUSD") {
    const file = testTokenFile(env);
    const token = loadTestToken(file);
    if (!token) throw new Error(`No ${file}: run mint-test-token first.`);
    return { policy: token.policy, name: stringToHex(token.name) };
  }
  return { policy: a.policy, name: stringToHex(a.name) };
}

const toMs = (d: number | string) => (typeof d === "number" || /^\d+$/.test(d) ? BigInt(d) : BigInt(Date.parse(d)));

async function create(path: string): Promise<void> {
  const env = requireEnv();
  const p = JSON.parse(readFileSync(path, "utf-8")) as ProposalFile;
  const { contract, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();
  const { built, tokenName } = await contract.create({
    freelancer: p.freelancer,
    asset: assetOf(env, p.asset),
    reviewPeriod: BigInt(p.reviewPeriodMs),
    milestones: p.milestones.map((m) => ({ amount: BigInt(m.amount), deadline: toMs(m.deadline) })),
    terms: {
      title: p.title,
      milestones: p.milestones.map((m) => ({ title: m.title, description: m.description })),
    },
  });
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash, address);
  console.log(`Contract created.\n  token: ${tokenName}\n  tx: ${built.txHash}`);
}

async function live(contract: PaydropContract, token: string): Promise<ContractView> {
  const v = await contract.find(token);
  if (!v) throw new Error(`No live contract with token ${token}`);
  return v;
}

function printView(v: ContractView): void {
  const d = v.datum;
  console.log(`Contract ${v.tokenName}  (${v.ref.txHash}#${v.ref.outputIndex})`);
  console.log(`  client:     ${d.client}`);
  console.log(`  freelancer: ${d.freelancer}`);
  console.log(`  asset:      ${d.assetPolicy ? d.assetPolicy + "." + d.assetName : "ADA"}`);
  console.log(`  accepted:   ${d.accepted}; review period ${Number(d.reviewPeriod) / 1000} s`);
  d.milestones.forEach((m, i) => {
    const at = "at" in m.status ? ` at ${new Date(Number(m.status.at)).toISOString()}` : "";
    console.log(
      `  [${i}] ${m.amount} due ${new Date(Number(m.deadline)).toISOString()}: ${m.status.kind}${at}`,
    );
  });
}

async function run(
  label: string,
  build: (c: PaydropContract, v: ContractView) => Promise<import("@meshsdk/core").BuiltTx>,
  token: string,
): Promise<void> {
  const { contract, provider, wallet } = await connect();
  const v = await live(contract, token);
  const built = await build(contract, v);
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash, await wallet.getChangeAddress());
  console.log(`${label}.\n  tx: ${built.txHash}`);
  const after = await contract.find(token);
  if (after) printView(after);
}

function arbiterWallets(env: PaydropEnv, provider: ConstructorParameters<typeof MeshWallet>[0]["fetcher"]) {
  const mnemonics = csv(process.env.ARBITER_MNEMONICS);
  if (mnemonics.length === 0) throw new Error("Set ARBITER_MNEMONICS (comma-separated mnemonics).");
  return Promise.all(
    mnemonics.map(async (m) => {
      const w = new MeshWallet({
        networkId: env.networkId,
        fetcher: provider,
        submitter: provider as never,
        key: { type: "mnemonic", words: m.split(/\s+/) },
      });
      await w.init();
      return w;
    }),
  );
}

const index = (s: string | undefined) => {
  const i = Number(s);
  if (!Number.isSafeInteger(i) || i < 0) throw new Error("milestone index must be a number ≥ 0");
  return i;
};

function need(args: string[], n: number, usage: string): void {
  if (args.length < n) throw new Error(`usage: ${usage}`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case undefined:
    case "status":
      return printStatus();
    case "settings-init": {
      const delay = Number(args[0] ?? "0");
      if (!Number.isSafeInteger(delay) || delay < 0) throw new Error("usage: settings-init [applyDelayMs]");
      await settingsInit(delay);
      return;
    }
    case "pause":
      return setPaused(true);
    case "unpause":
      return setPaused(false);
    case "set-arbiters": {
      need(args, 2, "set-arbiters <hash1,hash2,...> <threshold>");
      if (!/^\d+$/.test(args[1]!)) throw new Error("threshold must be a positive integer");
      return setArbiters(csv(args[0]), BigInt(args[1]!));
    }
    case "apply-config":
      return applyConfig();
    case "key-hash":
      need(args, 1, "key-hash <address>");
      console.log(paymentKeyHashOfAddress(args[0]!));
      return;
    case "mint-test-token":
      need(args, 1, "mint-test-token <amount>");
      await mintTestTokenCmd(BigInt(args[0]!));
      return;
    case "create":
      need(args, 1, "create <proposal.json>");
      return create(args[0]!);
    case "accept":
      need(args, 1, "accept <token>");
      return run("Accepted", (c, v) => c.accept(v.ref), args[0]!);
    case "withdraw":
      need(args, 1, "withdraw <token>");
      return run("Withdrawn", (c, v) => c.withdraw(v.ref), args[0]!);
    case "close":
      need(args, 1, "close <token>");
      return run("Closed", (c, v) => c.close(v.ref), args[0]!);
    case "deliver":
      need(args, 3, "deliver <token> <i> <proof>");
      return run("Delivered", (c, v) => c.deliver(v.ref, index(args[1]), args.slice(2).join(" ")), args[0]!);
    case "approve":
      need(args, 2, "approve <token> <i>");
      return run("Approved", (c, v) => c.approve(v.ref, index(args[1])), args[0]!);
    case "claim-timeout":
      need(args, 2, "claim-timeout <token> <i>");
      return run("Claimed", (c, v) => c.claimTimeout(v.ref, index(args[1])), args[0]!);
    case "refund":
      need(args, 2, "refund <token> <i>");
      return run("Refunded", (c, v) => c.refund(v.ref, index(args[1])), args[0]!);
    case "dispute-timeout":
      need(args, 2, "dispute-timeout <token> <i>");
      return run("Dispute closed 50/50", (c, v) => c.disputeTimeout(v.ref, index(args[1])), args[0]!);
    case "dispute":
      need(args, 3, "dispute <token> <i> <reason>");
      return run("Disputed", (c, v) => c.dispute(v.ref, index(args[1]), args.slice(2).join(" ")), args[0]!);
    case "resolve": {
      need(args, 4, "resolve <token> <i> <toFreelancer> <note>");
      const env = requireEnv();
      const { contract, provider, wallet } = await connect();
      const arbiters = await arbiterWallets(env, provider);
      const v = await live(contract, args[0]!);
      const built = await contract.resolve(v.ref, index(args[1]), BigInt(args[2]!), args.slice(3).join(" "), arbiters);
      await built.sign();
      await built.submit();
      await waitForTx(provider, built.txHash, await wallet.getChangeAddress());
      console.log(`Resolved.\n  tx: ${built.txHash}`);
      return;
    }
    case "list": {
      const { contract, wallet } = await connect();
      const address = args[0] ?? (await wallet.getChangeAddress());
      const views = await contract.listFor(address);
      if (views.length === 0) console.log(`No live contracts for ${address}.`);
      views.forEach(printView);
      return;
    }
    case "deploy-preprod": {
      const raw = flagValue(args, "apply-delay-ms");
      const delay = raw === undefined ? PREPROD_APPLY_DELAY_MS : Number(raw);
      if (!Number.isSafeInteger(delay) || delay < 0) {
        throw new Error("usage: deploy-preprod [--force] [--apply-delay-ms <ms>]");
      }
      return deployPreprod(args.includes("--force"), delay);
    }
    case "history": {
      need(args, 1, "history <token>");
      const { contract } = await connect();
      for (const h of await contract.history(args[0]!)) {
        const meta = h.metadata as Record<string, unknown> | undefined;
        const text = meta
          ? ["proof", "reason", "note", "title"].map((k) => (meta[k] ? unchunk(meta[k] as string[]) : "")).find((s) => s)
          : "";
        console.log(`${new Date(h.time).toISOString()}  ${h.action.padEnd(15)} ${h.txHash}  ${text ?? ""}`);
      }
      return;
    }
    default:
      throw new Error(
        `Unknown command "${command}". Use: status | settings-init | pause | unpause | set-arbiters | apply-config | key-hash | ` +
          "mint-test-token | create | accept | withdraw | deliver | approve | claim-timeout | " +
          "dispute | resolve | dispute-timeout | refund | close | list | history | deploy-preprod",
      );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
