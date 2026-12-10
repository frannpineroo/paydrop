//// Pure helpers shared by the escrow mint and spend rules.

use aiken/cbor
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash, blake2b_256}
use aiken/interval.{Finite}
use cardano/address.{Address, VerificationKey}
use cardano/assets.{AssetName, PolicyId, quantity_of}
use cardano/transaction.{Output, OutputReference, Transaction}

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
    let paid =
      list.foldl(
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

