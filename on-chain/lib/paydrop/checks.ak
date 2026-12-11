//// Pure helpers shared by the escrow mint and spend rules.

use aiken/cbor
use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash, blake2b_256}
use aiken/interval.{Finite}
use cardano/address.{Address, Credential, VerificationKey}
use cardano/assets.{AssetName, PolicyId, quantity_of}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use paydrop/types.{EscrowDatum, Milestone, Status}

/// Fee in basis points, rounded down.
pub fn fee_of(amount: Int, bps: Int) -> Int {
  amount * bps / 10000
}

/// The verification key behind a key-payment address. Fails for scripts.
pub fn key_of(addr: Address) -> VerificationKeyHash {
  expect VerificationKey(key) = addr.payment_credential
  key
}

/// Whether the address's payment key signed the transaction.
pub fn signed_by(tx: Transaction, addr: Address) -> Bool {
  list.has(tx.extra_signatories, key_of(addr))
}

/// Thread-token name derived from the seed UTxO: unique because a UTxO can
/// only be spent once.
pub fn token_name_for(seed: OutputReference) -> AssetName {
  blake2b_256(cbor.serialise(seed))
}

/// The (finite) end of the validity range. Fails when unbounded.
pub fn upper_bound(tx: Transaction) -> Int {
  expect Finite(t) = tx.validity_range.upper_bound.bound_type
  t
}

/// The (finite) start of the validity range. Fails when unbounded.
pub fn lower_bound(tx: Transaction) -> Int {
  expect Finite(t) = tx.validity_range.lower_bound.bound_type
  t
}

/// Whether the outputs to exactly `to` hold at least `qty` of the asset in
/// total. A non-positive `qty` needs no output.
pub fn paid_at_least(
  outputs: List<Output>,
  to: Address,
  policy: PolicyId,
  name: AssetName,
  qty: Int,
) -> Bool {
  if qty <= 0 {
    True
  } else {
    let paid = list.foldl(
      outputs,
      0,
      fn(o, acc) {
        if o.address == to {
          acc + quantity_of(o.value, policy, name)
        } else {
          acc
        }
      },
    )
    paid >= qty
  }
}

/// The input being validated.
pub fn own_input(tx: Transaction, own_ref: OutputReference) -> Input {
  expect Some(input) = transaction.find_input(tx.inputs, own_ref)
  input
}

/// Exactly one input of the transaction is locked by `own_cred`: prevents
/// double satisfaction across contracts.
pub fn single_script_input(tx: Transaction, own_cred: Credential) -> Bool {
  list.count(
    tx.inputs,
    fn(i) { i.output.address.payment_credential == own_cred },
  ) == 1
}

/// The thread token carried by the input: exactly one token of the own
/// policy, quantity 1. Fails otherwise (e.g. a forged UTxO without it).
pub fn thread_token(input: Input, own_policy: PolicyId) -> AssetName {
  expect [Pair(name, 1)] = input.output.value
    |> assets.tokens(own_policy)
    |> dict.to_pairs()
  name
}

/// Whether the transaction burns the thread token.
pub fn burns(tx: Transaction, own_policy: PolicyId, token: AssetName) -> Bool {
  quantity_of(tx.mint, own_policy, token) == -1
}

/// No output of the transaction is locked by `cred` (the contract ends).
pub fn no_output_to(tx: Transaction, cred: Credential) -> Bool {
  !list.any(tx.outputs, fn(o) { o.address.payment_credential == cred })
}

/// The continuing output: exactly one output at the input's address, with the
/// thread token, inline datum `expected`, at least `input − asset_paid` of the
/// contract asset and no less lovelace than the input (minus `asset_paid` when
/// the asset is ADA).
pub fn continuing_ok(
  tx: Transaction,
  input: Input,
  own_policy: PolicyId,
  token: AssetName,
  expected: EscrowDatum,
  asset_paid: Int,
) -> Bool {
  let in_out = input.output
  expect [out] = list.filter(tx.outputs, fn(o) { o.address == in_out.address })
  expect InlineDatum(raw) = out.datum
  expect d: EscrowDatum = raw
  let policy = expected.asset_policy
  let name = expected.asset_name
  let lovelace_paid = if policy == assets.ada_policy_id {
    asset_paid
  } else {
    0
  }
  and {
    d == expected,
    quantity_of(out.value, own_policy, token) == 1,
    quantity_of(out.value, policy, name) >= quantity_of(
      in_out.value,
      policy,
      name,
    ) - asset_paid,
    assets.lovelace_of(out.value) >= assets.lovelace_of(in_out.value) - lovelace_paid,
  }
}

/// Milestone `i`; fails on a bad index.
pub fn milestone(d: EscrowDatum, i: Int) -> Milestone {
  expect Some(m) = list.at(d.milestones, i)
  m
}

/// `d` with milestone `i` set to `s`; fails on a bad index.
pub fn set_status(d: EscrowDatum, i: Int, s: Status) -> EscrowDatum {
  expect i >= 0 && i < list.length(d.milestones)
  EscrowDatum {
    ..d,
    milestones: list.indexed_map(
      d.milestones,
      fn(j, m) {
        if j == i {
          Milestone { ..m, status: s }
        } else {
          m
        }
      },
    ),
  }
}

/// Sum of all milestone amounts.
pub fn total(d: EscrowDatum) -> Int {
  list.foldl(d.milestones, 0, fn(m, acc) { acc + m.amount })
}
