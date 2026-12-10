//// Spend rules of the escrow (spec §5.4): one function per `EscrowAction`.

use aiken/collection/list
use cardano/address.{Address}
use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use contracts_library/smart_wallet/checks.{members_signed} as wallet_checks
use paydrop/checks.{
  burns, continuing_ok, fee_of, lower_bound, milestone, no_output_to, own_input,
  paid_at_least, set_status, signed_by, single_script_input, thread_token,
  upper_bound,
}
use paydrop/types.{
  Accept, Approve, ClaimTimeout, Close, Deliver, Delivered, Dispute,
  DisputeTimeout, Disputed, EscrowAction, EscrowDatum, Paid, PaydropConfig,
  Pending, Refund, Refunded, Resolve, Resolved, Withdraw,
}

/// Validate spending the contract UTxO at `own_ref` with datum `d`.
/// `config_reader` reads Settings lazily and is only called by `Resolve` (the
/// arbiter panel). Every other action works without the Settings reference
/// input, so closing or reshaping Settings can never strand funds: fees,
/// fee address and timeouts are snapshotted in the datum.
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
  // Every recipient gets at least its due; dues to the same address add up
  // (e.g. when the fee address is also the freelancer's).
  let pays_all = fn(dues: Pairs<Address, Int>) {
    list.all(
      dues,
      fn(due) {
        let combined = list.foldl(
          dues,
          0,
          fn(other, acc) {
            if other.1st == due.1st {
              acc + other.2nd
            } else {
              acc
            }
          },
        )
        pays(due.1st, combined)
      },
    )
  }
  // Milestone payout to the freelancer: `amount − fee`, fee to the fee address.
  let pays_freelancer = fn(amount: Int) {
    let f = fee_of(amount, d.fee_bps)
    pays_all([Pair(d.freelancer, amount - f), Pair(d.fee_address, f)])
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
        pays(d.client, pending_total(d)),
        burns(tx, own_policy, token),
        no_output_to(tx, own_cred),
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
    Approve { i } -> {
      let m = milestone(d, i)
      expect Delivered { .. } = m.status
      and {
        signed_by(tx, d.client),
        pays_freelancer(m.amount),
        continues(set_status(d, i, Paid), m.amount),
      }
    }
    ClaimTimeout { i } -> {
      let m = milestone(d, i)
      expect Delivered { at } = m.status
      and {
        signed_by(tx, d.freelancer),
        lower_bound(tx) > at + d.review_period,
        pays_freelancer(m.amount),
        continues(set_status(d, i, Paid), m.amount),
      }
    }
    Dispute { i } -> {
      let m = milestone(d, i)
      expect Delivered { at } = m.status
      let ub = upper_bound(tx)
      and {
        signed_by(tx, d.client),
        ub <= at + d.review_period,
        continues(set_status(d, i, Disputed { at: ub }), 0),
      }
    }
    Resolve { i, to_freelancer } -> {
      let m = milestone(d, i)
      expect Disputed { .. } = m.status
      let config = config_reader()
      let df = fee_of(m.amount, d.dispute_fee_bps)
      let f = fee_of(to_freelancer, d.fee_bps)
      and {
        members_signed(
          config.arbiters,
          config.arbiter_threshold,
          tx.extra_signatories,
        ),
        0 <= to_freelancer,
        to_freelancer <= m.amount - df,
        pays_all(
          [
            Pair(d.freelancer, to_freelancer - f),
            Pair(d.client, m.amount - df - to_freelancer),
            Pair(d.fee_address, df + f),
          ],
        ),
        continues(set_status(d, i, Resolved), m.amount),
      }
    }
    DisputeTimeout { i } -> {
      let m = milestone(d, i)
      expect Disputed { at } = m.status
      let h = m.amount / 2
      let f = fee_of(h, d.fee_bps)
      and {
        signed_by(tx, d.client) || signed_by(tx, d.freelancer),
        lower_bound(tx) > at + d.dispute_timeout,
        pays_all(
          [
            Pair(d.freelancer, h - f),
            Pair(d.client, m.amount - h),
            Pair(d.fee_address, f),
          ],
        ),
        continues(set_status(d, i, Resolved), m.amount),
      }
    }
    Close -> and {
        signed_by(tx, d.client),
        list.all(
          d.milestones,
          fn(m) {
            when m.status is {
              Paid | Refunded | Resolved -> True
              _ -> False
            }
          },
        ),
        burns(tx, own_policy, token),
        no_output_to(tx, own_cred),
      }
  }
}

/// What the client gets back on `Withdraw`: milestones not yet refunded.
fn pending_total(d: EscrowDatum) -> Int {
  list.foldl(
    d.milestones,
    0,
    fn(m, acc) {
      if m.status == Pending {
        acc + m.amount
      } else {
        acc
      }
    },
  )
}
