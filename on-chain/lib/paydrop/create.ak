//// Thread-token mint rules: `Create` opens a contract, `Burn` ends one.

use aiken/collection/dict
use aiken/collection/list
use cardano/address.{Script, VerificationKey}
use cardano/assets.{PolicyId, quantity_of}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use paydrop/checks.{signed_by, token_name_for, upper_bound}
use paydrop/types.{EscrowDatum, PaydropConfig, Pending}

/// Create (spec §5.4): spends `seed`, mints exactly one thread token named
/// after it, and locks a valid, fully funded `EscrowDatum` in exactly one
/// output at the script address. Signed by the client; not while paused.
pub fn validate_create(
  config: PaydropConfig,
  own_policy: PolicyId,
  seed: OutputReference,
  tx: Transaction,
) -> Bool {
  let Transaction { inputs, outputs, mint, .. } = tx
  let name = token_name_for(seed)
  expect [Pair(minted_name, 1)] = mint
    |> assets.tokens(own_policy)
    |> dict.to_pairs()
  expect [out] = list.filter(
    outputs,
    fn(o) { o.address.payment_credential == Script(own_policy) },
  )
  expect InlineDatum(raw) = out.datum
  expect d: EscrowDatum = raw
  // Both parties must be key credentials.
  expect VerificationKey(_) = d.client.payment_credential
  expect VerificationKey(_) = d.freelancer.payment_credential
  let ub = upper_bound(tx)
  let total = list.foldl(d.milestones, 0, fn(m, acc) { acc + m.amount })
  and {
    !config.pause_protocol,
    list.any(inputs, fn(i) { i.output_reference == seed }),
    minted_name == name,
    quantity_of(out.value, own_policy, name) == 1,
    d.asset_policy != own_policy,
    d.client != d.freelancer,
    signed_by(tx, d.client),
    d.milestones != [],
    list.all(
      d.milestones,
      fn(m) { m.status == Pending && m.amount > 0 && m.deadline > ub },
    ),
    d.fee_bps == config.fee_bps,
    d.dispute_fee_bps == config.dispute_fee_bps,
    d.fee_address == config.fee_address,
    d.dispute_timeout == config.dispute_timeout,
    // Range checks on the copied config. With both fees in 0..=10000,
    // `Resolve` is always satisfiable (e.g. x = 0: client gets amount − df,
    // fee address df) and no payout of `DisputeTimeout` is negative.
    0 <= d.fee_bps,
    d.fee_bps <= 10000,
    0 <= d.dispute_fee_bps,
    d.dispute_fee_bps <= 10000,
    d.dispute_timeout > 0,
    !d.accepted,
    d.review_period > 0,
    quantity_of(out.value, d.asset_policy, d.asset_name) >= total,
  }
}

/// Burn: exactly one token of the own policy is burned. The token sits at the
/// script, so the spend rules (Withdraw/Close) decide when this can happen.
pub fn validate_burn(own_policy: PolicyId, tx: Transaction) -> Bool {
  expect [Pair(_, -1)] = tx.mint |> assets.tokens(own_policy) |> dict.to_pairs()
  True
}
