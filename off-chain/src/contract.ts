import {
  applyParamsToScript,
  type BuiltTx,
  deserializeAddress,
  guard,
  metadata,
  mConStr0,
  mint,
  type NetworkInput,
  networkConfig,
  output,
  referenceInput,
  resolveScriptHash,
  serializeData,
  spend,
  TxBuilder,
  type TxPart,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";
import { blake2b } from "@noble/hashes/blake2b";

import {
  type Blueprint,
  findSettingsUtxo,
  findValidator,
  LANGUAGE_VERSION,
  type PaydropProvider,
  requireBlueprint,
  type SettingsRef,
} from "./chain.js";
import {
  decodeEscrowDatum,
  type EscrowAction,
  escrowActionToData,
  type EscrowDatum,
  escrowDatumToData,
  mintActionToData,
  type PaydropConfig,
  type Status,
} from "./datum.js";
import {
  deliveryMetadata,
  disputeMetadata,
  PAYDROP_LABEL,
  resolveMetadata,
  type Terms,
  termsHash,
  termsMetadata,
} from "./metadata.js";
import { chainTime, decodeSettings } from "./settings.js";

export * from "./chain.js";

// Transaction builders for the Paydrop escrow (spec/paydrop.md). One
// multi-purpose validator `escrow`: its mint purpose controls the thread token
// (policy id = script hash), its spend purpose the contract's state machine.
// Every method returns a built, UNSIGNED transaction: `await built.sign()`
// then `await built.submit()`. No Node-only dependencies, so a frontend can
// import it.

/** How long a transaction stays valid when nothing else bounds it (short: a far bound is "past the time horizon" for the ledger). */
export const TX_TTL_MS = 120_000;

/**
 * Lovelace locked with every contract on top of its funds, returned to the
 * client on Close. Covers min-UTxO as the datum grows (statuses gain `at`);
 * the validator never lets the continuing output's lovelace drop.
 */
export const CONTRACT_MIN_ADA = 5_000_000n;

/** Smallest ADA payout output (ADA contracts pay at least this; the wallet tops up). */
const MIN_ADA_PAYOUT = 1_000_000n;

/** The current contract UTxO. */
export type EscrowRef = { txHash: string; outputIndex: number };

export type ContractView = {
  ref: EscrowRef;
  tokenName: string;
  datum: EscrowDatum;
  /** The UTxO's value, Mesh-style. */
  value: { unit: string; quantity: string }[];
  utxo: UTxO;
};

export type Payout = { address: string; qty: bigint };

export type HistoryEntry = {
  txHash: string;
  action: string;
  metadata?: unknown;
  /** POSIX ms. */
  time: number;
};

export type SlotTiming = { zeroTime: number; zeroSlot: number; slotLength: number };

/** The start of the slot containing `time` (POSIX ms). */
export function alignDown(time: number, slots: SlotTiming): number {
  const n = Math.floor((time - slots.zeroTime) / slots.slotLength);
  return slots.zeroTime + n * slots.slotLength;
}

/** The parameterised escrow script, its policy id and its address. */
export function escrowScripts(
  settings: SettingsRef,
  network: NetworkInput,
  blueprint?: Blueprint,
): { cbor: string; policyId: string; address: string } {
  const compiled = findValidator(requireBlueprint(blueprint), "escrow.spend");
  const cbor = applyParamsToScript(compiled, [settings.policyId, settings.tokenName]);
  const policyId = resolveScriptHash(cbor, LANGUAGE_VERSION);
  const builder = new TxBuilder({ network });
  return {
    cbor,
    policyId,
    address: builder.scriptAddress({ code: cbor, version: LANGUAGE_VERSION }),
  };
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

const fromHex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));

/** Thread-token name: blake2b-256 of the seed `OutputReference`'s CBOR (as Aiken). */
export function tokenNameFor(seed: EscrowRef): string {
  const cbor = serializeData(mConStr0([seed.txHash, seed.outputIndex]), "Mesh");
  return hex(blake2b(fromHex(cbor), { dkLen: 32 }));
}

export type CreateParams = {
  freelancer: string;
  /** Contract asset; `{ policy: "", name: "" }` for ADA. Name in hex. */
  asset: { policy: string; name: string };
  reviewPeriod: bigint;
  milestones: { amount: bigint; deadline: bigint }[];
  terms: Terms;
};

/** The datum a `create` locks: fees, fee address and timeout copied from the Settings config. */
export function createDatum(
  p: CreateParams & { config: PaydropConfig; client: string },
): EscrowDatum {
  return {
    client: p.client,
    freelancer: p.freelancer,
    assetPolicy: p.asset.policy,
    assetName: p.asset.name,
    termsHash: termsHash(p.terms),
    feeBps: p.config.feeBps,
    disputeFeeBps: p.config.disputeFeeBps,
    feeAddress: p.config.feeAddress,
    disputeTimeout: p.config.disputeTimeout,
    reviewPeriod: p.reviewPeriod,
    accepted: false,
    milestones: p.milestones.map((m) => ({
      amount: m.amount,
      deadline: m.deadline,
      status: { kind: "Pending" },
    })),
  };
}

const feeOf = (amount: bigint, bps: bigint) => (amount * bps) / 10_000n;

function milestoneOf(d: EscrowDatum, i: number) {
  const m = d.milestones[i];
  if (m === undefined) throw new Error(`No milestone ${i} (contract has ${d.milestones.length})`);
  return m;
}

/** Sum dues by address, keeping first-seen order; drop non-positive ones. */
function merge(dues: Payout[]): Payout[] {
  const out: Payout[] = [];
  for (const due of dues) {
    const same = out.find((p) => p.address === due.address);
    if (same) same.qty += due.qty;
    else out.push({ ...due });
  }
  return out.filter((p) => p.qty > 0n);
}

/**
 * What an action pays out of the contract (in the contract asset) and to
 * whom, mirroring the validator's rules. Everything comes from the datum
 * (fees go to its `feeAddress`); the trailing parameter is ignored and only
 * kept so existing callers compile.
 */
export function payoutsFor(
  d: EscrowDatum,
  action: EscrowAction,
  _config?: PaydropConfig,
): { paid: bigint; payouts: Payout[] } {
  switch (action.kind) {
    case "Withdraw": {
      // Milestones already refunded are no longer in the contract.
      const total = d.milestones.reduce((s, m) => (m.status.kind === "Pending" ? s + m.amount : s), 0n);
      return { paid: total, payouts: merge([{ address: d.client, qty: total }]) };
    }
    case "Approve":
    case "ClaimTimeout": {
      const { amount } = milestoneOf(d, action.i);
      const f = feeOf(amount, d.feeBps);
      return {
        paid: amount,
        payouts: merge([
          { address: d.freelancer, qty: amount - f },
          { address: d.feeAddress, qty: f },
        ]),
      };
    }
    case "Resolve": {
      const { amount } = milestoneOf(d, action.i);
      const df = feeOf(amount, d.disputeFeeBps);
      const x = action.toFreelancer;
      if (x < 0n || x > amount - df) {
        throw new Error(`toFreelancer must be between 0 and ${amount - df}`);
      }
      const f = feeOf(x, d.feeBps);
      return {
        paid: amount,
        payouts: merge([
          { address: d.freelancer, qty: x - f },
          { address: d.client, qty: amount - df - x },
          { address: d.feeAddress, qty: df + f },
        ]),
      };
    }
    case "DisputeTimeout": {
      const { amount } = milestoneOf(d, action.i);
      const h = amount / 2n;
      const f = feeOf(h, d.feeBps);
      return {
        paid: amount,
        payouts: merge([
          { address: d.freelancer, qty: h - f },
          { address: d.client, qty: amount - h },
          { address: d.feeAddress, qty: f },
        ]),
      };
    }
    case "Refund": {
      const { amount } = milestoneOf(d, action.i);
      return { paid: amount, payouts: merge([{ address: d.client, qty: amount }]) };
    }
    default:
      return { paid: 0n, payouts: [] };
  }
}

function setStatus(d: EscrowDatum, i: number, status: Status): EscrowDatum {
  milestoneOf(d, i);
  return { ...d, milestones: d.milestones.map((m, j) => (j === i ? { ...m, status } : m)) };
}

const keyHashOf = (address: string): string => {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) throw new Error(`${address} has no payment key`);
  return pubKeyHash;
};

/** True when both addresses share a payment key (wallets may expose several addresses per key). */
export const sameKey = (a: string, b: string): boolean => {
  if (a === b) return true;
  try {
    const ka = deserializeAddress(a).pubKeyHash;
    return Boolean(ka) && ka === deserializeAddress(b).pubKeyHash;
  } catch {
    return false;
  }
};

type Value = Record<string, bigint>;

function toValue(amounts: { unit: string; quantity: string }[]): Value {
  const v: Value = {};
  for (const a of amounts) v[a.unit] = (v[a.unit] ?? 0n) + BigInt(a.quantity);
  return v;
}

export type PaydropContractInput = {
  /** Reads chain state and submits. Give the wallet the same provider object. */
  provider: PaydropProvider;
  /** The wallet that pays, gets the change, and signs. */
  wallet: TxWallet;
  /** "preview", "preprod", "mainnet", or a devnet's `customNetwork(...)`. */
  network: NetworkInput;
  /** The Settings instance holding Paydrop's configuration. */
  settings: SettingsRef;
  /** Defaults to the blueprint bundled at build time. */
  blueprint?: Blueprint;
};

/** The action-specific pieces `act` puts around the spend of the contract. */
type ActPlan = {
  action: EscrowAction;
  /** The continuing datum; null = no continuing output (Withdraw, Close). */
  next: EscrowDatum | null;
  /** Addresses whose payment keys must sign. */
  signers: string[];
  /** Required arbiter keys for signatures collected in separate wallets. */
  signerHashes?: string[];
  from?: number;
  until?: number;
  meta: Record<string, unknown>;
};

export class PaydropContract {
  private readonly provider: PaydropProvider;
  private readonly wallet: TxWallet;
  private readonly network: NetworkInput;
  private readonly settings: SettingsRef;
  private readonly builder: TxBuilder;
  private readonly script: { cbor: string; policyId: string; address: string };
  private readonly networkId: 0 | 1;
  private readonly slots: SlotTiming;

  constructor(input: PaydropContractInput) {
    this.provider = input.provider;
    this.wallet = input.wallet;
    this.network = input.network;
    this.settings = input.settings;
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
    this.script = escrowScripts(input.settings, input.network, input.blueprint);
    const cfg = networkConfig(input.network);
    this.networkId = cfg.networkId === 1 ? 1 : 0;
    this.slots = cfg.slotConfig;
  }

  /** The escrow script, its policy id (= thread-token policy) and address. */
  scripts(): { cbor: string; policyId: string; address: string } {
    return this.script;
  }

  private plutusScript() {
    return { code: this.script.cbor, version: LANGUAGE_VERSION };
  }

  /** The Settings UTxO and Paydrop's current config. */
  async config(): Promise<{ utxo: UTxO; config: PaydropConfig }> {
    const utxo = await findSettingsUtxo(this.provider, this.settings);
    if (utxo === undefined) {
      throw new Error(
        `Settings UTxO not found at ${this.settings.address}. ` +
          "Launch it first (`just settings-init`).",
      );
    }
    return { utxo, config: decodeSettings(utxo.output.plutusData!, this.networkId).state.config };
  }

  /**
   * Open a contract: the wallet (the client) deposits the sum of the
   * milestones and mints the thread token. Fails while the protocol is paused.
   */
  async create(p: CreateParams): Promise<{ built: BuiltTx; tokenName: string }> {
    if (p.milestones.length === 0) throw new Error("A contract needs at least one milestone");
    const { utxo: settingsUtxo, config } = await this.config();
    if (config.pauseProtocol) throw new Error("Paydrop is paused: no new contracts");

    const { utxos, changeAddress } = await this.builder.readPayer(this.wallet);
    const seed = utxos[0];
    if (seed === undefined) throw new Error("No UTxOs found in wallet");
    const tokenName = tokenNameFor(seed);
    const datum = createDatum({ ...p, config, client: changeAddress });

    const now = await chainTime(this.provider);
    const firstDeadline = Number(p.milestones.reduce((a, m) => (m.deadline < a ? m.deadline : a), p.milestones[0]!.deadline));
    const until = Math.min(now + TX_TTL_MS, firstDeadline - 1);
    if (until <= now) throw new Error("Every deadline must be in the future");

    const total = p.milestones.reduce((s, m) => s + m.amount, 0n);
    const ada = p.asset.policy === "";
    const value: Value = ada
      ? { lovelace: total + CONTRACT_MIN_ADA }
      : { lovelace: CONTRACT_MIN_ADA, [p.asset.policy + p.asset.name]: total };
    value[this.script.policyId + tokenName] = 1n;

    const parts: TxPart[] = [
      spend.pubKey({ utxo: seed, label: "seed" }),
      mint.plutus({
        script: this.plutusScript(),
        redeemer: {
          data: mintActionToData({
            kind: "Create",
            seed: { txHash: seed.txHash, outputIndex: seed.outputIndex },
          }),
        },
        assets: { [tokenName]: 1n },
      }),
      output({
        address: this.script.address,
        value,
        datum: { type: "inline", data: escrowDatumToData(datum) },
        label: "escrow",
      }),
      referenceInput({ utxo: settingsUtxo, label: "settings" }),
      guard.pubKey({ address: changeAddress }),
      validity({ until }),
      metadata({
        metadataLabel: PAYDROP_LABEL,
        value: { ...termsMetadata(p.terms), token: tokenName },
      }),
    ];
    const built = await this.builder.build(parts, { payer: this.wallet });
    return { built, tokenName };
  }

  /** The contract UTxO at `ref`, decoded. */
  async view(ref: EscrowRef): Promise<ContractView> {
    const utxos = await this.provider.fetchUTxOs(ref.txHash, ref.outputIndex);
    const utxo = utxos.find(
      (u) => u.input.outputIndex === ref.outputIndex && u.output.address === this.script.address,
    );
    if (utxo === undefined) throw new Error(`No Paydrop contract at ${ref.txHash}#${ref.outputIndex}`);
    const view = this.toView(utxo);
    if (view === undefined) throw new Error(`${ref.txHash}#${ref.outputIndex} is not a Paydrop contract`);
    return view;
  }

  private toView(utxo: UTxO): ContractView | undefined {
    if (!utxo.output.plutusData) return undefined;
    const tokens = utxo.output.amount.filter(
      (a) => a.unit.startsWith(this.script.policyId) && a.unit !== this.script.policyId,
    );
    if (tokens.length !== 1 || tokens[0]!.quantity !== "1") return undefined;
    try {
      return {
        ref: { txHash: utxo.input.txHash, outputIndex: utxo.input.outputIndex },
        tokenName: tokens[0]!.unit.slice(this.script.policyId.length),
        datum: decodeEscrowDatum(utxo.output.plutusData, this.networkId),
        value: utxo.output.amount,
        utxo,
      };
    } catch {
      return undefined;
    }
  }

  /** The live contract carrying thread token `tokenName`, if any. */
  async find(tokenName: string): Promise<ContractView | undefined> {
    const utxos = await this.provider.fetchAddressUTxOs(
      this.script.address,
      this.script.policyId + tokenName,
    );
    for (const u of utxos) {
      const v = this.toView(u);
      if (v !== undefined && v.tokenName === tokenName) return v;
    }
    return undefined;
  }

  /** Live contracts where `address` is the client or the freelancer. */
  async listFor(address: string): Promise<ContractView[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.script.address);
    return utxos
      .map((u) => this.toView(u))
      .filter(
        (v): v is ContractView =>
          v !== undefined && (sameKey(v.datum.client, address) || sameKey(v.datum.freelancer, address)),
      );
  }

  /** Every live contract (e.g. for the arbiters' view of open disputes). */
  async listAll(): Promise<ContractView[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.script.address);
    return utxos.map((u) => this.toView(u)).filter((v): v is ContractView => v !== undefined);
  }

  /**
   * The transactions that touched the contract's thread token, oldest first,
   * with their Paydrop metadata. Needs a Blockfrost-compatible indexer.
   */
  async history(tokenName: string): Promise<HistoryEntry[]> {
    const unit = this.script.policyId + tokenName;
    const txs: { tx_hash: string; block_time: number }[] = [];
    for (let page = 1; ; page++) {
      const batch: { tx_hash: string; block_time: number }[] = await this.provider.get(
        `assets/${unit}/transactions?order=asc&count=100&page=${page}`,
      );
      txs.push(...batch);
      if (batch.length < 100) break;
    }
    const entries: HistoryEntry[] = [];
    for (const tx of txs) {
      let meta: unknown;
      try {
        const labels: { label: string; json_metadata: unknown }[] = await this.provider.get(
          `txs/${tx.tx_hash}/metadata`,
        );
        meta = labels.find((l) => Number(l.label) === PAYDROP_LABEL)?.json_metadata;
      } catch {
        meta = undefined;
      }
      const action =
        meta && typeof meta === "object" && "action" in meta ? String(meta.action) : "unknown";
      entries.push({ txHash: tx.tx_hash, action, metadata: meta, time: tx.block_time * 1000 });
    }
    return entries;
  }

  /** Build a spend of the contract at `ref` following `plan`. */
  private async act(
    view: ContractView,
    plan: ActPlan,
    opts: { coSigners?: TxWallet[] } = {},
  ): Promise<BuiltTx> {
    const d = view.datum;
    // Only Resolve reads Settings (the arbiter panel); every other exit works
    // without it, so a closed or reshaped Settings cannot strand funds.
    const settings = plan.action.kind === "Resolve" ? await this.config() : undefined;
    const { paid, payouts } = payoutsFor(d, plan.action);

    const ada = d.assetPolicy === "";
    const assetUnit = ada ? "lovelace" : d.assetPolicy + d.assetName;
    const parts: TxPart[] = [
      spend.plutus({
        utxo: view.utxo,
        script: this.plutusScript(),
        redeemer: { data: escrowActionToData(plan.action) },
        label: "escrow",
      }),
    ];
    if (plan.next !== null) {
      const value = toValue(view.value);
      value[assetUnit] = (value[assetUnit] ?? 0n) - paid;
      if (value[assetUnit] === 0n && assetUnit !== "lovelace") delete value[assetUnit];
      parts.push(
        output({
          address: view.utxo.output.address,
          value,
          datum: { type: "inline", data: escrowDatumToData(plan.next) },
          label: "escrow",
        }),
      );
    } else {
      parts.push(
        mint.plutus({
          script: this.plutusScript(),
          redeemer: { data: mintActionToData({ kind: "Burn" }) },
          assets: { [view.tokenName]: -1n },
        }),
      );
    }
    payouts.forEach((p, n) =>
      parts.push(
        output({
          address: p.address,
          value: ada
            ? { lovelace: p.qty < MIN_ADA_PAYOUT ? MIN_ADA_PAYOUT : p.qty }
            : { [assetUnit]: p.qty },
          label: `payout${n}`,
        }),
      ),
    );
    if (settings) parts.push(referenceInput({ utxo: settings.utxo, label: "settings" }));
    const keys = new Set([...plan.signers.map(keyHashOf), ...(plan.signerHashes ?? [])]);
    for (const k of keys) parts.push(guard.pubKey({ keyHash: k }));
    if (plan.from !== undefined || plan.until !== undefined) {
      parts.push(validity({ from: plan.from, until: plan.until }));
    }
    parts.push(
      metadata({
        metadataLabel: PAYDROP_LABEL,
        value: { ...plan.meta, token: view.tokenName } as never,
      }),
    );
    const built = await this.builder.build(parts, { payer: this.wallet });
    if (opts.coSigners && opts.coSigners.length > 0) {
      await built.sign({ signers: opts.coSigners as never, partial: true });
    }
    return built;
  }

  private async now(): Promise<number> {
    return chainTime(this.provider);
  }

  /** Freelancer accepts the deposited contract. */
  async accept(ref: EscrowRef): Promise<BuiltTx> {
    const v = await this.view(ref);
    return this.act(v, {
      action: { kind: "Accept" },
      next: { ...v.datum, accepted: true },
      signers: [v.datum.freelancer],
      meta: { action: "Accept" },
    });
  }

  /** Client takes everything back before the freelancer accepts. */
  async withdraw(ref: EscrowRef): Promise<BuiltTx> {
    const v = await this.view(ref);
    return this.act(v, {
      action: { kind: "Withdraw" },
      next: null,
      signers: [v.datum.client],
      meta: { action: "Withdraw" },
    });
  }

  /** Freelancer marks milestone `i` delivered, with `proof` in metadata. */
  async deliver(ref: EscrowRef, i: number, proof: string): Promise<BuiltTx> {
    const v = await this.view(ref);
    const m = milestoneOf(v.datum, i);
    const now = await this.now();
    const until = alignDown(Math.min(now + TX_TTL_MS, Number(m.deadline)), this.slots);
    if (until <= now) throw new Error(`Milestone ${i}'s deadline has passed`);
    return this.act(v, {
      action: { kind: "Deliver", i },
      next: setStatus(v.datum, i, { kind: "Delivered", at: BigInt(until) }),
      signers: [v.datum.freelancer],
      until,
      meta: deliveryMetadata(i, proof),
    });
  }

  /** Client approves milestone `i`: the freelancer is paid (minus the fee). */
  async approve(ref: EscrowRef, i: number): Promise<BuiltTx> {
    const v = await this.view(ref);
    return this.act(v, {
      action: { kind: "Approve", i },
      next: setStatus(v.datum, i, { kind: "Paid" }),
      signers: [v.datum.client],
      meta: { action: "Approve", milestone: i },
    });
  }

  /** Freelancer claims milestone `i` once the review period has passed. */
  async claimTimeout(ref: EscrowRef, i: number): Promise<BuiltTx> {
    const v = await this.view(ref);
    const s = milestoneOf(v.datum, i).status;
    if (s.kind !== "Delivered") throw new Error(`Milestone ${i} is not delivered`);
    return this.act(v, {
      action: { kind: "ClaimTimeout", i },
      next: setStatus(v.datum, i, { kind: "Paid" }),
      signers: [v.datum.freelancer],
      from: await this.fromAfter(Number(s.at + v.datum.reviewPeriod)),
      meta: { action: "ClaimTimeout", milestone: i },
    });
  }

  /** Client disputes delivered milestone `i` within the review period. */
  async dispute(ref: EscrowRef, i: number, reason: string): Promise<BuiltTx> {
    const v = await this.view(ref);
    const s = milestoneOf(v.datum, i).status;
    if (s.kind !== "Delivered") throw new Error(`Milestone ${i} is not delivered`);
    const now = await this.now();
    const limit = Number(s.at + v.datum.reviewPeriod);
    const until = alignDown(Math.min(now + TX_TTL_MS, limit), this.slots);
    if (until <= now) throw new Error(`Milestone ${i}'s review period has ended`);
    return this.act(v, {
      action: { kind: "Dispute", i },
      next: setStatus(v.datum, i, { kind: "Disputed", at: BigInt(until) }),
      signers: [v.datum.client],
      until,
      meta: disputeMetadata(i, reason),
    });
  }

  /**
   * Arbiters split disputed milestone `i`: `toFreelancer` (before the fee) to
   * the freelancer, the rest after the dispute fee to the client. Every
   * `coSigners` wallet must be an arbiter; they sign here (partially). The
   * paying wallet signs when the caller calls `built.sign()`.
   */
  async resolve(
    ref: EscrowRef,
    i: number,
    toFreelancer: bigint,
    note: string,
    coSigners: TxWallet[],
  ): Promise<BuiltTx> {
    const v = await this.view(ref);
    const addresses = await Promise.all(coSigners.map((w) => w.getChangeAddress()));
    return this.act(
      v,
      {
        action: { kind: "Resolve", i, toFreelancer },
        next: setStatus(v.datum, i, { kind: "Resolved" }),
        signers: addresses,
        meta: resolveMetadata(i, note),
      },
      { coSigners },
    );
  }

  /** Build once, then exchange partialTx between arbiters. Does not sign. */
  async resolveUnsigned(ref: EscrowRef, i: number, toFreelancer: bigint, note: string, arbiterKeyHashes: string[]): Promise<BuiltTx> {
    const { config } = await this.config();
    const hashes = [...new Set(arbiterKeyHashes)];
    if (hashes.length < Number(config.arbiterThreshold) || hashes.some(hash => !config.arbiters.includes(hash))) {
      throw new Error("Choose a quorum of current Settings arbiters");
    }
    const v = await this.view(ref);
    return this.act(v, { action: { kind: "Resolve", i, toFreelancer },
      next: setStatus(v.datum, i, { kind: "Resolved" }), signers: [], signerHashes: hashes,
      meta: resolveMetadata(i, note) });
  }

  /** Either party takes the 50/50 exit once the arbiters' time is up. */
  async disputeTimeout(ref: EscrowRef, i: number): Promise<BuiltTx> {
    const v = await this.view(ref);
    const s = milestoneOf(v.datum, i).status;
    if (s.kind !== "Disputed") throw new Error(`Milestone ${i} is not disputed`);
    const me = await this.wallet.getChangeAddress();
    const signer = sameKey(me, v.datum.freelancer) ? v.datum.freelancer : v.datum.client;
    return this.act(v, {
      action: { kind: "DisputeTimeout", i },
      next: setStatus(v.datum, i, { kind: "Resolved" }),
      signers: [signer],
      from: await this.fromAfter(Number(s.at + v.datum.disputeTimeout)),
      meta: { action: "DisputeTimeout", milestone: i },
    });
  }

  /** Client takes back undelivered milestone `i` after its deadline. */
  async refund(ref: EscrowRef, i: number): Promise<BuiltTx> {
    const v = await this.view(ref);
    const m = milestoneOf(v.datum, i);
    return this.act(v, {
      action: { kind: "Refund", i },
      next: setStatus(v.datum, i, { kind: "Refunded" }),
      signers: [v.datum.client],
      from: await this.fromAfter(Number(m.deadline)),
      meta: { action: "Refund", milestone: i },
    });
  }

  /** Client closes a finished contract: burns the token, recovers the min ADA. */
  async close(ref: EscrowRef): Promise<BuiltTx> {
    const v = await this.view(ref);
    return this.act(v, {
      action: { kind: "Close" },
      next: null,
      signers: [v.datum.client],
      meta: { action: "Close" },
    });
  }

  /**
   * A validity start strictly after `limit` (the script checks `lb > limit`),
   * failing early if the chain has not reached it yet.
   */
  private async fromAfter(limit: number): Promise<number> {
    const from = limit + 1;
    const now = await this.now();
    if (now < from + this.slots.slotLength) {
      throw new Error(`Too early: available after ${new Date(from + this.slots.slotLength).toISOString()}`);
    }
    return from;
  }
}
