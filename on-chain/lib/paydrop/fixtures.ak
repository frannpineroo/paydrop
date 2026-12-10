//// Test-only fixtures (mocks) for the Paydrop modules.

use cardano/address.{Address, from_verification_key}
use cardano/assets.{add, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use paydrop/types.{PaydropConfig, ProtocolSettings}

pub const test_settings_policy =
  #"11111111111111111111111111111111111111111111111111111111"

pub const test_settings_token_name = "settings"

pub const arbiter1 = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

pub const arbiter2 = #"a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2"

pub const arbiter3 = #"a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3"

pub const client_key = #"c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1"

pub const freelancer_key = #"f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1"

pub const fee_key = #"fefefefefefefefefefefefefefefefefefefefefefefefefefefefe"

pub const stranger_key = #"99999999999999999999999999999999999999999999999999999999"

pub fn mock_client() -> Address {
  from_verification_key(client_key)
}

pub fn mock_freelancer() -> Address {
  from_verification_key(freelancer_key)
}

pub fn mock_fee_address() -> Address {
  from_verification_key(fee_key)
}

pub fn mock_config(paused: Bool) -> PaydropConfig {
  PaydropConfig {
    pause_protocol: paused,
    fee_bps: 150,
    dispute_fee_bps: 300,
    fee_address: mock_fee_address(),
    arbiters: [arbiter1, arbiter2, arbiter3],
    arbiter_threshold: 2,
    dispute_timeout: 1_209_600_000,
  }
}

pub fn mock_output_reference(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: index,
  }
}

/// The Settings UTxO as a reference input holding `current`.
pub fn mock_settings_input(current: Data) -> Input {
  Input {
    output_reference: mock_output_reference(99),
    output: Output {
      address: address.from_script(test_settings_policy),
      value: from_lovelace(2_000_000)
        |> add(test_settings_policy, test_settings_token_name, 1),
      datum: InlineDatum(SettingsDatum { current, next: None, next_apply: None }),
      reference_script: None,
    },
  }
}

/// A transaction carrying a Settings UTxO with an arbitrary `current` value.
pub fn with_settings_data(tx: Transaction, current: Data) -> Transaction {
  Transaction { ..tx, reference_inputs: [mock_settings_input(current)] }
}

/// A transaction carrying the Paydrop Settings UTxO as a reference input.
pub fn with_settings(tx: Transaction, config: PaydropConfig) -> Transaction {
  with_settings_data(tx, as_data(ProtocolSettings { config }))
}
