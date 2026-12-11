// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { PaydropContract, ProtocolSettings } from "paydrop-off-chain";
//
// Node-only helpers (reading the blueprint from disk, building a wallet from
// environment variables, persisting the Settings deployment) live behind the
// "paydrop-off-chain/node" subpath so they never reach a browser bundle.
export * from "./contract.js";
export * from "./datum.js";
export * from "./metadata.js";
export * from "./settings.js";
export * from "./test-token.js";
export * from "./deployment.js";
