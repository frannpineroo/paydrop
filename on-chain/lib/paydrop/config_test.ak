use cardano/transaction.{placeholder}
use contracts_library/settings/typed.{validate_datum}
use paydrop/config
use paydrop/fixtures.{
  mock_config, test_settings_policy, test_settings_token_name, with_settings,
  with_settings_data,
}
use paydrop/types.{ProtocolSettings}

/// The pre-Paydrop Settings shape, used to check an old datum is rejected.
type OldProtocolSettings {
  pause_protocol: Bool,
}

test read_returns_config() {
  let tx = placeholder |> with_settings(mock_config(False))
  let c = config.read(tx, test_settings_policy, test_settings_token_name)
  c.fee_bps == 150 && c.arbiter_threshold == 2 && !c.pause_protocol
}

test read_fails_without_settings() fail {
  let c = config.read(
    placeholder,
    test_settings_policy,
    test_settings_token_name,
  )
  c.fee_bps == 150
}

test read_fails_with_old_shape() fail {
  let old: Data = OldProtocolSettings { pause_protocol: False }
  let tx = placeholder |> with_settings_data(old)
  let c = config.read(tx, test_settings_policy, test_settings_token_name)
  c.fee_bps == 150
}

test typed_settings_accepts_wrapper() {
  validate_datum(as_data(ProtocolSettings { config: mock_config(False) }))
}
