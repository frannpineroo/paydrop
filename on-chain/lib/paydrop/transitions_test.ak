use aiken/interval
use cardano/assets.{from_asset, from_lovelace}
use cardano/transaction.{Input, Output, Transaction}
use paydrop/fixtures.{
  accepted_datum, client_key, escrow_input, escrow_ref, freelancer_key,
  mock_client, mock_config, mock_datum, mock_freelancer, own_policy, pay,
  spend_tx, thread_name, with_status,
}
use paydrop/transitions.{validate_spend}
use paydrop/types.{
  Accept, Deliver, Delivered, EscrowAction, EscrowDatum, Refund, Refunded,
  Withdraw,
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
