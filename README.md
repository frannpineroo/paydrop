# paydrop

**Paydrop** is a milestone escrow for freelance work on Cardano. A client locks a project's payment, split into milestones, in one script UTxO; the freelancer delivers milestone by milestone and gets paid on approval, with arbiters and timeouts so funds never get stuck.

Team: **Francisco Piñero**. Generated with [cardano-init](https://github.com/input-output-hk/cardano-init).

## How it works

1. The **client** deposits the payment (ADA or a native asset) into the `escrow` script. A unique **thread token** marks the one genuine contract UTxO.
2. The **freelancer** accepts the contract on-chain, then marks each milestone delivered, with a proof (link or text) recorded in the transaction metadata.
3. The **client approves** and the freelancer is paid minus the protocol fee. If the client stays silent past the review period, the freelancer claims the payment.
4. On disagreement the client **disputes**; an m-of-n **arbiter panel** (from Settings) decides the split. If it does not resolve in time, either party can take a 50/50 exit. Undelivered milestones go back to the client after their deadline.

The full specification is in [`spec/paydrop.md`](spec/paydrop.md). Fees (150 bps, plus 300 bps on arbitrated amounts), the fee address and the dispute timeout are copied from the Settings UTxO into each contract when it is created, so later Settings changes (or closing Settings) never affect an existing contract or strand its funds. Only the arbiter panel is read live from Settings (as a reference input), at `Resolve`. Admin trust that remains: the admin can change the panel for open disputes after the Settings apply delay (24 h on preprod), and in the 1-of-1 demo setup the admin alone decides disputes; `DisputeTimeout` (50/50) never depends on Settings.

## Preprod deployment

Public record in [`deployments/preprod.json`](deployments/preprod.json) (a test in `off-chain` checks this table against it). Network: **preprod**. Explorer: <https://preprod.cardanoscan.io>.

| Item | Value |
|------|-------|
| Escrow script address | [`addr_test1wp98ufms89usfjgsafpz3mwksftjt4s8q3y7he4hv230k9sslrgm9`](https://preprod.cardanoscan.io/address/addr_test1wp98ufms89usfjgsafpz3mwksftjt4s8q3y7he4hv230k9sslrgm9) |
| Escrow policy ID (thread tokens) | `4a7e2770397904c910ea4228edd6825725d6070449ebe6b762a2fb16` |
| Settings NFT policy | `8bc7ec77116da16f8a849d6c809cf1805f8cee0bef401bedba327296` |
| Settings NFT token name | `73657474696e6773` (`settings`) |
| Settings address | [`addr_test1wz9u0mrhz9k6zmu2sjwkeqyu7xq9lr8wp0h5qxldhge899s3nd82h`](https://preprod.cardanoscan.io/address/addr_test1wz9u0mrhz9k6zmu2sjwkeqyu7xq9lr8wp0h5qxldhge899s3nd82h) |
| tUSD (test stablecoin) policy | `9e22a1bf6d6bd546aec3116e029df0f209b656e4a7250ff19aa6d23a` |
| Settings launch tx | [`ec98a801ef52e0bf79c911d68b66fa4d746c4555bb0603aa1d7fae2f8bead3c4`](https://preprod.cardanoscan.io/transaction/ec98a801ef52e0bf79c911d68b66fa4d746c4555bb0603aa1d7fae2f8bead3c4) |
| tUSD mint tx | [`08d53bb329b6416fc33e95f51bfccb2a1b3668347127a5d8d49022c1b865af7a`](https://preprod.cardanoscan.io/transaction/08d53bb329b6416fc33e95f51bfccb2a1b3668347127a5d8d49022c1b865af7a) |

Settings: arbiters 1 of 1 (the admin key, a demo setup), fee 150 bps, dispute fee 300 bps, dispute timeout 336 h (14 days), Settings apply delay 24 h.

To redeploy (needs a funded preprod wallet; faucet: <https://docs.cardano.org/cardano-testnets/tools/faucet>):

```bash
cp off-chain/.env.example off-chain/.env.local   # fill DEMETER_API_KEY and MNEMONIC
just deploy                                      # first deployment: Settings + tUSD; writes deployments/preprod.json
just deploy --force                              # redeploy (e.g. after a validator change)
```

`deploy` launches Settings with a 24 h apply delay by default; override with `just deploy --apply-delay-ms <ms>`. Deploying writes `off-chain/settings.preprod.json`, `off-chain/test-token.preprod.json` and `deployments/preprod.json`. Update the table above from the new `deployments/preprod.json` afterwards (a test checks they agree). Changing the validator changes the escrow policy id and address, so the table is stale until you redeploy. Devnet runs use `settings.devnet.json` / `test-token.devnet.json` (gitignored) and never touch the preprod files.

`just deploy` is not part of `build`/`test`.

## Configuration

`CARDANO_NETWORK` lives in the committed [`.env`](.env) (see [`.env.example`](.env.example)). Secrets go **only** in `off-chain/.env.local` (gitignored), documented in [`off-chain/.env.example`](off-chain/.env.example): `DEMETER_API_KEY`, `MNEMONIC`, `ARBITER_KEY_HASHES`, `FEE_ADDRESS`, and more. The Demeter key is the subdomain of your Blockfrost port: `https://<key>.cardano-preprod.blockfrost-m1.dmtr.host`.

## Architecture

```
paydrop/
├── Justfile                    # Task orchestration (build/test/clean, deploy, frontend)
├── AGENTS.md                   # Guidance for AI coding agents (CLAUDE.md imports it)
├── on-chain/                   # Aiken
├── off-chain/                  # MeshJS (TypeScript)
├── devnet/                     # Yaci DevKit (TypeScript)
├── frontend/                   # Next.js web app
├── deployments/                # Public deployment records (preprod.json)
├── blueprint/                  # CIP-57 Plutus blueprint (drop or build plutus.json here)
├── spec/                       # Protocol specification (plain Markdown)
└── README.md
```

## Quick Start

```bash
just build    # Build all components (on-chain first, so the blueprint exists)
just test     # Build the blueprint, then run every component's tests in order
just clean    # Remove build artifacts
```

## Development

### Paydrop web app

```bash
just frontend
```

Starts the Next.js app at `http://localhost:3200`. Includes proposals shared by
link, milestone contracts and an arbitration view. It starts in real mode with wallet onboarding; the local demo is an explicit
opt-in. The app reads the
registered deployment and uses `PaydropContract` for escrow queries and
wallet-signed transactions, including arbiter co-signing. Transactions are shown
as pending until the provider confirms the updated contract state.
See [`frontend/README.md`](frontend/README.md) for setup and integration status.

`build`, `test`, and `clean` run from the top level. Some components also expose a long-running `dev` — a watch mode, a local devnet, or a REPL. Not every component has one (it's optional), so check with `just -f <dir>/Justfile --list` and run it directly, e.g. `just -f <dir>/Justfile dev`.

When a component provisions a local devnet, its `dev` writes the connection details into `.env` and the off-chain component connects to it automatically; with no local devnet it falls back to Demeter's Blockfrost-compatible API (needs `DEMETER_API_KEY`). You never wire this by hand — it follows the presence of `INDEXER_URL` in `.env`.

## On-chain: Aiken

The `on-chain/` directory contains the smart contract logic written in Aiken.

```bash
just build-on-chain
just test-on-chain
```

## Off-chain: MeshJS

The `off-chain/` directory contains `PaydropContract` (transaction builders), a CLI and the tUSD test token, written in TypeScript.

```bash
just build-off-chain
just test-off-chain
```

CLI recipes (`just -f off-chain/Justfile --list` shows all; secrets from `off-chain/.env.local`):

```bash
just -f off-chain/Justfile mint-test-token <amount>
just -f off-chain/Justfile create <proposal.json>        # client: deposit
just -f off-chain/Justfile accept <token>                # freelancer
just -f off-chain/Justfile deliver <token> <i> <proof>   # freelancer
just -f off-chain/Justfile approve <token> <i>           # client
just -f off-chain/Justfile claim-timeout <token> <i>     # freelancer, after review period
just -f off-chain/Justfile dispute <token> <i> <reason>  # client
just -f off-chain/Justfile resolve <token> <i> <to_freelancer> <note>   # arbiters
just -f off-chain/Justfile dispute-timeout <token> <i>   # either party, 50/50
just -f off-chain/Justfile refund <token> <i>            # client, after deadline
just -f off-chain/Justfile withdraw <token>              # client, before accept
just -f off-chain/Justfile close <token>
just -f off-chain/Justfile list [address]
just -f off-chain/Justfile history <token>
```

## contracts-library (beta)

Paydrop is configured by a **Settings** instance from IOG's [contracts-library](https://github.com/input-output-hk/contracts-library): fees, the fee address and the dispute timeout (copied into each new contract), the arbiter panel (read live at `Resolve`) and the `pause_protocol` flag (which blocks only *new* contracts; every exit keeps working). Settings changes go through propose then apply, so with the preprod 24 h apply delay `pause`/`unpause`/`set-arbiters` only *propose*; run `apply-config` once the delay has passed. The Settings validator ships precompiled in `@contracts-library/meshjs`, so it isn't in `blueprint/plutus.json`. Drive it from the off-chain component:

```bash
just -f off-chain/Justfile settings-init          # launch Settings; saves settings.<network>.json
just -f off-chain/Justfile pause                  # new contracts are refused
just -f off-chain/Justfile unpause
just -f off-chain/Justfile key-hash <addr>           # payment key hash of an address (for the panel)
just -f off-chain/Justfile set-arbiters <h1,h2,h3> 2 # propose a new arbiter panel (same Settings, same escrow address)
just -f off-chain/Justfile apply-config              # apply the pending proposal after the delay
```

The library is pre-release and not audited: its behavior and script hashes may change between v0.x versions.

## Devnet: Yaci DevKit

The `devnet/` directory runs a local throwaway chain via Yaci DevKit. `just test-integration` spins it up, runs an integration smoke test, and tears it down; `just -f devnet/Justfile dev` starts a persistent devnet that off-chain components connect to automatically (via `.env`).

```bash
just test-integration
```

## CI

`.github/workflows/ci.yml` runs on every pull request, on pushes to `main` and manually (`workflow_dispatch`); a new push cancels the previous run of the same ref. It needs no secrets.

| Job | What it runs | Approx. duration |
|---|---|---|
| `on-chain` | `aiken check` + `aiken build` (Aiken v1.1.24); uploads `blueprint/plutus.json` | a few minutes |
| `off-chain-frontend` | off-chain and frontend unit tests and builds against the blueprint | a few minutes |
| `devnet-integration` | `just test-integration` with `CARDANO_INIT_REQUIRE_DEVNET=1`: Yaci DevKit devnet, smoke test and the full escrow flow in `contract.integration.test.ts` | ~11 min locally; timeout 45 min |

On failure, the devnet job uploads `devnet/.yaci-devnet.log` and `devnet/logs` as an artifact.

## Network

The active network is controlled by a single variable, `CARDANO_NETWORK` in [`.env`](.env), which every component reads at runtime. Paydrop is deployed on **preprod**:

```bash
CARDANO_NETWORK=preprod
```

To target another network, edit that one line to `preview`, `preprod` or `mainnet` and re-run your component's `just` task. Public networks require a [Demeter](https://demeter.run) API key (`DEMETER_API_KEY`) in `off-chain/.env.local`.
