# Paydrop Milestone Escrow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the cardano-init gift-card example with Paydrop: a milestone escrow validator (Aiken), its MeshJS transaction builders and CLI, devnet integration tests, a preprod deployment and a Next.js frontend.

**Architecture:** One multi-purpose Aiken validator `escrow` (mint = thread token, spend = state machine) holds one UTxO per contract with all milestones in its datum. It reads Paydrop's configuration from a contracts-library Settings UTxO (reference input) and checks arbiter signatures with `smart_wallet/checks.members_signed`. Off-chain code in `off-chain/` exposes a `PaydropContract` class consumed by the CLI, tests and the `frontend/` app.

**Tech Stack:** Aiken v1.1.24 (Plutus V3, stdlib v4.0.0, contracts-library-aiken v0.1.0), TypeScript + MeshJS 2.0.1 + `@contracts-library/meshjs` 0.2.0, Vitest, Yaci DevKit, Next.js (App Router) + `@meshsdk/react`, `just`.

**Spec:** `docs/superpowers/specs/2026-12-10-paydrop-escrow-design.md` (Spanish; section numbers below refer to it). Read it before any task.

## Global Constraints

- Follow `AGENTS.md` golden rules: off-chain reads scripts only from `blueprint/plutus.json` (bundled); `.env` is the only connection seam; every component Justfile keeps `build`/`test`/`clean`; no top-level `dev`.
- Replace the gift card, don't accrete: by the end of Task 4 no `giftcard`/`gift_card`/`GiftCard` identifiers remain in on-chain, off-chain, devnet or spec.
- Update `spec/` in the same commit as any validator change (`spec/paydrop.md`, conventions in `spec/README.md`).
- Do not bump `contracts-library-aiken` or `@contracts-library/meshjs`; the Settings validator stays out of `on-chain/`.
- Amounts are integers in the asset's smallest unit. Fee formula everywhere: `fee_of(amount, bps) = amount * bps / 10000` (floor). Times are POSIX milliseconds.
- Defaults used by deploy and tests: `fee_bps = 150`, `dispute_fee_bps = 300`, `dispute_timeout = 1_209_600_000` (14 days), `arbiter_threshold = 2` of 3 arbiters (devnet/tests may use shorter periods).
- `just build` and `just test` (incl. devnet e2e, `YACI_NODE_PORT` default 3101) must stay green after every task, except that off-chain build/tests may be red between the Task 4 and Task 6 commits (the gift-card off-chain code is replaced there); run Tasks 4–6 back to back.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Commit locally; pushing is decided by the user.
- Hard deadline: submission 13 Dec 18:00 UTC. Tasks 1–8 are the submittable core; Task 9 (frontend) is required by the rules but must not block 1–8.

## Review Focus

1. **Double satisfaction:** a tx spending two Paydrop contracts (same client/freelancer) and paying once must fail — covered by the single-script-input rule (Task 3 test `two_escrow_inputs_rejected`).
2. **Value theft via the continuing output:** continuing output with less asset/lovelace than `input − paid`, missing thread token, or sent to another address must fail (Task 3 tests `continuing_output_*`).
3. **Funds never stuck:** every status has an exit — Pending (Deliver/Refund), Delivered (Approve/Dispute/ClaimTimeout), Disputed (Resolve/DisputeTimeout); before Accept, Withdraw. Task 4 test `every_status_has_exit` enumerates them.
4. **Pause never blocks exits:** with `pause_protocol = True`, Create fails but Approve/Refund/Withdraw/DisputeTimeout succeed (Task 2 and Task 4 tests `*_while_paused`).
5. **Fake contract UTxO:** a UTxO at the script address without the thread token (forged datum) cannot be spent into payouts — spend requires the input to carry exactly one token of the own policy (Task 3 test `input_without_thread_token_rejected`).

---

## File Structure

```
on-chain/
  lib/paydrop/types.ak          # EscrowDatum, Milestone, Status, EscrowAction, MintAction, PaydropConfig
  lib/paydrop/config.ak         # read Paydrop config from Settings (replaces lib/protocol_settings.ak)
  lib/paydrop/checks.ak         # pure helpers: fee_of, signed_by, own script input, continuing output, payouts, time bounds
  lib/paydrop/create.ak         # Create/Burn mint rules
  lib/paydrop/transitions.ak    # spend rules per EscrowAction
  lib/paydrop/fixtures.ak       # test-only mocks (replaces lib/helpers.ak)
  lib/paydrop/*_test.ak         # aiken tests per module
  validators/escrow.ak          # thin multi-purpose validator (replaces validators/giftcard.ak)
spec/paydrop.md                 # replaces spec/giftcard.md
off-chain/src/
  datum.ts                      # TS mirrors of the Aiken types + encode/decode
  settings.ts                   # Paydrop config data + launch (modify)
  contract.ts                   # PaydropContract (rewrite)
  metadata.ts                   # Paydrop metadata label + terms hash
  test-token.ts                 # tUSD native-script mint for devnet/preprod demos
  cli.ts, node.ts               # modify
  *.test.ts, contract.integration.test.ts
devnet/integration.test.mjs     # modify (validator names)
frontend/                       # Next.js app (Task 9)
```

---

### Task 1: Paydrop types and Settings config reader

**Files:**
- Create: `on-chain/lib/paydrop/types.ak`, `on-chain/lib/paydrop/config.ak`, `on-chain/lib/paydrop/fixtures.ak`, `on-chain/lib/paydrop/config_test.ak`
- Delete (end of Task 4, keep compiling until then): `on-chain/lib/protocol_settings.ak`, `on-chain/lib/helpers.ak`

**Interfaces:**
- Produces (Aiken, `paydrop/types`):
  ```aiken
  pub type PaydropConfig {
    pause_protocol: Bool, fee_bps: Int, dispute_fee_bps: Int, fee_address: Address,
    arbiters: List<VerificationKeyHash>, arbiter_threshold: Int, dispute_timeout: Int,
  }
  pub type ProtocolSettings { config: PaydropConfig }   // single field: required by typed Settings
  pub type Status { Pending  Delivered { at: Int }  Disputed { at: Int }  Paid  Refunded  Resolved }
  pub type Milestone { amount: Int, deadline: Int, status: Status }
  pub type EscrowDatum {
    client: Address, freelancer: Address, asset_policy: PolicyId, asset_name: AssetName,
    terms_hash: ByteArray, fee_bps: Int, dispute_fee_bps: Int, dispute_timeout: Int,
    review_period: Int, accepted: Bool, milestones: List<Milestone>,
  }
  pub type MintAction { Create { seed: OutputReference }  Burn }
  pub type EscrowAction {
    Accept  Withdraw  Deliver { i: Int }  Approve { i: Int }  ClaimTimeout { i: Int }
    Dispute { i: Int }  Resolve { i: Int, to_freelancer: Int }  DisputeTimeout { i: Int }
    Refund { i: Int }  Close
  }
  ```
- Produces: `paydrop/config.read(tx: Transaction, settings_policy: PolicyId, settings_token_name: AssetName) -> PaydropConfig` (wraps `get_settings_datum`, `expect ProtocolSettings { config } = datum.current`).
- Produces (fixtures): `mock_config(paused: Bool) -> PaydropConfig` (3 arbiters `#"a1..."`, `#"a2..."`, `#"a3..."` 28-byte, threshold 2, fee 150, dispute fee 300, timeout 1_209_600_000, fee address key hash `#"fe..."`), `with_settings(tx, config) -> Transaction`, `mock_client`, `mock_freelancer` addresses (key credentials), `test_settings_policy`, `test_settings_token_name = "settings"`.

- [ ] **Step 1: Write failing tests** in `config_test.ak`: `read_returns_config` (with_settings(placeholder, mock_config(False)) → `read(...).fee_bps == 150`), `read_fails_without_settings() fail`, `read_fails_with_old_shape() fail` (datum `current` = `ProtocolSettings{pause_protocol}` old record as Data).
- [ ] **Step 2:** `cd on-chain && aiken check -m config` → FAIL (module missing).
- [ ] **Step 3:** Implement `types.ak`, `config.ak`, `fixtures.ak` per Interfaces. `ProtocolSettings` must encode as `Constr(0,[config])` so `contracts_library/settings/typed.validate_datum` accepts it — add test `typed_settings_accepts_wrapper` calling `validate_datum(as_data(ProtocolSettings{config: mock_config(False)}))`.
- [ ] **Step 4:** `aiken check` → all PASS (gift card tests still pass).
- [ ] **Step 5:** Commit `feat(on-chain): Paydrop types and settings config reader`.

### Task 2: Thread token mint (Create / Burn)

**Files:** Create `on-chain/lib/paydrop/checks.ak`, `on-chain/lib/paydrop/create.ak`, `on-chain/lib/paydrop/create_test.ak`, `on-chain/validators/escrow.ak`.

**Interfaces:**
- Produces (`paydrop/checks`):
  - `fee_of(amount: Int, bps: Int) -> Int`
  - `key_of(addr: Address) -> VerificationKeyHash` (expects key payment credential)
  - `signed_by(tx: Transaction, addr: Address) -> Bool`
  - `token_name_for(seed: OutputReference) -> AssetName` = `blake2b_256(cbor.serialise(seed))`
  - `upper_bound(tx) -> Int` / `lower_bound(tx) -> Int` (expect finite bounds; fail otherwise)
  - `paid_at_least(outputs: List<Output>, to: Address, policy: PolicyId, name: AssetName, qty: Int) -> Bool` (sums `quantity_of` over outputs whose address == `to`; `qty <= 0` → True)
- Produces (`paydrop/create`): `validate_create(config: PaydropConfig, own_policy: PolicyId, seed: OutputReference, tx: Transaction) -> Bool`, `validate_burn(own_policy: PolicyId, tx: Transaction) -> Bool`.
- Produces (`validators/escrow.ak`): `validator escrow(settings_policy: PolicyId, settings_token_name: AssetName) { mint(r: MintAction, policy_id, tx) ... spend(datum: Option<EscrowDatum>, r: EscrowAction, own_ref: OutputReference, tx) ... else(_) { fail } }`. Spend may `fail` until Task 3.

Create rules (spec §5.4): tx spends `seed`; mints exactly `{own_policy: {token_name_for(seed): 1}}`; exactly one output at `Script(own_policy)` payment credential holding that token with inline `EscrowDatum` where: milestones non-empty, every `status == Pending`, `amount > 0`, `deadline > upper_bound(tx)`, `fee_bps`/`dispute_fee_bps`/`dispute_timeout` equal config, `accepted == False`, `review_period > 0`, `client != freelancer`, both key credentials; output holds `quantity_of(asset) >= sum(amounts)` (for ADA: lovelace ≥ sum); `signed_by(tx, client)`; `config.pause_protocol == False`. Burn: minted under own policy is exactly one name with quantity −1.

- [ ] **Step 1: Failing tests** (`create_test.ak`): `create_ok`; `create_while_paused() fail`; `create_without_seed() fail`; `create_two_tokens() fail`; `create_wrong_token_name() fail`; `create_underfunded() fail` (output holds sum − 1); `create_status_not_pending() fail`; `create_deadline_in_past() fail`; `create_fee_mismatch() fail` (datum fee_bps 100 vs config 150); `create_accepted_true() fail`; `create_not_signed_by_client() fail`; `create_client_equals_freelancer() fail`; `create_empty_milestones() fail`; `create_zero_amount() fail`; `burn_ok`; `burn_two() fail`. Also `fee_of(1000, 150) == 15`, `fee_of(99, 150) == 1`, `fee_of(66, 150) == 0`.
- [ ] **Step 2:** `aiken check -m create` → FAIL.
- [ ] **Step 3:** Implement checks, create rules, validator mint handler.
- [ ] **Step 4:** `aiken check` → PASS; `aiken build` → blueprint has `escrow.escrow.mint` and `escrow.escrow.spend`.
- [ ] **Step 5:** Commit `feat(on-chain): escrow thread token mint`.

### Task 3: Spend framework + Accept, Withdraw, Deliver, Refund

**Files:** Create `on-chain/lib/paydrop/transitions.ak`, `on-chain/lib/paydrop/transitions_test.ak`; modify `checks.ak`, `validators/escrow.ak`.

**Interfaces:**
- Produces (`checks`):
  - `own_input(tx, own_ref) -> Input`; `single_script_input(tx, own_cred: Credential) -> Bool` (exactly one input with that payment credential)
  - `thread_token(input: Input, own_policy: PolicyId) -> AssetName` (expects exactly one token of own policy, quantity 1)
  - `continuing_ok(tx, input: Input, own_policy, token: AssetName, expected: EscrowDatum, asset_paid: Int) -> Bool`: exactly one output to the same address carrying the token, inline datum == `expected`, `quantity_of(asset) >= input_qty − asset_paid`, lovelace ≥ input lovelace (− `asset_paid` when asset is ADA).
  - `set_status(d: EscrowDatum, i: Int, s: Status) -> EscrowDatum`; `milestone(d, i) -> Milestone` (fails on bad index).
- Produces (`transitions`): `validate_spend(config_reader: fn() -> PaydropConfig, own_policy: PolicyId, d: EscrowDatum, r: EscrowAction, own_ref: OutputReference, tx: Transaction) -> Bool`. Settings is read lazily (only Approve/ClaimTimeout/Resolve/DisputeTimeout need `fee_address`/arbiters), so Accept/Withdraw/Deliver/Refund/Close work without a Settings reference input.
- `own_policy` = script hash of the own input's payment credential (spend) — same hash as the mint policy.

Rules (spec §5.4 table): `Accept` (freelancer signs, `accepted == False` → True); `Withdraw` (client signs, `accepted == False`, client paid ≥ sum of all amounts, token burned −1, no continuing output required); `Deliver(i)` (freelancer signs, accepted, `Pending`, `upper_bound ≤ deadline` → `Delivered{at: upper_bound}`); `Refund(i)` (client signs, `Pending`, `lower_bound > deadline`, client paid ≥ amount → `Refunded`). All except Withdraw/Close: `single_script_input` and `continuing_ok`.

- [ ] **Step 1: Failing tests**: `accept_ok`; `accept_twice() fail`; `accept_by_client() fail`; `withdraw_ok`; `withdraw_after_accept() fail`; `withdraw_underpaid() fail`; `withdraw_without_burn() fail`; `deliver_ok` (asserts `at` = upper bound); `deliver_before_accept() fail`; `deliver_after_deadline() fail`; `deliver_not_pending() fail`; `deliver_unbounded_range() fail`; `refund_ok`; `refund_before_deadline() fail`; `refund_delivered() fail`; Review Focus: `two_escrow_inputs_rejected() fail`, `continuing_output_short_asset() fail`, `continuing_output_missing_token() fail`, `continuing_output_other_address() fail`, `continuing_output_datum_changed_elsewhere() fail` (other milestone status edited), `input_without_thread_token_rejected() fail`, `bad_index() fail`.
- [ ] **Step 2:** `aiken check -m transitions` → FAIL.
- [ ] **Step 3:** Implement helpers and the four transitions; wire `spend` in `escrow.ak` (`expect Some(d) = datum`).
- [ ] **Step 4:** `aiken check` → PASS.
- [ ] **Step 5:** Commit `feat(on-chain): escrow accept, withdraw, deliver, refund`.

### Task 4: Payout transitions, Close, spec, gift card removal

**Files:** Modify `transitions.ak`, `transitions_test.ak`; create `spec/paydrop.md`; delete `validators/giftcard.ak`, `lib/protocol_settings.ak`, `lib/helpers.ak`, `spec/giftcard.md`; update `spec/README.md` index if it lists documents.

Rules (spec §5.4): with `f = fee_of(x, d.fee_bps)` for a freelancer payout `x`:
- `Approve(i)`: client signs, `Delivered`, freelancer paid ≥ `amount − f`, `config.fee_address` paid ≥ `f` → `Paid`.
- `ClaimTimeout(i)`: freelancer signs, `Delivered{at}`, `lower_bound > at + review_period`, same payouts → `Paid`.
- `Dispute(i)`: client signs, `Delivered{at}`, `upper_bound ≤ at + review_period` → `Disputed{at: upper_bound}`.
- `Resolve(i, to_freelancer)`: `members_signed(config.arbiters, config.arbiter_threshold, tx.extra_signatories)`, `Disputed`, `df = fee_of(amount, d.dispute_fee_bps)`, `0 ≤ to_freelancer ≤ amount − df`; freelancer ≥ `to_freelancer − fee_of(to_freelancer, d.fee_bps)`; client ≥ `amount − df − to_freelancer`; fee_address ≥ `df + fee_of(to_freelancer, d.fee_bps)` → `Resolved`.
- `DisputeTimeout(i)`: client or freelancer signs, `Disputed{at}`, `lower_bound > at + d.dispute_timeout`; `h = amount / 2`; freelancer ≥ `h − fee_of(h, d.fee_bps)`; client ≥ `amount − h`; fee_address ≥ `fee_of(h, d.fee_bps)` → `Resolved`.
- `Close`: client signs, every status ∈ {Paid, Refunded, Resolved}, thread token burned −1.
- Payout outputs to the same address are summed by `paid_at_least`; when fee_address equals client or freelancer, the required amounts add up — test `approve_fee_address_is_freelancer` expects the combined amount.

- [ ] **Step 1: Failing tests**: `approve_ok`, `approve_short_fee() fail`, `approve_short_freelancer() fail`, `approve_by_freelancer() fail`, `approve_pending() fail`, `approve_fee_address_is_freelancer`; `claim_timeout_ok`, `claim_timeout_early() fail`; `dispute_ok`, `dispute_late() fail`, `dispute_by_freelancer() fail`; `resolve_ok_70_30`, `resolve_one_arbiter() fail`, `resolve_duplicate_signer_counts_once() fail`, `resolve_overpay() fail`, `resolve_not_disputed() fail`; `dispute_timeout_ok_odd_amount` (amount 1001 → freelancer half 500), `dispute_timeout_early() fail`, `dispute_timeout_by_stranger() fail`; `close_ok`, `close_with_pending() fail`, `close_without_burn() fail`; Review Focus: `approve_while_paused`, `refund_while_paused`, `dispute_timeout_while_paused` (all pass with paused config), `every_status_has_exit` (one positive transition per non-terminal status).
- [ ] **Step 2:** `aiken check` → new tests FAIL.
- [ ] **Step 3:** Implement transitions; delete gift card files; write `spec/paydrop.md` (actors, assets, validator params/datum/redeemers/rules table, transactions, invariants — from spec §5.1–5.5 in English, following `spec/README.md`).
- [ ] **Step 4:** `just build-on-chain && just test-on-chain` → PASS; `grep -ri gift on-chain spec` → no matches. (Off-chain build will break until Task 5 — acceptable only between Task 4 and 5 commits; run Task 5 immediately.)
- [ ] **Step 5:** Commit `feat(on-chain): escrow payouts, disputes and close; replace gift card`.

### Task 5: Off-chain datum codecs, settings config, metadata

**Files:** Create `off-chain/src/datum.ts`, `off-chain/src/metadata.ts`, `off-chain/src/datum.test.ts`; modify `off-chain/src/settings.ts`, `off-chain/src/settings.test.ts`.

**Interfaces:**
- Produces (`datum.ts`): TS types mirroring Task 1 (`PaydropConfig`, `Status` as `{kind:"Pending"} | {kind:"Delivered", at: bigint} | {kind:"Disputed", at: bigint} | {kind:"Paid"} | {kind:"Refunded"} | {kind:"Resolved"}`, `Milestone`, `EscrowDatum` with addresses as bech32 strings, `EscrowAction`, `MintAction`); `escrowDatumToData(d): Data`, `decodeEscrowDatum(cbor: string): EscrowDatum`, `escrowActionToData(a): Data`, `mintActionToData(a): Data`, `paydropConfigToData(c): Data` (wrapped as `ProtocolSettings{config}`), `decodePaydropConfig(cbor): PaydropConfig`. Constructor indices follow declaration order in Task 1.
- Produces (`settings.ts`): `launchSettings(input & { applyDelay?: number; config: PaydropConfig })` replacing the `paused` option; `ProtocolSettings` methods keep propose/apply but take a full `PaydropConfig`; `pause()`/`unpause()` helpers flip `pause_protocol` only. `decodeSettings` returns `{ config: PaydropConfig, pending }`.
- Produces (`metadata.ts`): `PAYDROP_LABEL = 8463`; `termsMetadata(terms: Terms)`, `deliveryMetadata(i, proof)`, `disputeMetadata(i, reason)`, `resolveMetadata(i, note)` returning ledger-valid metadata JSON (every string chunked to ≤ 64 bytes); `termsHash(terms: Terms): string` = blake2b-256 hex of canonical JSON (sorted keys). `Terms = { title: string; milestones: { title: string; description: string }[] }`.

- [ ] **Step 1: Failing tests**: datum round-trips for every `Status` and `EscrowAction` variant; `paydropConfigToData` CBOR equals the Aiken blueprint schema shape (decode with blueprint-driven check or compare against a CBOR vector produced by an Aiken test `trace`); `termsHash` stable under key reordering; metadata chunks every string ≤ 64 bytes; settings tests updated to the config shape.
- [ ] **Step 2:** `cd off-chain && npx vitest run src/datum.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run src/datum.test.ts src/settings.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(off-chain): Paydrop datum codecs, settings config, metadata`.

### Task 6: PaydropContract transaction builders + test token

**Files:** Rewrite `off-chain/src/contract.ts`, `off-chain/src/contract.test.ts`; create `off-chain/src/test-token.ts`; modify `off-chain/src/index.ts`.

**Interfaces:**
- Consumes: Task 5 codecs and metadata; blueprint validator `escrow.escrow.spend` (same CBOR for mint).
- Produces:
  ```ts
  type EscrowRef = { txHash: string; outputIndex: number };   // current contract UTxO
  type ContractView = { ref: EscrowRef; tokenName: string; datum: EscrowDatum; value: Asset[] };
  class PaydropContract {
    constructor(input: { provider: PaydropProvider; wallet: TxWallet; network: NetworkInput; settings: SettingsDeployment; blueprint?: Blueprint })
    scripts(): { cbor: string; policyId: string; address: string }
    create(p: { freelancer: string; asset: { policy: string; name: string }; review_period: bigint; milestones: { amount: bigint; deadline: bigint }[]; terms: Terms }): Promise<{ built: BuiltTx; tokenName: string }>
    accept(ref: EscrowRef): Promise<BuiltTx>;  withdraw(ref): Promise<BuiltTx>
    deliver(ref, i: number, proof: string): Promise<BuiltTx>
    approve(ref, i): Promise<BuiltTx>;  claimTimeout(ref, i): Promise<BuiltTx>
    dispute(ref, i, reason: string): Promise<BuiltTx>
    resolve(ref, i, toFreelancer: bigint, note: string, coSigners: TxWallet[]): Promise<BuiltTx>
    disputeTimeout(ref, i): Promise<BuiltTx>;  refund(ref, i): Promise<BuiltTx>;  close(ref): Promise<BuiltTx>
    find(tokenName: string): Promise<ContractView | undefined>
    listFor(address: string): Promise<ContractView[]>   // client or freelancer matches
    history(tokenName: string): Promise<{ txHash: string; action: string; metadata?: unknown; time: number }[]>
  }
  mintTestToken(input: SettingsInput & { amount: bigint }): Promise<{ built: BuiltTx; policy: string; name: "tUSD" }>
  ```
- Validity ranges: Deliver/Dispute set `invalidHereafter` ≤ the relevant limit; Refund/ClaimTimeout/DisputeTimeout set `invalidBefore` after it; use `chainTime` from settings.ts. Payout txs add a Settings reference input (`findSettingsUtxo`). Payout outputs for non-ADA assets include min ADA from the wallet. `resolve` builds once and collects signatures from `coSigners` (partial signing).

- [ ] **Step 1: Failing unit tests** (`contract.test.ts`, no chain): `scripts()` policyId equals script hash and address is the script address; datum built by `create` for a fixed input matches an expected decoded value (fee fields from the settings config passed in); `resolve` adds `requiredSigners` for all `coSigners`.
- [ ] **Step 2:** `npx vitest run src/contract.test.ts` → FAIL.
- [ ] **Step 3:** Implement following the existing MeshJS patterns that were in the gift-card `contract.ts` (TxBuilder, `applyParamsToScript`, `referenceInput`).
- [ ] **Step 4:** `just build-off-chain && npx vitest run src/contract.test.ts` → PASS; `grep -ri gift off-chain/src` → none.
- [ ] **Step 5:** Commit `feat(off-chain): PaydropContract transaction builders and test token`.

### Task 7: Devnet end-to-end, CLI and recipes

**Files:** Rewrite `off-chain/src/contract.integration.test.ts`; modify `off-chain/src/cli.ts`, `off-chain/src/node.ts`, `off-chain/Justfile`, `devnet/integration.test.mjs` (expected validator names), `README.md` command list.

**Interfaces:**
- CLI commands (`npm run start -- <cmd>`, mirrored as `just -f off-chain/Justfile <cmd>`): `status`, `settings-init`, `pause`, `unpause`, `mint-test-token <amount>`, `create <proposal.json>`, `accept|withdraw|close <token>`, `deliver <token> <i> <proof>`, `approve|claim-timeout|refund|dispute-timeout <token> <i>`, `dispute <token> <i> <reason>`, `resolve <token> <i> <toFreelancer> <note>` (arbiter mnemonics from `ARBITER_MNEMONICS` env, comma-separated), `list <address>`.
- Integration test uses short periods (review 20 s, dispute timeout 30 s, deadlines relative to chain time) and 4 wallets topped up on devnet (client, freelancer, arbiter1, arbiter2; arbiter3 key only).

- [ ] **Step 1: Failing integration test** `full flow on devnet`: settings-init with 3 arbiters → mint tUSD → create 4 milestones in tUSD → withdraw on a second fresh contract before accept succeeds → accept → m0 deliver+approve (freelancer +amount−fee, fee address +fee) → m1 deliver, wait, claimTimeout → m2 deliver+dispute+resolve 70/30 with 2 arbiters → m3 deliver+dispute, wait, disputeTimeout 50/50 → refund path on a third contract (deadline passes) → close burns token. Also assert `create` fails while paused and `approve` still succeeds while paused.
- [ ] **Step 2:** `just test-integration` → FAIL.
- [ ] **Step 3:** Implement CLI and recipe changes; make the test pass.
- [ ] **Step 4:** `just test` → all green (on-chain, off-chain, devnet).
- [ ] **Step 5:** Commit `test: Paydrop end-to-end flow on devnet; CLI commands`.

### Task 8: Preprod deployment and README

**Files:** Modify `.env` (`CARDANO_NETWORK=preprod`), `off-chain/.env.example`, root `.env.example` (create), `off-chain/src/cli.ts` (`deploy-preprod`), root `Justfile` (`deploy` recipe → off-chain), `README.md`.

**Interfaces:**
- `.env.example` documents: `CARDANO_NETWORK=preprod`, `DEMETER_API_KEY=` (Demeter preprod Blockfrost port), `MNEMONIC=` (admin), `ARBITER_KEY_HASHES=` (3, comma-separated), `FEE_ADDRESS=`. Secrets live in `off-chain/.env.local` (gitignored), never in `.env`.
- `deploy-preprod`: settings-init with defaults from Global Constraints + mint tUSD; writes `deployments/preprod.json` (`settingsPolicy`, `settingsTokenName`, `escrowPolicyId`, `escrowAddress`, `tUSDPolicy`, tx hashes).

- [ ] **Step 1:** Add a unit test that `deployments/preprod.json` (when present) parses into the `Deployment` type and that README lists its `escrowPolicyId` (test skipped if file absent).
- [ ] **Step 2:** Implement; ask the user to put `DEMETER_API_KEY` and a funded preprod `MNEMONIC` in `off-chain/.env.local` (faucet: https://docs.cardano.org/cardano-testnets/tools/faucet) — the user runs the faucet and key setup themselves.
- [ ] **Step 3:** `just deploy` → prints addresses; verify Settings UTxO and script address on a preprod explorer.
- [ ] **Step 4:** README: team (Francisco Piñero), overview, how it works, commands, preprod script address / policy IDs / Settings NFT, frontend command. `just build && just test` → green.
- [ ] **Step 5:** Commit `feat: preprod deployment and README`.

### Task 9: Frontend (`frontend/`, `just frontend`)

**Files:** Create `frontend/` (Next.js App Router, TypeScript), root `Justfile` recipe `frontend` (`cd frontend && npm install && npm run dev -- -p 3200`), `frontend/.env.example`.

**Interfaces:**
- Depends on `off-chain` as a package (`"paydrop-offchain": "file:../off-chain"`, importing the package root only, as the scaffold intends for frontends — never `off-chain/src/node.ts`).
- Chain reads go through a Next.js route handler `/api/chain/[...path]` that proxies Blockfrost-compatible calls to Demeter with `DEMETER_API_KEY` server-side (key never shipped to the browser); a `PaydropProvider` implementation in `frontend/lib/provider.ts` points MeshJS at it.
- Routes: `/` (connect wallet, my contracts), `/new` (freelancer builds proposal → link `/p#<base64url(JSON proposal)>`), `/p` (client reviews proposal, deposits), `/c/[token]` (contract panel: milestones, statuses, role-based buttons, history with metadata), `/arbiter` (open disputes, resolve with split slider; collects co-signatures by exporting/importing a partially signed tx CBOR).
- Wallets: CIP-30 via `@meshsdk/react` (Lace/Eternl on preprod).

- [ ] **Step 1:** Failing tests (Vitest + Testing Library): proposal encode/decode round-trip; `/p` shows a mismatch warning when the on-chain datum differs from the link proposal; contract panel shows only the buttons allowed for the connected role and status (table from spec §5.4).
- [ ] **Step 2:** `cd frontend && npx vitest run` → FAIL.
- [ ] **Step 3:** Implement pages (use the frontend-design skill for visual direction).
- [ ] **Step 4:** Tests PASS; `just frontend` serves on 3200; manual preprod run: create → accept → deliver → approve with two browser wallets.
- [ ] **Step 5:** Commit `feat(frontend): Paydrop web app`.

---

**Out of this plan:** pitch PDF (separate task after Task 8), vesting of payouts (stretch).
