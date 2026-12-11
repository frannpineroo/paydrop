# Paydrop: milestone escrow

## Overview

A **client** deposits a project's payment, split into milestones, in one
UTxO at the `escrow` script, identified by a unique **thread token**. The
**freelancer** accepts the contract on-chain and marks milestones delivered;
the client approves (or, if they do not answer within the review period, the
freelancer claims the payment). On disagreement the client opens a dispute and
an m-of-n **arbiter panel** decides the split; if the panel does not resolve in
time, either party can take a 50/50 emergency exit. Undelivered milestones go
back to the client after their deadline.

Paydrop's configuration lives in a Settings instance of the
[contracts-library](https://github.com/input-output-hk/contracts-library)
(beta), read as a reference input. Fees, fee address and dispute timeout are
copied from it into each contract when it is created; only `Create` (pause
flag and the copied values) and `Resolve` (arbiter panel) read Settings, so
closing or reshaping Settings cannot strand any contract's funds.

Design rationale (Spanish): `docs/superpowers/specs/2026-12-10-paydrop-escrow-design.md`.

## Actors

| Actor       | Role |
|-------------|------|
| Client      | Creates and funds the contract; approves, disputes, refunds, withdraws, closes. |
| Freelancer  | Accepts the contract; delivers; claims payment after the review period. |
| Arbiters    | m-of-n keys from Settings; resolve disputes. |
| Admin       | Owns the Settings instance: fees, fee address, arbiter panel, pause. |

## Assets

- **Thread token**: one token under the `escrow` policy (policy id = script
  hash of `escrow`). Its name is `blake2b_256(cbor(seed))`, where `seed` is an
  `OutputReference` spent by the creation transaction, so it is unique. It
  marks the one genuine UTxO of a contract.
- **Contract asset**: `asset_policy`/`asset_name` in the datum (empty = ADA);
  the milestone amounts are in this asset's smallest unit.
- **Settings NFT**: identifies the Settings UTxO (`settings_policy`,
  `settings_token_name`).

## Settings value

`current` is `ProtocolSettings { config: PaydropConfig }` (a single-field
record, as the typed Settings validator requires):

| Field | Meaning |
|-------|---------|
| `pause_protocol: Bool` | Blocks creation only; every exit keeps working. |
| `fee_bps: Int` | Fee on each payout to the freelancer (basis points). |
| `dispute_fee_bps: Int` | Extra fee on the amount of an arbitrated milestone. |
| `fee_address: Address` | Where fees go (copied into the datum at creation). |
| `arbiters: List<VerificationKeyHash>`, `arbiter_threshold: Int` | Arbiter panel (read at resolution time). |
| `dispute_timeout: Int` | ms the panel has to resolve. |

### Admin operations (Settings)

The admin changes Settings in place, so the escrow address (parameterised by
the Settings NFT) does not change and no redeploy is needed. A change is two
transactions: `propose` stores the new value as pending, and `apply` makes it
current once `applyDelay` ms have passed since the proposal's validity window
closed (preprod: 24 h, so users can see a new arbiter panel before it takes
effect; local devnets use 0). Off-chain (`off-chain/`):

- `just set-arbiters <hashes> <threshold>` proposes a new panel. Hashes are
  unique 56-hex payment key hashes and `1 <= threshold <= n`; fees, fee
  address, dispute timeout and the pause flag are carried over unchanged.
- `just pause` / `just unpause` propose a change of `pause_protocol`.
- With `applyDelay = 0` these also apply immediately; otherwise run
  `just apply-config` after the delay (it fails with the time left if called
  early). A new proposal replaces a pending one.
- `just key-hash <address>` prints the payment key hash of a base or
  enterprise address, to build the panel.

A panel change affects only disputes resolved after it applies (`Resolve`
reads the panel live); contracts already created keep their copied fees.

`fee_of(x, bps) = floor(x * bps / 10000)`. Times are POSIX milliseconds.

## Validator `escrow` (mint + spend, one script hash)

Parameters: `settings_policy: PolicyId`, `settings_token_name: AssetName`.

Datum `EscrowDatum`: `client`, `freelancer` (key-payment addresses; the
required signature is the payment key), `asset_policy`, `asset_name`,
`terms_hash` (blake2b-256 of the terms published in metadata), `fee_bps`,
`dispute_fee_bps`, `fee_address`, `dispute_timeout` (copied from Settings at
creation, fixed afterwards), `review_period` (ms), `accepted: Bool`, `milestones: List<Milestone>`
with `Milestone { amount, deadline, status }` and
`Status = Pending | Delivered { at } | Disputed { at } | Paid | Refunded | Resolved`
(constructor indices in this order).

### Mint redeemer `MintAction`

| Redeemer | Must hold |
|----------|-----------|
| `Create { seed }` (0) | Settings not paused; `seed` is spent; exactly `+1` of `token_name_for(seed)` minted under the own policy (nothing else under it); exactly one output whose payment credential is the script, holding the token and an inline `EscrowDatum` with: ≥1 milestone, all `Pending`, `amount > 0`, `deadline >` validity upper bound, `fee_bps`, `dispute_fee_bps`, `fee_address` and `dispute_timeout` equal to Settings, with `0 <= fee_bps <= 10000`, `0 <= dispute_fee_bps <= 10000` and `dispute_timeout > 0` (so `Resolve` is always satisfiable: `x = 0` pays the client `amount − df` and the fee address `df`), `accepted = False`, `review_period > 0`, `client != freelancer`, both key credentials, `asset_policy != own policy`; the output holds ≥ the sum of amounts in the asset; signed by the client. |
| `Burn` (1) | Exactly one name under the own policy, quantity `-1`. (The token sits at the script, so the spend rules decide when this can happen.) |

### Spend redeemer `EscrowAction`

The input must hold exactly one token of the own policy (quantity 1); a UTxO at
the address without it cannot be spent. "ub"/"lb" = finite upper/lower bound of
the validity range (unbounded fails where used). Payouts are checked as outputs
to the recipient's exact address holding at least the due amount of the
contract asset; dues to the same address add up.

| Redeemer | Signer | Status before | Time | Payouts | Status after |
|----------|--------|---------------|------|---------|--------------|
| `Accept` (0) | freelancer | `accepted = False` | — | — | `accepted = True` |
| `Withdraw` (1) | client | `accepted = False` | — | client ≥ sum of the `Pending` amounts (refunded milestones are no longer in the contract); token burned; no output at the script address | — |
| `Deliver(i)` (2) | freelancer | `Pending`, `accepted` | ub ≤ deadline | — | `Delivered { at: ub }` |
| `Approve(i)` (3) | client | `Delivered` | — | freelancer ≥ amount − fee; fee_address ≥ fee | `Paid` |
| `ClaimTimeout(i)` (4) | freelancer | `Delivered { at }` | lb > at + review_period | as `Approve` | `Paid` |
| `Dispute(i)` (5) | client | `Delivered { at }` | ub ≤ at + review_period | — | `Disputed { at: ub }` |
| `Resolve(i, x)` (6) | arbiters m-of-n (`members_signed`) | `Disputed` | — | with `df = fee_of(amount, dispute_fee_bps)`, `0 ≤ x ≤ amount − df`: freelancer ≥ x − fee_of(x); client ≥ amount − df − x; fee_address ≥ df + fee_of(x) | `Resolved` |
| `DisputeTimeout(i)` (7) | client or freelancer | `Disputed { at }` | lb > at + dispute_timeout | `h = floor(amount/2)`: freelancer ≥ h − fee_of(h); client ≥ amount − h; fee_address ≥ fee_of(h) | `Resolved` |
| `Refund(i)` (8) | client | `Pending` | lb > deadline | client ≥ amount | `Refunded` |
| `Close` (9) | client | all `Paid`/`Refunded`/`Resolved` | — | token burned; no output at the script address | — |

Common to every action except `Withdraw` and `Close`:
- exactly one input in the transaction is locked by the script (no double
  satisfaction across contracts);
- exactly one output at the same address, holding the thread token, with inline
  datum equal to the input datum with only the stated change, at least
  `input asset − amount paid out` of the contract asset, and no less lovelace
  than the input (minus the amount paid out when the asset is ADA).

Settings is only read by `Create` and `Resolve` (the arbiter panel). Fees go to
the datum's `fee_address`, so `Approve`, `ClaimTimeout` and `DisputeTimeout`
need no Settings reference input and keep working if Settings is closed or its
shape changes.

## Transactions

- **Create**: inputs: client wallet incl. `seed`; reference: Settings; mint:
  `+1` thread token (`Create { seed }`); outputs: contract UTxO (min ADA + sum
  of amounts + token, inline datum); metadata: terms (label 8463).
- **Accept / Deliver / Dispute**: spend contract; outputs: continuing UTxO.
  Deliver and Dispute carry proof / reason in metadata.
- **Approve / ClaimTimeout / DisputeTimeout / Refund**: spend contract; no
  reference input; outputs: continuing UTxO + payouts.
- **Resolve**: spend contract; reference: Settings (arbiter panel); outputs:
  continuing UTxO + payouts. Carries the arbiters' note in metadata.
- **Withdraw / Close**: spend contract, burn the token (`Burn`); outputs to the
  client.

## Invariants

The off-chain `resolveUnsigned` API builds the same `Resolve(i, x)` transaction
with a quorum of current Settings arbiter keys as required signers. Browser
arbiters exchange its `partialTx` and add witnesses to the unchanged body;
the builder does not require all wallets to be present in one process.

1. Funds never stuck: before `Accept` the client can `Withdraw`; `Pending` →
   `Deliver` or (after the deadline) `Refund`; `Delivered` → `Approve`,
   `Dispute` or (after the review period) `ClaimTimeout`; `Disputed` →
   `Resolve` or (after the dispute timeout) `DisputeTimeout`; all terminal →
   `Close`.
2. Pause only blocks `Create`.
3. The admin can change fees, fee address and timeout only for new contracts
   (they are copied into the datum); it never receives more than the fees, and
   cannot move contract funds except through the arbiter role.
   Remaining admin trust: the arbiter panel is read live at `Resolve`, so the
   admin can change the panel for already open disputes (after the Settings
   apply delay; preprod deploys with 24 h), and in the 1-of-1 demo setup the
   admin is the only arbiter and decides disputes alone. Each party's exit
   from a dispute that the panel does not resolve is `DisputeTimeout` (50/50),
   which does not depend on Settings.
4. Contract value leaves only through the payouts of the action that pays it.
5. Only UTxOs carrying the thread token are contracts.
