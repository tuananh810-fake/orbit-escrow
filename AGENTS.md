# AGENTS.md — Automated Judge & Developer Guide for OrbitEscrow v2

This repository is engineered for single-command verification by both human judges and autonomous evaluation agents.

## Architecture
- `src/stellar.js`: Protocol-level Stellar Testnet Multi-Sig Vault engine using `@stellar/stellar-sdk`:
  - `setupParticipantWorkspace()`: Friendbot-funds Client, Contractor, AI Verifier Oracle, and USDC Issuer + atomically establishes `USDC` trustlines and mints 1,000 Testnet USDC.
  - `createMultiSigEscrowVault()`: Atomically deploys an isolated Vault (`createAccount`, `changeTrust`, `payment`, `manageData`, `setOptions` with 3 signers weight=1, `masterWeight=0`, `low/med/highThreshold=2`) and generates a 2-of-3 pre-signed time-locked recovery XDR (`minTime`).
  - `simulateAdversarialAttack()`: Submits real unauthorized transactions to Stellar Horizon Testnet to prove `tx_bad_auth` (1-of-3 contractor heist / client rug-pull) and `tx_too_early` (premature recovery).
  - `settleMultiSigVault()`: Executes atomic 2-of-3 settlement (`manageData` SHA-256 receipt + USDC/XLM payout) co-signed by either `(AI Verifier + Contractor)` or `(Client + Contractor)`.
- `src/verifier.js`: Deliverable auditor supporting Gemini 2.5 Flash (BYOK via `GEMINI_API_KEY`) with a deterministic offline rubric fallback, canonical 64-byte SHA-256 `receiptHash`, and cross-border fee savings calculator.
- `server.js`: Zero-dependency `node:http` REST API + static dashboard server (`http://localhost:3000`).
- `public/index.html` & `docs/index.html`: Dual-mode editorial dashboard (auto-detects local Node API vs. static browser-native GitHub Pages execution via bundled `@stellar/stellar-sdk`).

## Quick Verification Commands
```bash
npm install
npm test              # 5/5 offline unit tests (< 200ms)
npm run test:testnet  # Live E2E Stellar Testnet security + USDC settlement test (~25s)
npm run demo:testnet  # Headless CLI proof printing fresh Stellar Expert links
npm start             # Launches local web UI + Agent REST API at http://localhost:3000
```

## Constraints & Safety
- Runs strictly on **Stellar Testnet** (`https://horizon-testnet.stellar.org`).
- Never commits private keys or API keys (`.env` and `data/` are gitignored).
- `GEMINI_API_KEY` is strictly optional; all tests, security proofs, and settlement flows pass without external AI credentials.
