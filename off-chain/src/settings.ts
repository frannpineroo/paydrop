import {
  type BuiltTx,
  deserializeAddress,
  deserializeDatum,
  type IFetcher,
  networkConfig,
  type NetworkInput,
  resolveScriptHash,
  toMeshUtxo,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  applyParts,
  launchParts,
  proposalTiming,
  proposeParts,
  SETTINGS_TOKEN_NAME,
  type SettingsDatum,
  type SettingsParams,
  settingsScriptAddress,
  settingsTypedScript,
} from "@contracts-library/meshjs";

import { findSettingsUtxo, type PaydropProvider, type SettingsRef } from "./chain.js";
import {
  decodePaydropConfigJson,
  type PaydropConfig,
  paydropConfigToData,
  type PlutusJson,
} from "./datum.js";

// Version note: @contracts-library/meshjs (package.json) ships the Settings
// validator that the on-chain code reads through contracts-library-aiken
// (../on-chain/aiken.toml). Bump the two together.
//
// The protocol's Settings instance, driven through @contracts-library/meshjs
// (beta). It holds Paydrop's configuration, `ProtocolSettings { config:
// PaydropConfig }` (fees, fee address, arbiter panel, pause flag), that the
// `escrow` validator reads. Changing it takes two transactions: `propose` writes
// the new value as pending, and `apply` makes it current once `applyDelay` ms
// have passed since the proposal's validity window closed. The library gives
// each transaction as Mesh `TxBuilder` parts; this module builds them, the same
// way ./contract.ts builds the escrow transactions.
//
// Like ./contract.ts, this module has no Node-only dependencies.

/**
 * How long a propose transaction stays valid. It must outlast block production
 * (about 20 s on public networks) plus submission; apply waits for it to end.
 */
export const PROPOSE_TTL_MS = 180_000;

/**
 * Lovelace locked with the settings NFT. Paydrop's config (addresses, three
 * arbiter keys) needs ~2 ADA of min-UTxO, and a pending proposal doubles the
 * datum; 5 ADA covers both (the library default, 1.5 ADA, does not).
 */
export const SETTINGS_MIN_LOVELACE = 5_000_000n;

/**
 * The chain's "now": the latest block's time (POSIX ms). Validity ranges built
 * from it never start ahead of the slot the node checks them against, as the
 * local clock can while the next block is pending.
 */
export async function chainTime(fetcher: IFetcher): Promise<number> {
  const block = await fetcher.get("blocks/latest");
  return Number(block.time) * 1000;
}

/**
 * Everything needed to re-derive a Settings instance: its one-shot seed UTxO,
 * the key that may propose and apply changes, and the apply delay. Persist it
 * (see `saveDeployment` in ./node.ts); escrow contracts are bound to it.
 */
export type SettingsDeployment = {
  seedUtxo: { txHash: string; outputIndex: number };
  /** Payment key hash allowed to propose and apply changes. */
  authKeyHash: string;
  /** Minimum ms between a proposal's validity window and its apply. */
  applyDelay: number;
};

/** The current value and any pending proposal. */
export type SettingsState = {
  config: PaydropConfig;
  pending: { config: PaydropConfig; applyAfter: number } | null;
};

/** Default fees and timeouts (1.5% fee, 3% dispute fee, 14-day dispute timeout, 2-of-n). */
export function defaultConfig(
  input: { feeAddress: string; arbiters: string[] } & Partial<PaydropConfig>,
): PaydropConfig {
  return {
    pauseProtocol: false,
    feeBps: 150n,
    disputeFeeBps: 300n,
    arbiterThreshold: 2n,
    disputeTimeout: 1_209_600_000n,
    ...input,
  };
}

/** The contracts-library parameters of a deployment. */
export function settingsParams(deployment: SettingsDeployment): SettingsParams {
  const auth = { kind: "key", hash: deployment.authKeyHash } as const;
  return {
    seedUtxo: deployment.seedUtxo,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: deployment.applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  };
}

/**
 * The parameterised settings script. The typed variant only accepts values
 * shaped `Constr(0, [_])`, which `ProtocolSettings` is.
 */
export function settingsScriptFor(deployment: SettingsDeployment) {
  return settingsTypedScript(settingsParams(deployment));
}

/** The settings NFT and address the `escrow` validator reads. */
export function settingsRefFor(
  deployment: SettingsDeployment,
  networkId: number,
): SettingsRef {
  const script = settingsScriptFor(deployment);
  return {
    policyId: resolveScriptHash(script.code, script.version),
    tokenName: SETTINGS_TOKEN_NAME,
    address: settingsScriptAddress(script, networkId),
  };
}


/**
 * A Plutus constructor index, or null for any other value. Every JS object
 * inherits a `constructor` property, so check its type, not its presence.
 */
function constrIndex(value: PlutusJson | undefined): number | null {
  const index = value?.constructor;
  return typeof index === "number" || typeof index === "bigint" ? Number(index) : null;
}

function decodeConfig(value: PlutusJson | undefined, networkId: number): PaydropConfig {
  if (value === undefined) throw new Error("Settings value is not a ProtocolSettings record");
  try {
    return decodePaydropConfigJson(value, networkId);
  } catch {
    throw new Error("Settings value is not a ProtocolSettings record");
  }
}

/** Plutus `Option`: `Constr 0 [x]` is Some(x), `Constr 1 []` is None. */
function decodeOption(value: PlutusJson | undefined): PlutusJson | null {
  return constrIndex(value) === 0 ? (value?.fields?.[0] ?? null) : null;
}

/** Decode the Settings UTxO's inline datum (addresses for `networkId`). */
export function decodeSettings(
  datumCbor: string,
  networkId = 0,
): {
  state: SettingsState;
  datum: SettingsDatum;
} {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  const [current, next, nextApply] = json.fields ?? [];
  const config = decodeConfig(current, networkId);
  const nextValue = decodeOption(next);
  const nextApplyValue = decodeOption(nextApply);
  const pending =
    nextValue && nextApplyValue?.int !== undefined
      ? { config: decodeConfig(nextValue, networkId), applyAfter: Number(nextApplyValue.int) }
      : null;
  return {
    state: { config, pending },
    datum: {
      current: paydropConfigToData(config),
      next: pending ? paydropConfigToData(pending.config) : null,
      nextApply: pending ? pending.applyAfter : null,
    },
  };
}

/** The payment key hash behind a change address. */
function paymentKeyHash(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) throw new Error("The wallet's change address has no payment key");
  return pubKeyHash;
}

/** An arbiter key hash: a 28-byte payment key hash as 56 lowercase/uppercase hex chars. */
const KEY_HASH = /^[0-9a-fA-F]{56}$/;

/**
 * Validate an arbiter panel: every entry a 56-hex-char key hash, no
 * duplicates, `1 <= threshold <= n`. Returns the hashes lowercased.
 */
export function validateArbiters(hashes: string[], threshold: bigint): string[] {
  if (hashes.length === 0) throw new Error("At least one arbiter key hash is required");
  const out = hashes.map((h) => {
    if (!KEY_HASH.test(h)) throw new Error(`Invalid arbiter key hash "${h}": expected 56 hex characters`);
    return h.toLowerCase();
  });
  const dup = out.find((h, i) => out.indexOf(h) !== i);
  if (dup !== undefined) throw new Error(`Duplicate arbiter key hash ${dup}`);
  if (threshold < 1n || threshold > BigInt(out.length)) {
    throw new Error(`Threshold must be between 1 and ${out.length} (got ${threshold})`);
  }
  return out;
}

/** `config` with a new arbiter panel and threshold; every other field unchanged. */
export function withArbiters(
  config: PaydropConfig,
  hashes: string[],
  threshold: bigint,
): PaydropConfig {
  return { ...config, arbiters: validateArbiters(hashes, threshold), arbiterThreshold: threshold };
}

/** Whether a pending proposal can be applied at `now` (POSIX ms), and the ms left if not. */
export function applyReadiness(
  state: SettingsState,
  now: number,
): { kind: "none" } | { kind: "ready" } | { kind: "wait"; remainingMs: number; applyAfter: number } {
  if (state.pending === null) return { kind: "none" };
  const remainingMs = state.pending.applyAfter - now;
  return remainingMs > 0
    ? { kind: "wait", remainingMs, applyAfter: state.pending.applyAfter }
    : { kind: "ready" };
}

/** "23 h 59 min" style duration. */
export function formatDuration(ms: number): string {
  const min = Math.ceil(ms / 60_000);
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** The payment key hash of a base or enterprise address; throws for script (or pointer/reward) addresses. */
export function paymentKeyHashOfAddress(address: string): string {
  const { pubKeyHash, scriptHash } = deserializeAddress(address.trim());
  if (!pubKeyHash) {
    throw new Error(
      scriptHash ? "Script address: it has no payment key hash" : "Address has no payment key hash",
    );
  }
  return pubKeyHash;
}

export type SettingsInput = {
  /**
   * Reads chain state (UTxOs, protocol parameters, cost models) and submits.
   * Give the wallet the same provider object (see `PaydropProvider`).
   */
  provider: PaydropProvider;
  /** The wallet that pays, signs, and holds the key that may change Settings. */
  wallet: TxWallet;
  /**
   * "preview", "preprod", "mainnet", or a devnet's `customNetwork(...)` (see
   * `resolveNetwork` in ./node.ts). Its slot clock turns the propose/apply
   * validity ranges into slots, and the local evaluator runs the scripts on it.
   */
  network: NetworkInput;
};

/**
 * Build the transaction that launches a new Settings instance owned by the
 * wallet's key: it spends a wallet UTxO as the one-shot seed, mints the settings
 * NFT and locks it with `config`. Returns the built, UNSIGNED
 * transaction (`await built.sign()` then `await built.submit()`) and the
 * deployment to persist once it is submitted.
 */
export async function launchSettings(
  input: SettingsInput & { applyDelay?: number; config: PaydropConfig },
): Promise<{ built: BuiltTx; deployment: SettingsDeployment }> {
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { utxos, changeAddress } = await builder.readPayer(input.wallet);
  const seed = utxos[0];
  if (seed === undefined) throw new Error("No UTxOs found in wallet");

  const authKeyHash = paymentKeyHash(changeAddress);
  const deployment: SettingsDeployment = {
    seedUtxo: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    authKeyHash,
    applyDelay: input.applyDelay ?? 0,
  };

  const parts = launchParts({
    script: settingsScriptFor(deployment),
    seedUtxo: toMeshUtxo(seed),
    datum: {
      current: paydropConfigToData(input.config),
      next: null,
      nextApply: null,
    },
    applyAuth: { kind: "key", hash: authKeyHash },
    networkId: networkConfig(input.network).networkId === 1 ? 1 : 0,
    minUtxoLovelace: SETTINGS_MIN_LOVELACE,
  });
  const built = await builder.build(parts, { payer: input.wallet });
  return { built, deployment };
}

/** A launched Settings instance: read it, propose a change, apply it. */
export class ProtocolSettings {
  readonly ref: SettingsRef;
  private readonly input: SettingsInput;
  private readonly deployment: SettingsDeployment;
  private readonly builder: TxBuilder;
  private readonly networkId: number;

  constructor(input: SettingsInput & { deployment: SettingsDeployment }) {
    this.input = input;
    this.deployment = input.deployment;
    this.networkId = networkConfig(input.network).networkId === 1 ? 1 : 0;
    this.ref = settingsRefFor(input.deployment, this.networkId);
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
  }

  /** Minimum ms between a proposal and its apply (0: apply right away). */
  get applyDelay(): number {
    return this.deployment.applyDelay;
  }

  /** The Settings UTxO and its decoded datum. */
  async fetch(): Promise<{ utxo: UTxO; state: SettingsState; datum: SettingsDatum }> {
    const utxo = await findSettingsUtxo(this.input.provider, this.ref);
    if (utxo === undefined) {
      throw new Error(
        `Settings UTxO not found at ${this.ref.address}. ` +
          "Launch it first (`just settings-init`).",
      );
    }
    return { utxo, ...decodeSettings(utxo.output.plutusData!, this.networkId) };
  }

  /** The current value and any pending proposal. */
  async read(): Promise<SettingsState> {
    return (await this.fetch()).state;
  }

  /**
   * Build the transaction that proposes the current config with only
   * `pause_protocol` changed. See `proposeConfig`.
   */
  async proposePaused(
    paused: boolean,
    now?: number,
  ): Promise<{ built: BuiltTx; applyAfter: number }> {
    const { config } = await this.read();
    return this.proposeConfig({ ...config, pauseProtocol: paused }, now);
  }

  /**
   * Build the transaction that proposes `config`, valid from `now` (default:
   * the chain's). Returns the built, UNSIGNED transaction and the earliest time
   * (POSIX ms) it can be applied.
   */
  async proposeConfig(
    config: PaydropConfig,
    now?: number,
  ): Promise<{ built: BuiltTx; applyAfter: number }> {
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, datum } = await this.fetch();
    const timing = {
      validFrom,
      applyDelay: this.deployment.applyDelay,
      ttlMs: PROPOSE_TTL_MS,
    };
    const parts = proposeParts({
      ...timing,
      script: settingsScriptFor(this.deployment),
      settingsUtxo: utxo,
      datum,
      newValue: paydropConfigToData(config),
      proposeAuth: { kind: "key", hash: this.deployment.authKeyHash },
    });
    const built = await this.builder.build(parts, { payer: this.input.wallet });
    return { built, applyAfter: proposalTiming(timing).nextApply };
  }

  /**
   * Build the transaction that makes the pending proposal current, valid from
   * `now` (default: the chain's). Fails if there is none, or if that time has
   * not reached its `applyAfter`. Returns the built, UNSIGNED transaction.
   */
  async apply(now?: number): Promise<BuiltTx> {
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, datum } = await this.fetch();
    const parts = applyParts({
      script: settingsScriptFor(this.deployment),
      settingsUtxo: utxo,
      datum,
      validFrom,
      applyAuth: { kind: "key", hash: this.deployment.authKeyHash },
    });
    return this.builder.build(parts, { payer: this.input.wallet });
  }
}
