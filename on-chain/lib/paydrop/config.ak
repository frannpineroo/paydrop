//// Reads Paydrop's configuration from the contracts-library Settings UTxO
//// (reference input). The Settings validator is not compiled here: it ships
//// precompiled in `@contracts-library/meshjs` and is deployed off-chain.

use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Transaction}
use contracts_library/settings/utils.{get_settings_datum}
use paydrop/types.{PaydropConfig, ProtocolSettings}

/// Read the config from the reference input holding the settings NFT. Fails if
/// it is missing or its `current` value is not a `ProtocolSettings`.
/// `settings_policy` and `settings_token_name` must come from validator
/// parameters, never from a datum or redeemer.
pub fn read(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> PaydropConfig {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect ProtocolSettings { config }: ProtocolSettings = datum.current
  config
}
