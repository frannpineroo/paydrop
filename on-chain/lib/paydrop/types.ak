//// Paydrop domain types: protocol configuration (stored in Settings), the
//// escrow datum and the redeemers of the `escrow` validator. Constructor order
//// is part of the on-chain ABI: off-chain codecs (off-chain/src/datum.ts) rely
//// on it.

use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

/// Paydrop protocol configuration, owned by the Paydrop admin.
pub type PaydropConfig {
  /// Only blocks the creation of new contracts; exits stay open.
  pause_protocol: Bool,
  /// Fee on every payout to the freelancer, in basis points.
  fee_bps: Int,
  /// Extra fee on the amount of a disputed milestone, in basis points.
  dispute_fee_bps: Int,
  /// Where fees are paid.
  fee_address: Address,
  /// Arbiter panel (m-of-n).
  arbiters: List<VerificationKeyHash>,
  arbiter_threshold: Int,
  /// Time (ms) the arbiters have to resolve a dispute.
  dispute_timeout: Int,
}

/// The Settings `current` value. The typed Settings validator requires a
/// single-field record (`Constr(0, [_])`), so the config is wrapped.
pub type ProtocolSettings {
  config: PaydropConfig,
}

pub type Status {
  Pending
  Delivered { at: Int }
  Disputed { at: Int }
  Paid
  Refunded
  Resolved
}

pub type Milestone {
  amount: Int,
  deadline: Int,
  status: Status,
}

pub type EscrowDatum {
  client: Address,
  freelancer: Address,
  /// Contract currency; empty policy and name = ADA.
  asset_policy: PolicyId,
  asset_name: AssetName,
  /// blake2b-256 of the full terms published in metadata.
  terms_hash: ByteArray,
  fee_bps: Int,
  dispute_fee_bps: Int,
  /// Where fees are paid (copied from Settings at creation, so exits never
  /// depend on Settings staying alive).
  fee_address: Address,
  dispute_timeout: Int,
  review_period: Int,
  accepted: Bool,
  milestones: List<Milestone>,
}

pub type MintAction {
  Create { seed: OutputReference }
  Burn
}

pub type EscrowAction {
  Accept
  Withdraw
  Deliver { i: Int }
  Approve { i: Int }
  ClaimTimeout { i: Int }
  Dispute { i: Int }
  Resolve { i: Int, to_freelancer: Int }
  DisputeTimeout { i: Int }
  Refund { i: Int }
  Close
}
