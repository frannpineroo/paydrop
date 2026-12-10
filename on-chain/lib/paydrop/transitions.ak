//// Spend rules of the escrow (spec §5.4): one function per `EscrowAction`.

use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use paydrop/checks.{
  burns, continuing_ok, lower_bound, milestone, own_input, paid_at_least,
  set_status, signed_by, single_script_input, thread_token, total, upper_bound,
}
use paydrop/types.{
  Accept, Deliver, Delivered, EscrowAction, EscrowDatum, PaydropConfig, Pending,
  Refund, Refunded, Withdraw,
}

/// Validate spending the contract UTxO at `own_ref` with datum `d`.
/// `config_reader` reads Settings lazily: only payouts to `fee_address` and
/// arbiter resolution need it, so the other actions work without the Settings
/// reference input.
pub fn validate_spend(
  config_reader: fn() -> PaydropConfig,
  own_policy: PolicyId,
  d: EscrowDatum,
  r: EscrowAction,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  let input = own_input(tx, own_ref)
  let token = thread_token(input, own_policy)
  let own_cred = input.output.address.payment_credential
  // Common rule for every action that keeps the contract alive: a single
  // script input and a continuing output with `next` and the value left.
  let continues = fn(next: EscrowDatum, asset_paid: Int) {
    single_script_input(tx, own_cred) && continuing_ok(
      tx,
      input,
      own_policy,
      token,
      next,
      asset_paid,
    )
  }
  let pays = fn(addr, qty) {
    paid_at_least(tx.outputs, addr, d.asset_policy, d.asset_name, qty)
  }
  when r is {
    Accept -> and {
        signed_by(tx, d.freelancer),
        !d.accepted,
        continues(EscrowDatum { ..d, accepted: True }, 0),
      }
    Withdraw -> and {
        signed_by(tx, d.client),
        !d.accepted,
        pays(d.client, total(d)),
        burns(tx, own_policy, token),
      }
    Deliver { i } -> {
      let m = milestone(d, i)
      let ub = upper_bound(tx)
      and {
        signed_by(tx, d.freelancer),
        d.accepted,
        m.status == Pending,
        ub <= m.deadline,
        continues(set_status(d, i, Delivered { at: ub }), 0),
      }
    }
    Refund { i } -> {
      let m = milestone(d, i)
      and {
        signed_by(tx, d.client),
        m.status == Pending,
        lower_bound(tx) > m.deadline,
        pays(d.client, m.amount),
        continues(set_status(d, i, Refunded), m.amount),
      }
    }
    _ -> {
      // Payout actions arrive with Task 4.
      let _config = config_reader()
      False
    }
  }
}
