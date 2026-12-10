use aiken/collection/list
use cardano/address
use cardano/assets.{add, from_asset}
use cardano/transaction.{Output, Transaction, placeholder}
use paydrop/checks.{fee_of, token_name_for}
use paydrop/create.{validate_burn, validate_create}
use paydrop/fixtures.{
  create_tx, escrow_output, mock_config, mock_datum, mock_output_reference,
  own_policy, seed, total_amount,
}
use paydrop/types.{Delivered, EscrowDatum, Milestone, PaydropConfig}

fn run(tx: Transaction) -> Bool {
  validate_create(mock_config(False), own_policy, seed(), tx)
}

fn with_datum(d: EscrowDatum) -> Transaction {
  create_tx(d, total_amount(d))
}

test fee_of_rounds_down() {
  fee_of(1000, 150) == 15 && fee_of(99, 150) == 1 && fee_of(66, 150) == 0
}

test create_ok() {
  run(with_datum(mock_datum()))
}

test create_while_paused() fail {
  validate_create(
    mock_config(True),
    own_policy,
    seed(),
    with_datum(mock_datum()),
  )
}

test create_without_seed() fail {
  let tx = with_datum(mock_datum())
  run(
    Transaction {
      ..tx,
      inputs: list.map(
        tx.inputs,
        fn(i) {
          transaction.Input { ..i, output_reference: mock_output_reference(5) }
        },
      ),
    },
  )
}

test create_two_tokens() fail {
  let tx = with_datum(mock_datum())
  run(Transaction { ..tx, mint: add(tx.mint, own_policy, "other", 1) })
}

test create_wrong_token_name() fail {
  let tx = with_datum(mock_datum())
  let name = token_name_for(mock_output_reference(5))
  run(Transaction { ..tx, mint: from_asset(own_policy, name, 1) })
}

test create_underfunded() fail {
  let d = mock_datum()
  run(create_tx(d, total_amount(d) - 1))
}

test create_status_not_pending() fail {
  let d = mock_datum()
  expect [m, ..rest] = d.milestones
  run(
    with_datum(
      EscrowDatum {
        ..d,
        milestones: [Milestone { ..m, status: Delivered { at: 1 } }, ..rest],
      },
    ),
  )
}

test create_deadline_in_past() fail {
  let d = mock_datum()
  expect [m, ..rest] = d.milestones
  run(
    with_datum(
      EscrowDatum {
        ..d,
        milestones: [Milestone { ..m, deadline: 1500 }, ..rest],
      },
    ),
  )
}

test create_fee_mismatch() fail {
  run(with_datum(EscrowDatum { ..mock_datum(), fee_bps: 100 }))
}

test create_accepted_true() fail {
  run(with_datum(EscrowDatum { ..mock_datum(), accepted: True }))
}

test create_not_signed_by_client() fail {
  let tx = with_datum(mock_datum())
  run(Transaction { ..tx, extra_signatories: [] })
}

test create_client_equals_freelancer() fail {
  let d = mock_datum()
  run(with_datum(EscrowDatum { ..d, freelancer: d.client }))
}

test create_empty_milestones() fail {
  run(with_datum(EscrowDatum { ..mock_datum(), milestones: [] }))
}

test create_zero_amount() fail {
  let d = mock_datum()
  expect [m, ..rest] = d.milestones
  run(
    with_datum(
      EscrowDatum { ..d, milestones: [Milestone { ..m, amount: 0 }, ..rest] },
    ),
  )
}

test create_two_script_outputs() fail {
  let d = mock_datum()
  let tx = with_datum(d)
  run(Transaction { ..tx, outputs: [escrow_output(d, 5), ..tx.outputs] })
}

test create_datum_not_inline() fail {
  let d = mock_datum()
  let tx = with_datum(d)
  expect [o] = tx.outputs
  run(
    Transaction { ..tx, outputs: [Output { ..o, datum: transaction.NoDatum }] },
  )
}

test create_client_not_key() fail {
  let d = mock_datum()
  run(with_datum(EscrowDatum { ..d, client: address.from_script(own_policy) }))
}

test burn_ok() {
  validate_burn(
    own_policy,
    Transaction { ..placeholder, mint: from_asset(own_policy, "x", -1) },
  )
}

test burn_two() fail {
  validate_burn(
    own_policy,
    Transaction { ..placeholder, mint: from_asset(own_policy, "x", -2) },
  )
}

test create_freelancer_not_key() fail {
  let d = mock_datum()
  run(
    with_datum(EscrowDatum { ..d, freelancer: address.from_script(own_policy) }),
  )
}

test create_fee_address_mismatch() fail {
  run(
    with_datum(
      EscrowDatum { ..mock_datum(), fee_address: fixtures.mock_client() },
    ),
  )
}

/// Config and datum agree, but the value is out of range.
fn run_with_config(config: PaydropConfig, d: EscrowDatum) -> Bool {
  validate_create(config, own_policy, seed(), with_datum(d))
}

test create_bps_boundaries_ok() {
  let c = PaydropConfig {
    ..mock_config(False),
    fee_bps: 10000,
    dispute_fee_bps: 10000,
  }
  run_with_config(
    c,
    EscrowDatum { ..mock_datum(), fee_bps: 10000, dispute_fee_bps: 10000 },
  )
}

test create_zero_fees_ok() {
  let c = PaydropConfig { ..mock_config(False), fee_bps: 0, dispute_fee_bps: 0 }
  run_with_config(
    c,
    EscrowDatum { ..mock_datum(), fee_bps: 0, dispute_fee_bps: 0 },
  )
}

test create_fee_bps_too_high() fail {
  let c = PaydropConfig { ..mock_config(False), fee_bps: 10001 }
  run_with_config(c, EscrowDatum { ..mock_datum(), fee_bps: 10001 })
}

test create_fee_bps_negative() fail {
  let c = PaydropConfig { ..mock_config(False), fee_bps: -1 }
  run_with_config(c, EscrowDatum { ..mock_datum(), fee_bps: -1 })
}

test create_dispute_fee_bps_too_high() fail {
  let c = PaydropConfig { ..mock_config(False), dispute_fee_bps: 10001 }
  run_with_config(c, EscrowDatum { ..mock_datum(), dispute_fee_bps: 10001 })
}

test create_dispute_fee_bps_negative() fail {
  let c = PaydropConfig { ..mock_config(False), dispute_fee_bps: -1 }
  run_with_config(c, EscrowDatum { ..mock_datum(), dispute_fee_bps: -1 })
}

test create_dispute_timeout_zero() fail {
  let c = PaydropConfig { ..mock_config(False), dispute_timeout: 0 }
  run_with_config(c, EscrowDatum { ..mock_datum(), dispute_timeout: 0 })
}

test create_dispute_timeout_negative() fail {
  let c = PaydropConfig { ..mock_config(False), dispute_timeout: -5 }
  run_with_config(c, EscrowDatum { ..mock_datum(), dispute_timeout: -5 })
}
