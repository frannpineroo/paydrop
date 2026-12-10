//// Test-only fixtures (mocks) for the Paydrop modules.

use aiken/collection/list
use aiken/interval
use cardano/address.{Address, from_script, from_verification_key}
use cardano/assets.{AssetName, add, from_asset, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use paydrop/checks.{token_name_for}
use paydrop/types.{
  EscrowDatum, Milestone, PaydropConfig, Pending, ProtocolSettings, Status,
}

pub const test_settings_policy =
  #"11111111111111111111111111111111111111111111111111111111"

pub const test_settings_token_name = "settings"

pub const arbiter1 = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

pub const arbiter2 = #"a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2"

pub const arbiter3 = #"a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3"

pub const client_key =
  #"c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1"

pub const freelancer_key =
  #"f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1"

pub const fee_key = #"fefefefefefefefefefefefefefefefefefefefefefefefefefefefe"

pub const stranger_key =
  #"99999999999999999999999999999999999999999999999999999999"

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
      address: from_script(test_settings_policy),
      value: from_lovelace(2_000_000)
        |> add(test_settings_policy, test_settings_token_name, 1),
      datum: InlineDatum(
        SettingsDatum { current, next: None, next_apply: None },
      ),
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

// ----------------------------- escrow fixtures -------------------------------

pub const own_policy =
  #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

pub const usd_policy =
  #"75757575757575757575757575757575757575757575757575757575"

pub const usd_name = "tUSD"

pub fn seed() -> OutputReference {
  mock_output_reference(0)
}

pub fn thread_name() -> AssetName {
  token_name_for(seed())
}

pub fn script_address() -> Address {
  from_script(own_policy)
}

/// Two milestones in tUSD: 1000 due at 100_000 and 2000 due at 200_000.
pub fn mock_datum() -> EscrowDatum {
  EscrowDatum {
    client: mock_client(),
    freelancer: mock_freelancer(),
    asset_policy: usd_policy,
    asset_name: usd_name,
    terms_hash: #"aa",
    fee_bps: 150,
    dispute_fee_bps: 300,
    fee_address: mock_fee_address(),
    dispute_timeout: 1_209_600_000,
    review_period: 10_000,
    accepted: False,
    milestones: [
      Milestone { amount: 1000, deadline: 100_000, status: Pending },
      Milestone { amount: 2000, deadline: 200_000, status: Pending },
    ],
  }
}

pub fn total_amount(d: EscrowDatum) -> Int {
  list.foldl(d.milestones, 0, fn(m, acc) { acc + m.amount })
}

/// Contract value: min ADA, `qty` tUSD and the thread token.
pub fn escrow_value(qty: Int) {
  from_lovelace(2_000_000)
    |> add(usd_policy, usd_name, qty)
    |> add(own_policy, thread_name(), 1)
}

pub fn escrow_output(d: EscrowDatum, qty: Int) -> Output {
  Output {
    address: script_address(),
    value: escrow_value(qty),
    datum: InlineDatum(as_data(d)),
    reference_script: None,
  }
}

/// A client wallet input.
pub fn wallet_input(ref: OutputReference, addr: Address) -> Input {
  Input {
    output_reference: ref,
    output: Output {
      address: addr,
      value: from_lovelace(10_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

/// Create tx: spends the seed, mints the thread token, locks `qty` tUSD with
/// datum `d`, valid in [1000, 2000], signed by the client.
pub fn create_tx(d: EscrowDatum, qty: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [wallet_input(seed(), mock_client())],
    outputs: [escrow_output(d, qty)],
    mint: from_asset(own_policy, thread_name(), 1),
    validity_range: interval.between(1000, 2000),
    extra_signatories: [client_key],
  }
}

// ------------------------------ spend fixtures --------------------------------

pub fn escrow_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"1111111111111111111111111111111111111111111111111111111111111111",
    output_index: 0,
  }
}

/// The contract UTxO being spent, holding `qty` tUSD and the thread token.
pub fn escrow_input(d: EscrowDatum, qty: Int) -> Input {
  Input { output_reference: escrow_ref(), output: escrow_output(d, qty) }
}

/// A payout of `qty` tUSD (plus min ADA) to `addr`.
pub fn pay(addr: Address, qty: Int) -> Output {
  Output {
    address: addr,
    value: from_lovelace(2_000_000) |> add(usd_policy, usd_name, qty),
    datum: NoDatum,
    reference_script: None,
  }
}

/// Spend tx of the contract holding `qty_in` with datum `d_in`: recreates it
/// with `d_out`/`qty_out`, adds `payouts`, valid in [lo, hi].
pub fn spend_tx(
  d_in: EscrowDatum,
  qty_in: Int,
  d_out: EscrowDatum,
  qty_out: Int,
  payouts: List<Output>,
  lo: Int,
  hi: Int,
  signers: List<ByteArray>,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [escrow_input(d_in, qty_in), wallet_input(seed(), mock_client())],
    outputs: [escrow_output(d_out, qty_out), ..payouts],
    validity_range: interval.between(lo, hi),
    extra_signatories: signers,
  }
}

/// `mock_datum` after `Accept`.
pub fn accepted_datum() -> EscrowDatum {
  EscrowDatum { ..mock_datum(), accepted: True }
}

/// Replace the status of milestone `i` (test helper, no bounds check).
pub fn with_status(d: EscrowDatum, i: Int, s: Status) -> EscrowDatum {
  EscrowDatum {
    ..d,
    milestones: list.indexed_map(
      d.milestones,
      fn(j, m) {
        if j == i {
          Milestone { ..m, status: s }
        } else {
          m
        }
      },
    ),
  }
}
