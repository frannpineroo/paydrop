import {
  type Data,
  deserializeAddress,
  deserializeDatum,
  mConStr,
  mConStr0,
  mConStr1,
  mPubKeyAddress,
  mScriptAddress,
  serializeAddressObj,
} from "@meshsdk/core";

// TypeScript mirrors of the on-chain types in on-chain/lib/paydrop/types.ak,
// with their Plutus data codecs. Constructor indices follow the declaration
// order there; that order is part of the on-chain ABI. Addresses are bech32
// strings; hex strings are bytes. No Node-only dependencies.

export type PaydropConfig = {
  /** Only blocks creating new contracts. */
  pauseProtocol: boolean;
  /** Fee on each payout to the freelancer, basis points. */
  feeBps: bigint;
  /** Extra fee on an arbitrated milestone, basis points. */
  disputeFeeBps: bigint;
  feeAddress: string;
  /** Arbiter payment key hashes (hex). */
  arbiters: string[];
  arbiterThreshold: bigint;
  /** ms the arbiters have to resolve a dispute. */
  disputeTimeout: bigint;
};

export type Status =
  | { kind: "Pending" }
  | { kind: "Delivered"; at: bigint }
  | { kind: "Disputed"; at: bigint }
  | { kind: "Paid" }
  | { kind: "Refunded" }
  | { kind: "Resolved" };

export type Milestone = { amount: bigint; deadline: bigint; status: Status };

export type EscrowDatum = {
  client: string;
  freelancer: string;
  /** Contract asset; "" and "" = ADA. */
  assetPolicy: string;
  /** Hex asset name. */
  assetName: string;
  /** blake2b-256 of the terms (hex). */
  termsHash: string;
  feeBps: bigint;
  disputeFeeBps: bigint;
  /** Where fees are paid; copied from Settings at creation. */
  feeAddress: string;
  disputeTimeout: bigint;
  reviewPeriod: bigint;
  accepted: boolean;
  milestones: Milestone[];
};

export type EscrowAction =
  | { kind: "Accept" }
  | { kind: "Withdraw" }
  | { kind: "Deliver"; i: number }
  | { kind: "Approve"; i: number }
  | { kind: "ClaimTimeout"; i: number }
  | { kind: "Dispute"; i: number }
  | { kind: "Resolve"; i: number; toFreelancer: bigint }
  | { kind: "DisputeTimeout"; i: number }
  | { kind: "Refund"; i: number }
  | { kind: "Close" };

export type MintAction =
  | { kind: "Create"; seed: { txHash: string; outputIndex: number } }
  | { kind: "Burn" };

export const STATUS_KINDS = [
  "Pending",
  "Delivered",
  "Disputed",
  "Paid",
  "Refunded",
  "Resolved",
] as const;

export const ACTION_KINDS = [
  "Accept",
  "Withdraw",
  "Deliver",
  "Approve",
  "ClaimTimeout",
  "Dispute",
  "Resolve",
  "DisputeTimeout",
  "Refund",
  "Close",
] as const;

// ---------------------------------- encode -----------------------------------

const bool = (b: boolean): Data => (b ? mConStr1([]) : mConStr0([]));

/** A bech32 address as a Plutus `Address`. */
export function addressToData(bech32: string): Data {
  const a = deserializeAddress(bech32);
  const stakeIsScript = a.stakeScriptCredentialHash !== "";
  const stake = stakeIsScript ? a.stakeScriptCredentialHash : a.stakeCredentialHash;
  return a.pubKeyHash
    ? mPubKeyAddress(a.pubKeyHash, stake, stakeIsScript)
    : mScriptAddress(a.scriptHash, stake, stakeIsScript);
}

function statusToData(s: Status): Data {
  const index = STATUS_KINDS.indexOf(s.kind);
  return "at" in s ? mConStr(index, [s.at]) : mConStr(index, []);
}

export function escrowDatumToData(d: EscrowDatum): Data {
  return mConStr0([
    addressToData(d.client),
    addressToData(d.freelancer),
    d.assetPolicy,
    d.assetName,
    d.termsHash,
    d.feeBps,
    d.disputeFeeBps,
    addressToData(d.feeAddress),
    d.disputeTimeout,
    d.reviewPeriod,
    bool(d.accepted),
    d.milestones.map((m) => mConStr0([m.amount, m.deadline, statusToData(m.status)])),
  ]);
}

export function escrowActionToData(a: EscrowAction): Data {
  const index = ACTION_KINDS.indexOf(a.kind);
  if (a.kind === "Resolve") return mConStr(index, [a.i, a.toFreelancer]);
  return "i" in a ? mConStr(index, [a.i]) : mConStr(index, []);
}

export function mintActionToData(a: MintAction): Data {
  return a.kind === "Create"
    ? mConStr0([mConStr0([a.seed.txHash, a.seed.outputIndex])])
    : mConStr1([]);
}

/** `ProtocolSettings { config }`: the Settings `current` value. */
export function paydropConfigToData(c: PaydropConfig): Data {
  return mConStr0([
    mConStr0([
      bool(c.pauseProtocol),
      c.feeBps,
      c.disputeFeeBps,
      addressToData(c.feeAddress),
      c.arbiters,
      c.arbiterThreshold,
      c.disputeTimeout,
    ]),
  ]);
}

// ---------------------------------- decode -----------------------------------

/** Plutus data as returned by `deserializeDatum` (JSON form). */
export type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  int?: number | bigint;
  bytes?: string;
  list?: PlutusJson[];
};

class DecodeError extends Error {}

/**
 * A constructor's fields, checking its index and arity. Every JS object
 * inherits a `constructor` property, so check its type, not its presence.
 */
function constr(v: PlutusJson | undefined, index?: number, arity?: number): PlutusJson[] {
  const c = v?.constructor;
  if (typeof c !== "number" && typeof c !== "bigint") throw new DecodeError("not a constructor");
  if (index !== undefined && Number(c) !== index) throw new DecodeError("wrong constructor");
  const fields = v?.fields ?? [];
  if (arity !== undefined && fields.length !== arity) throw new DecodeError("wrong arity");
  return fields;
}

const index = (v: PlutusJson | undefined) => {
  constr(v);
  return Number(v!.constructor);
};

function int(v: PlutusJson | undefined): bigint {
  if (v?.int === undefined) throw new DecodeError("not an integer");
  return BigInt(v.int);
}

function bytes(v: PlutusJson | undefined): string {
  if (typeof v?.bytes !== "string") throw new DecodeError("not bytes");
  return v.bytes;
}

function list(v: PlutusJson | undefined): PlutusJson[] {
  if (!Array.isArray(v?.list)) throw new DecodeError("not a list");
  return v.list;
}

function decodeBool(v: PlutusJson | undefined): boolean {
  const i = index(v);
  if (i > 1) throw new DecodeError("not a Bool");
  return i === 1;
}

/** A Plutus `Address` as bech32 (network id 0 = testnets). */
export function dataToAddress(v: PlutusJson, networkId = 0): string {
  constr(v, 0, 2);
  return serializeAddressObj(v as never, networkId);
}

function decodeStatus(v: PlutusJson | undefined): Status {
  const kind = STATUS_KINDS[index(v)];
  if (kind === undefined) throw new DecodeError("not a Status");
  if (kind === "Delivered" || kind === "Disputed") {
    return { kind, at: int(constr(v, index(v), 1)[0]) };
  }
  constr(v, index(v), 0);
  return { kind };
}

function wrap<T>(what: string, f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof DecodeError) throw new Error(`Not a ${what}: ${e.message}`);
    throw e;
  }
}

/** Decode a contract UTxO's inline datum (CBOR hex). */
export function decodeEscrowDatum(cbor: string, networkId = 0): EscrowDatum {
  return decodeEscrowDatumJson(deserializeDatum<PlutusJson>(cbor), networkId);
}

export function decodeEscrowDatumJson(json: PlutusJson, networkId = 0): EscrowDatum {
  return wrap("EscrowDatum", () => {
    const f = constr(json, 0, 12);
    return {
      client: dataToAddress(f[0]!, networkId),
      freelancer: dataToAddress(f[1]!, networkId),
      assetPolicy: bytes(f[2]),
      assetName: bytes(f[3]),
      termsHash: bytes(f[4]),
      feeBps: int(f[5]),
      disputeFeeBps: int(f[6]),
      feeAddress: dataToAddress(f[7]!, networkId),
      disputeTimeout: int(f[8]),
      reviewPeriod: int(f[9]),
      accepted: decodeBool(f[10]),
      milestones: list(f[11]).map((m) => {
        const [amount, deadline, status] = constr(m, 0, 3);
        return { amount: int(amount), deadline: int(deadline), status: decodeStatus(status) };
      }),
    };
  });
}

/** Decode a `ProtocolSettings { config }` value (Plutus JSON form). */
export function decodePaydropConfigJson(json: PlutusJson, networkId = 0): PaydropConfig {
  return wrap("ProtocolSettings record", () => {
    const [config] = constr(json, 0, 1);
    const f = constr(config, 0, 7);
    return {
      pauseProtocol: decodeBool(f[0]),
      feeBps: int(f[1]),
      disputeFeeBps: int(f[2]),
      feeAddress: dataToAddress(f[3]!, networkId),
      arbiters: list(f[4]).map(bytes),
      arbiterThreshold: int(f[5]),
      disputeTimeout: int(f[6]),
    };
  });
}

/** Decode a `ProtocolSettings { config }` value (CBOR hex). */
export function decodePaydropConfig(cbor: string, networkId = 0): PaydropConfig {
  return decodePaydropConfigJson(deserializeDatum<PlutusJson>(cbor), networkId);
}
