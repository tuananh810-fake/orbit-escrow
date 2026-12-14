# AGENTS.md — Automated Judge & Developer Guide for OrbitEscrow

This repository is designed for single-command verification by both human judges and autonomous evaluation agents.

## Architecture
- `src/stellar.js`: Live Stellar Testnet integration via `@stellar/stellar-sdk` (Friendbot funding, `Operation.createClaimableBalance` with relative time-lock refund predicate, atomic `Operation.manageData` + `Operation.claimClaimableBalance`, and `refundExpiredEscrow`).
- `src/verifier.js`: Deliverable auditor supporting Gemini 2.5 Flash (BYOK via `GEMINI_API_KEY`) with a deterministic offline rubric fallback and canonical 64-byte SHA-256 `receiptHash`.
- `server.js`: Zero-dependency `node:http` REST API + static UI server (`http://localhost:3000`).
- `public/index.html`: Single-page web dashboard for funding wallets, locking escrows, verifying deliverables, and opening Stellar Expert transaction proofs.
- `scripts/run-testnet-demo.js`: Headless end-to-end live Stellar Testnet verification script.

## Quick Verification Commands
```bash
npm install
npm test              # Offline deterministic verifier unit tests (< 1s)
npm run test:testnet  # Live end-to-end Stellar Testnet integration test (~15s)
npm run demo:testnet  # Prints live Account IDs, Balance ID, and Stellar Expert tx links
npm start             # Launches web UI on http://localhost:3000
```

## Constraints & Safety
- Runs strictly on **Stellar Testnet** (`https://horizon-testnet.stellar.org`).
- Never commits private keys or API keys (`.env` and `data/` are gitignored).
- `GEMINI_API_KEY` is strictly optional; all core escrow flows and tests pass without external AI credentials.
