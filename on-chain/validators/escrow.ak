use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use paydrop/config
use paydrop/create.{validate_burn, validate_create}
use paydrop/fixtures.{
  create_tx, mock_config, mock_datum, own_policy, seed, test_settings_policy,
  test_settings_token_name, total_amount, with_settings,
}
use paydrop/types.{Burn, Create, EscrowAction, EscrowDatum, MintAction}

// Paydrop milestone escrow: one multi-purpose validator (one script hash).
// `mint` controls the thread token that identifies each contract (policy id =
// script hash); `spend` controls the contract's state machine. Paydrop's
// configuration is read from a contracts-library Settings UTxO, fixed by the
// parameters. See spec/paydrop.md.
validator escrow(settings_policy: PolicyId, settings_token_name: AssetName) {
  mint(r: MintAction, policy_id: PolicyId, tx: Transaction) {
    when r is {
      Create { seed } ->
        validate_create(
          config.read(tx, settings_policy, settings_token_name),
          policy_id,
          seed,
          tx,
        )
      Burn -> validate_burn(policy_id, tx)
    }
  }

  spend(
    _datum: Option<EscrowDatum>,
    _r: EscrowAction,
    _own_ref: OutputReference,
    _tx: Transaction,
  ) {
    fail
  }

  else(_) {
    fail
  }
}

// --------------------------------- TESTS --------------------------------------

fn mint_tx(paused: Bool) -> Transaction {
  let d = mock_datum()
  create_tx(d, total_amount(d)) |> with_settings(mock_config(paused))
}

test escrow_mint_create_ok() {
  escrow.mint(
    test_settings_policy,
    test_settings_token_name,
    Create { seed: seed() },
    own_policy,
    mint_tx(False),
  )
}

test escrow_mint_create_while_paused() fail {
  escrow.mint(
    test_settings_policy,
    test_settings_token_name,
    Create { seed: seed() },
    own_policy,
    mint_tx(True),
  )
}

test escrow_mint_create_without_settings() fail {
  let d = mock_datum()
  escrow.mint(
    test_settings_policy,
    test_settings_token_name,
    Create { seed: seed() },
    own_policy,
    create_tx(d, total_amount(d)),
  )
}
