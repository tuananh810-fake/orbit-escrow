# 90-Second No-Face Demo Video Script — OrbitEscrow v3.3 (Stellar Hacks: Full Orbit)

> **Goal:** Give DoraHacks judges visual proof in 90 seconds before they even clone the repo — zero webcam/face needed, 100% live Stellar Testnet + CLI verification.

| Window | Screen Action | Voiceover / On-Screen Caption |
|---|---|---|
| **0:00 – 0:15** | Open `https://tuananh810-fake.github.io/orbit-escrow/` & click **`Run Guided Live Demo`** | "Cross-border freelancers lose \$45–\$80 to SWIFT & platform fees—and on crypto rails, brand-new users still hit the cold-start gas trap. OrbitEscrow solves the entire lifecycle at **0.0000000 XLM** natively on Stellar." |
| **0:15 – 0:45** | Show live CAP-33 Sponsoring → 2-of-3 Multi-Sig Vault (`masterWeight=0`) → Switch to **Security Lab** showing real Horizon rejections (`tx_bad_auth`, `tx_too_early`) | "Stage 1 uses CAP-33 Sponsored Reserves to onboard a 0-XLM contractor. Stage 2 locks 250 USDC in an isolated 2-of-3 vault with the master key burned—so neither party can steal or rug-pull, verified live against Stellar Horizon." |
| **0:45 – 1:10** | Show real GitHub `file.patch` audit → 2-step Partial XDR Co-Sign + `manageData[orbit:git_sha]` → **CAP-15 Fee-Bump Cashout** (Contractor stays `0.0000000 XLM`!) → click **Ledger & MCP** Vault Auditor (`?audit=G...`) | "After auditing the live GitHub diff, the AI Oracle signs 1-of-3 and the Contractor co-signs 2-of-3, then withdraws USDC via CAP-15 Fee-Bump while STILL holding 0.0000000 XLM. Anyone can audit the vault directly on Horizon with zero trust in our backend." |
| **1:10 – 1:30** | Switch to terminal: run `npm test` (19/19 PASS) + `curl -i -X POST localhost:3000/api/x402/verify` showing live `HTTP 402 Payment Required` + `PAYMENT-REQUIRED` header | "New in v3.3 for Full Orbit 2026: native **x402 HTTP 402** USDC pay-per-audit for AI agents, **9-tool MCP server**, Soroban attestation contract, and green GitHub Actions CI. Try the live zero-install demo at the link below." |
