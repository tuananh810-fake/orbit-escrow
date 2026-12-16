# AGENTS.md — Automated Judge & AI Agent Guide for OrbitEscrow v3.3

This repository is engineered for single-command verification by both human judges and autonomous coding agents (via CLI, REST API, HTTP 402 x402 protocol, or native 9-tool MCP stdio server).

## Key Modules
- `src/stellar.js`: Modular Stellar Layer-1 & Soroban Protocol 30 facade re-exporting `<= 350 LOC` submodules (`src/horizon-audit.js`, `src/vault-tx.js`, `src/feebump.js`):
  - `setupParticipantWorkspace()` (`src/vault-tx.js`): CAP-33 Sponsored Reserves onboarding a **0.0000000 XLM** Contractor + minting 1,000 Testnet USDC.
  - `createMultiSigEscrowVault()` (`src/vault-tx.js`): Isolated 2-of-3 Multi-Sig Vault (`masterWeight=0`, `thresholds=2/2/2`, 5.5 XLM reserve) + pre-signed `minTime` Recovery XDR.
  - `simulateAdversarialAttack()` (`src/vault-tx.js`): Live Horizon Testnet proofs of `tx_bad_auth` (1-of-3 heist / rug-pull) and `tx_too_early` (premature recovery).
  - `preparePartialSettlementXdr()` & `cosignAndBroadcastXdr()` (`src/feebump.js`): True Zero-Custody 2-step 1-of-3 Partial XDR + Freighter/local co-signing anchoring `manageData[orbit:receipt]` + `manageData[orbit:git_sha]`.
  - `executeFeeBumpUsdcTransfer()` (`src/feebump.js`): CAP-15 Fee-Bump gasless cashout keeping Contractor at `0.0000000 XLM`.
  - `verifyVaultOnChain()` & `querySorobanAttestationState()` (`src/horizon-audit.js`): Independent zero-trust Horizon Vault Auditor (`GET /api/vaults/:pk/verify-onchain`) and live Soroban Protocol 30 RPC state verifier (`GET /api/soroban/state`).
- `src/x402.js`: HTTP `402 Payment Required` (`x402`) Stellar Testnet USDC pay-per-audit engine (`POST /api/x402/verify`) with Base64 `PAYMENT-REQUIRED` header, live Horizon TX verification, and replay protection.
- `src/verifier.js`: Live GitHub REST API `file.patch` diff inspector + 5-min SHA-256 TTL cache + Gemini 2.5 Flash (BYOK) / deterministic rubric auditor.
- `contracts/orbit-attestation/`: Live-deployed Soroban Protocol 30 Rust contract (`soroban-sdk 30.0.0`, `3,266 B` WASM, Testnet Contract ID `CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4`) storing immutable milestone receipt & git SHA attestations (`cargo test` PASS, deployed via `scripts/deploy-soroban-testnet.mjs`; full registry in `DEPLOYMENTS.md`).
- `mcp-server.js`: Zero-dependency stdio JSON-RPC 2.0 Model Context Protocol server exposing **9 Stellar escrow & x402 tools** (`npm run mcp`).
- `server.js`: Zero-dependency `node:http` REST + x402 API & modular static UI server (`http://localhost:3000`).
- `public/` & `docs/` (synced via `npm run sync:docs` & verified via `npm run check:docs`): Modular 3-view App-Shell (`index.html`, `styles/{base,components,labs}.css`, `js/*.js` incl. live Soroban P30/x402 RPC verifier, and same-origin `assets/orbitescrow_v33_demo.mp4`) with 1-click Guided Live Demo and dual-mode browser-native Stellar Testnet execution.

## Verification Commands
```bash
npm install --ignore-scripts
npm run check:docs    # Byte-identical parity check across all 17 public/ and docs/ files
npm test              # 21/21 unit, anti-monolith LOC, MP4/parity, BUIDL sync, verifier, x402 HTTP 402, 9-tool MCP & HTTP/Soroban API tests
npm run test:testnet  # 2/2 live Stellar Testnet protocol tests (23/23 total)
npm run demo:testnet  # Headless CLI proof printing fresh Stellar Expert links
npm start             # Local UI + REST/x402 API at http://localhost:3000
npm run mcp           # Stdio JSON-RPC 2.0 MCP server (9 tools) for autonomous agents
```
