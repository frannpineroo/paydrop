use aiken/interval
use cardano/assets.{from_asset, from_lovelace}
use cardano/transaction.{Input, Output, Transaction}
use paydrop/fixtures.{
  accepted_datum, arbiter1, arbiter2, arbiter3, client_key, escrow_input,
  escrow_output, escrow_ref, freelancer_key, mock_client, mock_config,
  mock_datum, mock_fee_address, mock_freelancer, own_policy, pay, spend_tx,
  stranger_key, thread_name, with_status,
}
use paydrop/transitions.{validate_spend}
use paydrop/types.{
  Accept, Approve, ClaimTimeout, Close, Deliver, Delivered, Dispute,
  DisputeTimeout, Disputed, EscrowAction, EscrowDatum, Milestone, Paid,
  PaydropConfig, Pending, Refund, Refunded, Resolve, Resolved, Status, Withdraw,
}

pub fn run_with(paused: Bool, d: EscrowDatum, r: EscrowAction, tx: Transaction) {
  validate_spend(
    fn() { mock_config(paused) },
    own_policy,
    d,
    r,
    escrow_ref(),
    tx,
  )
}

pub fn run(d: EscrowDatum, r: EscrowAction, tx: Transaction) -> Bool {
  run_with(False, d, r, tx)
}

// ---------------------------------- Accept ------------------------------------

fn accept_tx(signer: ByteArray) -> Transaction {
  spend_tx(mock_datum(), 3000, accepted_datum(), 3000, [], 1000, 2000, [signer])
}

test accept_ok() {
  run(mock_datum(), Accept, accept_tx(freelancer_key))
}

test accept_twice() fail {
  let d = accepted_datum()
  run(d, Accept, spend_tx(d, 3000, d, 3000, [], 1000, 2000, [freelancer_key]))
}

test accept_by_client() fail {
  run(mock_datum(), Accept, accept_tx(client_key))
}

// --------------------------------- Withdraw -----------------------------------

fn withdraw_tx(d: EscrowDatum, paid: Int, burn: Int) -> Transaction {
  Transaction {
    ..spend_tx(d, 3000, d, 0, [], 1000, 2000, [client_key]),
    outputs: [pay(mock_client(), paid)],
    mint: from_asset(own_policy, thread_name(), burn),
  }
}

test withdraw_ok() {
  run(mock_datum(), Withdraw, withdraw_tx(mock_datum(), 3000, -1))
}

test withdraw_after_accept() fail {
  run(accepted_datum(), Withdraw, withdraw_tx(accepted_datum(), 3000, -1))
}

test withdraw_underpaid() fail {
  run(mock_datum(), Withdraw, withdraw_tx(mock_datum(), 2999, -1))
}

test withdraw_without_burn() fail {
  run(mock_datum(), Withdraw, withdraw_tx(mock_datum(), 3000, 0))
}

/// Milestone 0 was refunded before Accept: only milestone 1 (2000) is left.
fn refunded_first() -> EscrowDatum {
  with_status(mock_datum(), 0, Refunded)
}

test withdraw_after_refund_ok() {
  run(refunded_first(), Withdraw, withdraw_tx(refunded_first(), 2000, -1))
}

test withdraw_after_refund_underpaid() fail {
  run(refunded_first(), Withdraw, withdraw_tx(refunded_first(), 1999, -1))
}

test withdraw_with_continuing_output() fail {
  let tx = withdraw_tx(mock_datum(), 3000, -1)
  run(
    mock_datum(),
    Withdraw,
    Transaction {
      ..tx,
      outputs: [escrow_output(mock_datum(), 0), ..tx.outputs],
    },
  )
}

test withdraw_by_freelancer() fail {
  let tx = withdraw_tx(mock_datum(), 3000, -1)
  run(
    mock_datum(),
    Withdraw,
    Transaction { ..tx, extra_signatories: [freelancer_key] },
  )
}

// ---------------------------------- Deliver -----------------------------------

fn deliver_tx(d: EscrowDatum, at: Int, hi: Int) -> Transaction {
  spend_tx(
    d,
    3000,
    with_status(d, 0, Delivered { at }),
    3000,
    [],
    hi - 1000,
    hi,
    [freelancer_key],
  )
}

test deliver_ok() {
  run(
    accepted_datum(),
    Deliver { i: 0 },
    deliver_tx(accepted_datum(), 50_000, 50_000),
  )
}

test deliver_at_deadline_ok() {
  run(
    accepted_datum(),
    Deliver { i: 0 },
    deliver_tx(accepted_datum(), 100_000, 100_000),
  )
}

test deliver_wrong_at() fail {
  run(
    accepted_datum(),
    Deliver { i: 0 },
    deliver_tx(accepted_datum(), 40_000, 50_000),
  )
}

test deliver_before_accept() fail {
  run(mock_datum(), Deliver { i: 0 }, deliver_tx(mock_datum(), 50_000, 50_000))
}

test deliver_after_deadline() fail {
  run(
    accepted_datum(),
    Deliver { i: 0 },
    deliver_tx(accepted_datum(), 100_001, 100_001),
  )
}

test deliver_not_pending() fail {
  let d = with_status(accepted_datum(), 0, Delivered { at: 10 })
  run(d, Deliver { i: 0 }, deliver_tx(d, 50_000, 50_000))
}

test deliver_unbounded_range() fail {
  let tx = deliver_tx(accepted_datum(), 50_000, 50_000)
  run(
    accepted_datum(),
    Deliver { i: 0 },
    Transaction { ..tx, validity_range: interval.after(1000) },
  )
}

test deliver_by_client() fail {
  let tx = deliver_tx(accepted_datum(), 50_000, 50_000)
  run(
    accepted_datum(),
    Deliver { i: 0 },
    Transaction { ..tx, extra_signatories: [client_key] },
  )
}

test bad_index() fail {
  run(
    accepted_datum(),
    Deliver { i: 2 },
    deliver_tx(accepted_datum(), 50_000, 50_000),
  )
}

// ---------------------------------- Refund ------------------------------------

fn refund_tx(d: EscrowDatum, lo: Int, paid: Int, kept: Int) -> Transaction {
  spend_tx(
    d,
    3000,
    with_status(d, 0, Refunded),
    kept,
    [pay(mock_client(), paid)],
    lo,
    lo + 1000,
    [client_key],
  )
}

test refund_ok() {
  run(
    accepted_datum(),
    Refund { i: 0 },
    refund_tx(accepted_datum(), 100_001, 1000, 2000),
  )
}

test refund_before_accept_ok() {
  run(
    mock_datum(),
    Refund { i: 0 },
    refund_tx(mock_datum(), 100_001, 1000, 2000),
  )
}

test refund_before_deadline() fail {
  run(
    accepted_datum(),
    Refund { i: 0 },
    refund_tx(accepted_datum(), 100_000, 1000, 2000),
  )
}

test refund_delivered() fail {
  let d = with_status(accepted_datum(), 0, Delivered { at: 10 })
  run(d, Refund { i: 0 }, refund_tx(d, 100_001, 1000, 2000))
}

test refund_underpaid() fail {
  run(
    accepted_datum(),
    Refund { i: 0 },
    refund_tx(accepted_datum(), 100_001, 999, 2001),
  )
}

test refund_by_freelancer() fail {
  let tx = refund_tx(accepted_datum(), 100_001, 1000, 2000)
  run(
    accepted_datum(),
    Refund { i: 0 },
    Transaction { ..tx, extra_signatories: [freelancer_key] },
  )
}

// ------------------------------- Review Focus ---------------------------------

test two_escrow_inputs_rejected() fail {
  let d = accepted_datum()
  let tx = refund_tx(d, 100_001, 1000, 2000)
  let other = Input {
    ..escrow_input(d, 3000),
    output_reference: fixtures.mock_output_reference(7),
  }
  run(d, Refund { i: 0 }, Transaction { ..tx, inputs: [other, ..tx.inputs] })
}

test continuing_output_short_asset() fail {
  run(
    accepted_datum(),
    Refund { i: 0 },
    refund_tx(accepted_datum(), 100_001, 1000, 1999),
  )
}

test continuing_output_missing_token() fail {
  let d = accepted_datum()
  let tx = refund_tx(d, 100_001, 1000, 2000)
  expect [o, ..rest] = tx.outputs
  let stripped = Output {
    ..o,
    value: from_lovelace(2_000_000)
      |> assets.add(fixtures.usd_policy, fixtures.usd_name, 2000),
  }
  run(d, Refund { i: 0 }, Transaction { ..tx, outputs: [stripped, ..rest] })
}

test continuing_output_other_address() fail {
  let d = accepted_datum()
  let tx = refund_tx(d, 100_001, 1000, 2000)
  expect [o, ..rest] = tx.outputs
  run(
    d,
    Refund { i: 0 },
    Transaction {
      ..tx,
      outputs: [Output { ..o, address: mock_freelancer() }, ..rest],
    },
  )
}

test continuing_output_datum_changed_elsewhere() fail {
  let d = accepted_datum()
  let tx = deliver_tx(d, 50_000, 50_000)
  expect [o, ..rest] = tx.outputs
  let tampered = with_status(
    with_status(d, 0, Delivered { at: 50_000 }),
    1,
    Delivered { at: 50_000 },
  )
  run(
    d,
    Deliver { i: 0 },
    Transaction {
      ..tx,
      outputs: [
        Output { ..o, datum: transaction.InlineDatum(as_data(tampered)) },
        ..rest
      ],
    },
  )
}

test continuing_output_lovelace_stolen() fail {
  let d = accepted_datum()
  let tx = deliver_tx(d, 50_000, 50_000)
  expect [o, ..rest] = tx.outputs
  let poorer = from_lovelace(1_000_000)
    |> assets.add(fixtures.usd_policy, fixtures.usd_name, 3000)
    |> assets.add(own_policy, thread_name(), 1)
  run(
    d,
    Deliver { i: 0 },
    Transaction { ..tx, outputs: [Output { ..o, value: poorer }, ..rest] },
  )
}

test input_without_thread_token_rejected() fail {
  let d = accepted_datum()
  let tx = refund_tx(d, 100_001, 1000, 2000)
  expect [i, ..rest] = tx.inputs
  let forged = Input {
    ..i,
    output: Output {
      ..i.output,
      value: from_lovelace(2_000_000)
        |> assets.add(fixtures.usd_policy, fixtures.usd_name, 3000),
    },
  }
  run(d, Refund { i: 0 }, Transaction { ..tx, inputs: [forged, ..rest] })
}

// ------------------------------ payout fixtures -------------------------------

fn delivered() -> EscrowDatum {
  with_status(accepted_datum(), 0, Delivered { at: 50_000 })
}

fn disputed() -> EscrowDatum {
  with_status(accepted_datum(), 0, Disputed { at: 60_000 })
}

/// Pays out milestone 0 of `d` (1000 tUSD): contract keeps 2000.
fn payout_tx(
  d: EscrowDatum,
  next: Status,
  payouts: List<Output>,
  lo: Int,
  signers: List<ByteArray>,
) -> Transaction {
  spend_tx(
    d,
    3000,
    with_status(d, 0, next),
    2000,
    payouts,
    lo,
    lo + 1000,
    signers,
  )
}

fn approve_payouts() -> List<Output> {
  [pay(mock_freelancer(), 985), pay(mock_fee_address(), 15)]
}

// ---------------------------------- Approve -----------------------------------

test approve_ok() {
  run(
    delivered(),
    Approve { i: 0 },
    payout_tx(delivered(), Paid, approve_payouts(), 70_000, [client_key]),
  )
}

test approve_short_fee() fail {
  let payouts = [pay(mock_freelancer(), 985), pay(mock_fee_address(), 14)]
  run(
    delivered(),
    Approve { i: 0 },
    payout_tx(delivered(), Paid, payouts, 70_000, [client_key]),
  )
}

test approve_short_freelancer() fail {
  let payouts = [pay(mock_freelancer(), 984), pay(mock_fee_address(), 15)]
  run(
    delivered(),
    Approve { i: 0 },
    payout_tx(delivered(), Paid, payouts, 70_000, [client_key]),
  )
}

test approve_by_freelancer() fail {
  run(
    delivered(),
    Approve { i: 0 },
    payout_tx(delivered(), Paid, approve_payouts(), 70_000, [freelancer_key]),
  )
}

test approve_pending() fail {
  let d = accepted_datum()
  run(
    d,
    Approve { i: 0 },
    payout_tx(d, Paid, approve_payouts(), 70_000, [client_key]),
  )
}

fn fee_to_freelancer() -> EscrowDatum {
  EscrowDatum { ..delivered(), fee_address: mock_freelancer() }
}

/// A Settings reader that must never be called (Settings closed or reshaped).
fn no_settings() -> PaydropConfig {
  fail @"Settings must not be read"
}

fn run_without_settings(
  d: EscrowDatum,
  r: EscrowAction,
  tx: Transaction,
) -> Bool {
  validate_spend(no_settings, own_policy, d, r, escrow_ref(), tx)
}

test approve_fee_address_is_freelancer() {
  run_without_settings(
    fee_to_freelancer(),
    Approve { i: 0 },
    payout_tx(
      fee_to_freelancer(),
      Paid,
      [pay(mock_freelancer(), 1000)],
      70_000,
      [client_key],
    ),
  )
}

test approve_fee_address_is_freelancer_short() fail {
  run_without_settings(
    fee_to_freelancer(),
    Approve { i: 0 },
    payout_tx(
      fee_to_freelancer(),
      Paid,
      [pay(mock_freelancer(), 985)],
      70_000,
      [client_key],
    ),
  )
}

test approve_without_settings() {
  run_without_settings(
    delivered(),
    Approve { i: 0 },
    payout_tx(delivered(), Paid, approve_payouts(), 70_000, [client_key]),
  )
}

/// The fee goes to the datum's snapshot, not to whatever Settings says now.
test approve_fee_to_other_address_fails() fail {
  let payouts = [pay(mock_freelancer(), 985), pay(mock_client(), 15)]
  run_without_settings(
    delivered(),
    Approve { i: 0 },
    payout_tx(delivered(), Paid, payouts, 70_000, [client_key]),
  )
}

// -------------------------------- ClaimTimeout --------------------------------

test claim_timeout_without_settings() {
  run_without_settings(
    delivered(),
    ClaimTimeout { i: 0 },
    payout_tx(delivered(), Paid, approve_payouts(), 60_001, [freelancer_key]),
  )
}

test claim_timeout_ok() {
  run(
    delivered(),
    ClaimTimeout { i: 0 },
    payout_tx(delivered(), Paid, approve_payouts(), 60_001, [freelancer_key]),
  )
}

test claim_timeout_early() fail {
  run(
    delivered(),
    ClaimTimeout { i: 0 },
    payout_tx(delivered(), Paid, approve_payouts(), 60_000, [freelancer_key]),
  )
}

test claim_timeout_by_client() fail {
  run(
    delivered(),
    ClaimTimeout { i: 0 },
    payout_tx(delivered(), Paid, approve_payouts(), 60_001, [client_key]),
  )
}

// ---------------------------------- Dispute -----------------------------------

fn dispute_tx(hi: Int, signer: ByteArray) -> Transaction {
  let d = delivered()
  spend_tx(
    d,
    3000,
    with_status(d, 0, Disputed { at: hi }),
    3000,
    [],
    hi - 1000,
    hi,
    [signer],
  )
}

test dispute_ok() {
  run(delivered(), Dispute { i: 0 }, dispute_tx(60_000, client_key))
}

test dispute_late() fail {
  run(delivered(), Dispute { i: 0 }, dispute_tx(60_001, client_key))
}

test dispute_by_freelancer() fail {
  run(delivered(), Dispute { i: 0 }, dispute_tx(60_000, freelancer_key))
}

// ---------------------------------- Resolve -----------------------------------

/// 70/30 of the 970 left after the 3% dispute fee: freelancer 679 (−10 fee),
/// client 291, fee address 30 + 10.
fn resolve_payouts() -> List<Output> {
  [
    pay(mock_freelancer(), 669),
    pay(mock_client(), 291),
    pay(mock_fee_address(), 40),
  ]
}

test resolve_ok_70_30() {
  run(
    disputed(),
    Resolve { i: 0, to_freelancer: 679 },
    payout_tx(
      disputed(),
      Resolved,
      resolve_payouts(),
      70_000,
      [arbiter1, arbiter3],
    ),
  )
}

test resolve_all_to_client() {
  let payouts = [pay(mock_client(), 970), pay(mock_fee_address(), 30)]
  run(
    disputed(),
    Resolve { i: 0, to_freelancer: 0 },
    payout_tx(disputed(), Resolved, payouts, 70_000, [arbiter1, arbiter2]),
  )
}

test resolve_short_client() fail {
  let payouts = [
    pay(mock_freelancer(), 669),
    pay(mock_client(), 290),
    pay(mock_fee_address(), 40),
  ]
  run(
    disputed(),
    Resolve { i: 0, to_freelancer: 679 },
    payout_tx(disputed(), Resolved, payouts, 70_000, [arbiter1, arbiter2]),
  )
}

test resolve_without_settings() fail {
  run_without_settings(
    disputed(),
    Resolve { i: 0, to_freelancer: 679 },
    payout_tx(
      disputed(),
      Resolved,
      resolve_payouts(),
      70_000,
      [arbiter1, arbiter2],
    ),
  )
}

test resolve_one_arbiter() fail {
  run(
    disputed(),
    Resolve { i: 0, to_freelancer: 679 },
    payout_tx(disputed(), Resolved, resolve_payouts(), 70_000, [arbiter1]),
  )
}

test resolve_duplicate_signer_counts_once() fail {
  run(
    disputed(),
    Resolve { i: 0, to_freelancer: 679 },
    payout_tx(
      disputed(),
      Resolved,
      resolve_payouts(),
      70_000,
      [arbiter1, arbiter1],
    ),
  )
}

test resolve_overpay() fail {
  let payouts = [pay(mock_freelancer(), 957), pay(mock_fee_address(), 44)]
  run(
    disputed(),
    Resolve { i: 0, to_freelancer: 971 },
    payout_tx(disputed(), Resolved, payouts, 70_000, [arbiter1, arbiter2]),
  )
}

test resolve_negative() fail {
  let payouts = [pay(mock_client(), 971), pay(mock_fee_address(), 30)]
  run(
    disputed(),
    Resolve { i: 0, to_freelancer: -1 },
    payout_tx(disputed(), Resolved, payouts, 70_000, [arbiter1, arbiter2]),
  )
}

test resolve_not_disputed() fail {
  run(
    delivered(),
    Resolve { i: 0, to_freelancer: 679 },
    payout_tx(
      delivered(),
      Resolved,
      resolve_payouts(),
      70_000,
      [arbiter1, arbiter2],
    ),
  )
}

// ------------------------------- DisputeTimeout -------------------------------

/// Milestone 0 of 1001: half (500, −7 fee) to the freelancer, 501 to the client.
fn odd_disputed() -> EscrowDatum {
  let d = disputed()
  expect [m, ..rest] = d.milestones
  EscrowDatum { ..d, milestones: [Milestone { ..m, amount: 1001 }, ..rest] }
}

fn dispute_timeout_tx(lo: Int, signer: ByteArray) -> Transaction {
  let d = odd_disputed()
  spend_tx(
    d,
    3001,
    with_status(d, 0, Resolved),
    2000,
    [
      pay(mock_freelancer(), 493),
      pay(mock_client(), 501),
      pay(mock_fee_address(), 7),
    ],
    lo,
    lo + 1000,
    [signer],
  )
}

const after_dispute_timeout = 60_000 + 1_209_600_000 + 1

test dispute_timeout_ok_odd_amount() {
  run(
    odd_disputed(),
    DisputeTimeout { i: 0 },
    dispute_timeout_tx(after_dispute_timeout, client_key),
  )
}

test dispute_timeout_by_freelancer_ok() {
  run(
    odd_disputed(),
    DisputeTimeout { i: 0 },
    dispute_timeout_tx(after_dispute_timeout, freelancer_key),
  )
}

test dispute_timeout_without_settings() {
  run_without_settings(
    odd_disputed(),
    DisputeTimeout { i: 0 },
    dispute_timeout_tx(after_dispute_timeout, client_key),
  )
}

test dispute_timeout_early() fail {
  run(
    odd_disputed(),
    DisputeTimeout { i: 0 },
    dispute_timeout_tx(after_dispute_timeout - 1, client_key),
  )
}

test dispute_timeout_by_stranger() fail {
  run(
    odd_disputed(),
    DisputeTimeout { i: 0 },
    dispute_timeout_tx(after_dispute_timeout, stranger_key),
  )
}

// ----------------------------------- Close ------------------------------------

fn finished() -> EscrowDatum {
  with_status(with_status(accepted_datum(), 0, Paid), 1, Refunded)
}

fn close_tx(d: EscrowDatum, burn: Int) -> Transaction {
  Transaction {
    ..spend_tx(d, 0, d, 0, [], 300_000, 301_000, [client_key]),
    outputs: [pay(mock_client(), 0)],
    mint: from_asset(own_policy, thread_name(), burn),
  }
}

test close_ok() {
  run(finished(), Close, close_tx(finished(), -1))
}

test close_resolved_ok() {
  let d = with_status(finished(), 1, Resolved)
  run(d, Close, close_tx(d, -1))
}

test close_with_pending() fail {
  let d = with_status(finished(), 1, Pending)
  run(d, Close, close_tx(d, -1))
}

test close_with_disputed() fail {
  let d = with_status(finished(), 1, Disputed { at: 1 })
  run(d, Close, close_tx(d, -1))
}

test close_without_burn() fail {
  run(finished(), Close, close_tx(finished(), 0))
}

test close_with_continuing_output() fail {
  let tx = close_tx(finished(), -1)
  run(
    finished(),
    Close,
    Transaction { ..tx, outputs: [escrow_output(finished(), 0), ..tx.outputs] },
  )
}

test close_by_freelancer() fail {
  let tx = close_tx(finished(), -1)
  run(
    finished(),
    Close,
    Transaction { ..tx, extra_signatories: [freelancer_key] },
  )
}

// ------------------------------- Review Focus ---------------------------------

test approve_while_paused() {
  run_with(
    True,
    delivered(),
    Approve { i: 0 },
    payout_tx(delivered(), Paid, approve_payouts(), 70_000, [client_key]),
  )
}

test refund_while_paused() {
  run_with(
    True,
    accepted_datum(),
    Refund { i: 0 },
    refund_tx(accepted_datum(), 100_001, 1000, 2000),
  )
}

test withdraw_while_paused() {
  run_with(True, mock_datum(), Withdraw, withdraw_tx(mock_datum(), 3000, -1))
}

test dispute_timeout_while_paused() {
  run_with(
    True,
    odd_disputed(),
    DisputeTimeout { i: 0 },
    dispute_timeout_tx(after_dispute_timeout, client_key),
  )
}

/// Every non-terminal status has a positive exit (anti-goal: stuck funds).
test every_status_has_exit() {
  and {
    // Before Accept: Withdraw.
    run(mock_datum(), Withdraw, withdraw_tx(mock_datum(), 3000, -1)),
    // Pending: Deliver (freelancer) or Refund (client, after the deadline).
    run(
      accepted_datum(),
      Deliver { i: 0 },
      deliver_tx(accepted_datum(), 50_000, 50_000),
    ),
    run(
      accepted_datum(),
      Refund { i: 0 },
      refund_tx(accepted_datum(), 100_001, 1000, 2000),
    ),
    // Delivered: Approve, ClaimTimeout or Dispute.
    run(
      delivered(),
      ClaimTimeout { i: 0 },
      payout_tx(delivered(), Paid, approve_payouts(), 60_001, [freelancer_key]),
    ),
    // Disputed: Resolve or DisputeTimeout.
    run(
      odd_disputed(),
      DisputeTimeout { i: 0 },
      dispute_timeout_tx(after_dispute_timeout, freelancer_key),
    ),
    // All terminal: Close.
    run(finished(), Close, close_tx(finished(), -1)),
  }
}
