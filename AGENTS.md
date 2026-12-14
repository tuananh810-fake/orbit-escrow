# AGENTS.md — Automated Judge & AI Agent Guide for OrbitEscrow v3

This repository is engineered for single-command verification by both human judges and autonomous coding agents (via CLI, REST API, or native MCP stdio server).

## Key Modules
- `src/stellar.js`: Stellar Layer-1 protocol engine (`@stellar/stellar-sdk`):
  - `setupParticipantWorkspace()`: CAP-33 Sponsored Reserves (`beginSponsoringFutureReserves` + `createAccount(startingBalance="0")` + `changeTrust(USDC)` + `endSponsoringFutureReserves`) onboarding a **0.0000000 XLM** Contractor + minting 1,000 Testnet USDC.
  - `createMultiSigEscrowVault()`: Isolated 2-of-3 Multi-Sig Vault (`masterWeight=0`, `thresholds=2/2/2`) + pre-signed `minTime` Recovery XDR.
  - `simulateAdversarialAttack()`: Live Horizon Testnet proofs of `tx_bad_auth` (1-of-3 contractor heist / client rug-pull) and `tx_too_early` (premature recovery).
  - `settleMultiSigVault()`: Atomic 2-of-3 settlement anchoring `manageData[orbit:receipt]` + `manageData[orbit:git_sha]` + USDC/XLM payment with Vault paying tx fees (Contractor remains at `0.0000000 XLM`).
- `src/verifier.js`: Live GitHub REST API commit/PR/repo diff inspector + Gemini 2.5 Flash (BYOK) / deterministic rubric auditor + SHA-256 receipt generator.
- `mcp-server.js`: Zero-dependency stdio JSON-RPC 2.0 Model Context Protocol server exposing 5 Stellar escrow tools (`npm run mcp`).
- `server.js`: Zero-dependency `node:http` REST API + static UI server (`http://localhost:3000`).
- `public/index.html` & `docs/index.html`: Calm 3-view App-Shell (`Escrow Flow`, `Security Lab`, `Ledger & MCP`) with 1-click Guided Live Demo and dual-mode execution (Node API locally, browser-native Stellar Testnet on GitHub Pages).

## Verification Commands
```bash
npm install
npm test              # 10/10 offline unit, MCP & HTTP tests
npm run test:testnet  # Live CAP-33 0-XLM + 2-of-3 Vault + 3 Red-Team Blocks + GitHub Diff + Settlement
npm run demo:testnet  # Headless CLI proof printing fresh Stellar Expert links
npm start             # Local UI + REST API at http://localhost:3000
npm run mcp           # Stdio JSON-RPC 2.0 MCP server for autonomous agents
```
