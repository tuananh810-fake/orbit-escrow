# OrbitEscrow v3.3

**Complete Zero-XLM Lifecycle (CAP-33 + CAP-15 Fee-Bump) · Zero-Custody 2-of-3 Multi-Sig USDC Escrow (1-of-3 Partial XDR + Freighter) · HTTP 402 (`x402`) Stellar USDC Agentic Pay-Per-Audit · Companion Soroban Attestation Contract · Zero-Trust On-Chain Horizon Vault Auditor · Modular UI + GitHub Actions CI · 9-Tool AI Agent MCP Server on Stellar.**

- **Live Zero-Install Interactive Demo (runs real CAP-33, 2-of-3 Partial XDR, and CAP-15 Fee-Bump txs in your browser):** https://tuananh810-fake.github.io/orbit-escrow/
- **Verified On-Chain Deployments & Explorer Index:** [`DEPLOYMENTS.md`](./DEPLOYMENTS.md) (Soroban Protocol 30 Contract ID, Deploy/Attestation TXs, CAP-33 / 2-of-3 / CAP-15 Testnet proofs)
- **90-Second 1080p Walkthrough Video (v3.3.0 Release + Same-Origin Embed):** https://github.com/tuananh810-fake/orbit-escrow/releases/download/v3.3.0/orbitescrow_v33_demo.mp4
- **Live Deployed Soroban Protocol 30 Attestation Contract (`soroban-sdk 30.0.0`, 3,266 B WASM):** [`CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4`](https://stellar.expert/explorer/testnet/contract/CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4) ([Deploy TX](https://stellar.expert/explorer/testnet/tx/e2b64881773a128111c884534f5d03edd05c7be63097c1f7f5afcc76ed0407e3) · [Live `record_attestation()` TX](https://stellar.expert/explorer/testnet/tx/d996ea4a8bc8cf381ef4de43467f93a3062c2d6d767d23958ab5643537923377))
- **Instant Zero-Trust Vault Audit Link (verifies `masterWeight=0`, `2/2/2`, `orbit:receipt`, & `orbit:git_sha` directly against Stellar Horizon):** https://tuananh810-fake.github.io/orbit-escrow/?audit=GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU#ledger
- **0-XLM Contractor Proof (`0.0000000 XLM` after CAP-33 Onboarding, 250 USDC Settlement, AND 50 USDC CAP-15 Fee-Bump Cashout!):** https://stellar.expert/explorer/testnet/account/GCQGCF3ZC7AFHWZZTPKUGZKAIW6DCHKH3RFCEQOQX5ELKT7JXLWBSU6T
- **Verified 2-of-3 Multi-Sig Vault (`masterWeight=0`, `thresholds=2/2/2`):** https://stellar.expert/explorer/testnet/account/GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU
- **2-Step Co-Signed Settlement + GitHub SHA Proof (Ledger `#6248996`):** https://stellar.expert/explorer/testnet/tx/55dce4ae16cc14ae37f25d381eba9ded7fa9dda93691f4a97c791fdf25d0c6c2
- **CAP-15 Fee-Bump Gasless USDC Cashout (Ledger `#6248997`):** https://stellar.expert/explorer/testnet/tx/0454ab5d9b0fdca8d91b9cb64b3f22226e1015776bcf2b61c9065cb8e9f5be5d

### Interface Overview (Mercury / Linear App-Shell)

![OrbitEscrow v3.3 Escrow Flow — CAP-33 + 2-of-3 Partial XDR Co-Sign + CAP-15 Fee-Bump Cashout](./docs/assets/orbit-escrow-live.png)

![OrbitEscrow v3.3 Cryptographic Security Lab — Live Horizon Attack Proofs & Non-Custodial Recovery](./docs/assets/orbit-escrow-security.png)

![OrbitEscrow v3.3 Zero-Trust Independent On-Chain Vault Auditor — Direct Stellar Horizon Verification](./docs/assets/orbit-escrow-auditor.png)

---

## Why OrbitEscrow v3.3 Breaks Through

Cross-border freelancers and autonomous AI coding agents face **four unsolved friction points** today:
1. **Legacy Rail Tax:** Upwork (10%) / Fiverr (20%) + SWIFT wire deductions (\$30) eat **\$45–\$80 per milestone** and take 3–5 business days.
2. **Crypto Cold-Start & Cashout Trap:** On Stellar, brand-new freelancers cannot open an account or USDC trustline without buying XLM—and even if someone sponsors their account, they still cannot **spend or withdraw** their earned USDC if they hold `0 XLM` for gas.
3. **Custodial Escrow Risk:** Most hackathon escrows store all keys on a single server or allow unilateral claims without true multi-party signing.
4. **Shallow Deliverable Verification:** Checking only text descriptions or URL strings lets bad actors copy-paste requirements or link unrelated commits.

**OrbitEscrow v3.3 solves all four with a hybrid Stellar architecture** — keeping fund custody and gasless UX natively on **Stellar Protocol Layer 1** (`CAP-33` + `CAP-15` + `2-of-3` Multi-Sig, minimal custody attack surface, single runtime dependency `@stellar/stellar-sdk`) while pairing a live-deployed **companion Soroban Protocol 30 attestation contract** (`CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4`) and **HTTP 402 (`x402`)** USDC pay-per-audit for autonomous agents:

1. **Complete Zero-XLM Lifecycle (`CAP-33` Onboarding + `CAP-15` Fee-Bump Cashout):**
   - **Onboarding (CAP-33):** Client atomically sponsors Contractor's Stellar account (`startingBalance = "0"`) and `USDC` trustline via `beginSponsoringFutureReserves`.
   - **Settlement:** Isolated 2-of-3 Vault pays the settlement network fee.
   - **Cashout (CAP-15 Fee-Bump):** Contractor signs an inner USDC payment while holding `0.0000000 XLM`, and the Sponsor wraps it via `TransactionBuilder.buildFeeBumpTransaction(...)`. From onboarding → milestone payout → USDC withdrawal, **Contractor pays literally `0.0000000 XLM`!**
2. **True Zero-Custody 2-Step Co-Sign (`1-of-3 Partial XDR` + Optional Freighter Wallet):**
   - Every milestone deploys an isolated Stellar Vault with 3 independent signers (**Client [1]**, **Contractor [1]**, **AI Verifier Oracle [1]**), `low/med/highThreshold = 2`, and the Vault master key permanently burned (`masterWeight = 0`).
   - In Step 1, the AI Oracle signs **ONLY 1-of-3** (`preparePartialSettlementXdr`), producing a decodable Partially-Signed XDR that cannot execute alone.
   - In Step 2, the Contractor independently attaches signature #2 via **Freighter Wallet** (`window.freighterApi`) or local key and broadcasts (`cosignAndBroadcastXdr`).
3. **Real GitHub Code Patch Auditing (`file.patch`) + Anti-Cheat + On-Chain Proof:**
   - Fetches real unified code diffs (`files[].patch`, filtering out lockfiles and vendor bundles) from the GitHub REST API (supports optional `GITHUB_TOKEN` for 5,000 req/hr).
   - Hardened against verbatim requirements copy-paste, unrelated GitHub commits (`0` diff overlap), prompt injection (XML delimiters for Gemini 2.5 Flash BYOK), and false-positive `"todo"` flags inside commit messages.
   - Atomically anchors BOTH **`manageData["orbit:git_sha"]`** and **`manageData["orbit:receipt"]` (SHA-256)** on the Vault alongside the USDC payout.
4. **Live Non-Custodial Time-Lock Recovery & Zero Oracle Lock-In:**
   - Pre-signs a time-locked `2-of-3` Recovery XDR (`minTime`, decodable in Stellar Laboratory) executable directly from the **Security Lab** (`POST /api/escrows/:id/recover`) once `minTime` expires—and verified live end-to-end in `npm run test:testnet`.
   - Client + Contractor (`2-of-3`) can always execute a mutual release even if the Oracle goes offline forever.
5. **Zero-Trust On-Chain Vault Auditor & Unit Economics Optimization:**
   - Paste ANY Stellar Testnet Vault `G...` address inside **Ledger & MCP** (or open `?audit=G...`) to independently verify `masterWeight=0`, `thresholds=2/2/2`, 3 weight-1 signers, and decoded `orbit:receipt` / `orbit:git_sha` directly from `horizon-testnet.stellar.org` with zero trust in OrbitEscrow's backend.
   - **Capital & API Cost Efficiency:** Optimized per-vault XLM reserve lockup by **21.4%** (`7.0 XLM → 5.5 XLM`), added a 5-minute **SHA-256 TTL Verification & GitHub Diff Cache** (eliminating duplicate GitHub 60 req/hr & Gemini token calls), added 1-click **Copy GitHub PR Receipt (Markdown)** for daily dev workflows, and automated `public/` ↔ `docs/` parity checks (`npm run check:docs`).
6. **Native 9-Tool Model Context Protocol (`MCP`) Server + HTTP 402 (`x402`) Pay-Per-Audit (New in v3.3):**
   - Exposes **9 stdio JSON-RPC 2.0 tools** (`npm run mcp`), including `stellar_x402_paid_audit` and `POST /api/x402/verify`, letting autonomous AI agents pay `0.01 USDC` on Stellar Testnet via standard HTTP `402 Payment Required` (`PAYMENT-REQUIRED` header + Horizon TX proof + replay protection) for verified GitHub diff audits.
   - Ships a live-deployed **Soroban Protocol 30 Rust Attestation Contract** (`contracts/orbit-attestation/src/lib.rs`, `soroban-sdk 30.0.0`, Contract ID `CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4`) for downstream SCF / DeFi composability alongside L1 CAP-33/CAP-15 zero-XLM vaults.
   - Modularized codebase (`src/{horizon-audit,vault-tx,feebump}.js` + `public/styles/{base,components,labs}.css` + `public/index.html` + 7 focused `js/*.js` modules including live Soroban P30 & x402 RPC verification and same-origin H.264 `faststart` walkthrough video, guarded by automated `<= 350 LOC` & `public/` ↔ `docs/` parity tests in GitHub Actions CI `.github/workflows/ci.yml`).

---

## What Actually Runs & Known Limits (Full Orbit Transparency)

| Component | Status | Verification |
|---|---|---|
| **CAP-33 0-XLM Onboarding + 2-of-3 Multi-Sig Vault + CAP-15 Fee-Bump Cashout** | **100% Live on Stellar Testnet** | Verified via live Stellar Expert TXs above, Browser Demo, and `npm run test:testnet`. |
| **Zero-Trust On-Chain Horizon Vault Auditor (`?audit=G...`)** | **100% Live on Stellar Testnet** | Queries `horizon-testnet.stellar.org` directly in browser & `test/api.test.js`. |
| **HTTP 402 (`x402`) Stellar Testnet USDC Pay-Per-Audit (`POST /api/x402/verify`)** | **100% Live HTTP 402 + Horizon Verifier** | Returns real `402` + Base64 `PAYMENT-REQUIRED` header, checks real Horizon USDC payment ops, blocks TX replay (`test/x402.test.js` & `test/api.test.js`). |
| **9-Tool MCP Server (`npm run mcp`) & Modular UI (`public/` ↔ `docs/`)** | **100% Live & CI-Verified** | Covered by `npm test` + `npm run check:docs` + `.github/workflows/ci.yml`. |
| **Companion Soroban Rust Contract (`contracts/orbit-attestation/`, `soroban-sdk 30.0.0`)** | **100% Compiled, Unit-Tested, Live Deployed & UI-Queryable on Protocol 30** | Contract [`CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4`](https://stellar.expert/explorer/testnet/contract/CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4) (`3,266 B` WASM, `cargo test` PASS, live `record_attestation()` verified via `scripts/deploy-soroban-testnet.mjs`, and live-queryable directly from **Ledger & MCP** via `soroban-testnet.stellar.org` / `GET /api/soroban/state`). Full payout flow stays on Stellar L1 (`CAP-33` + `CAP-15`) to preserve zero-XLM UX; Soroban contract anchors queryable milestone attestations for DeFi/SCF composability. |
| **LLM Audit Mode (`GEMINI_API_KEY`)** | **Optional BYOK with Deterministic Fallback** | When `GEMINI_API_KEY` is omitted, `src/verifier.js` runs real GitHub `file.patch` diff inspection + deterministic rubric scoring cleanly offline. |

---

## Architecture Trade-off: Hybrid Stellar L1 Custody + Companion Soroban Protocol 30 Contract

A deliberate design decision in OrbitEscrow v3.3 is keeping the core escrow custody and zero-XLM payout flow on **native Stellar Protocol Layer 1 primitives** (`CAP-33` Sponsored Reserves + `CAP-15` Fee-Bump Transactions + `2-of-3` Multi-Sig + `timeBounds` + `manageData`), while deploying a dedicated **Soroban Protocol 30 companion contract** (`CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4`) strictly for immutable, queryable milestone attestations:

| Dimension | Hybrid L1 Custody + Soroban Attestation (OrbitEscrow v3.3) | Full-Custody Custom Soroban Contract |
| :--- | :--- | :--- |
| **Attack Surface & Audits** | **Zero custom custody bytecode.** Multi-sig thresholds, `masterWeight=0`, and `minTime` are enforced directly by Stellar Core validators; the companion Soroban contract (`3,266 B`) holds zero funds and records attestations only. | Requires Rust/WASM security audits for re-entrancy, auth bypass, storage TTL expiry, and upgrade-key governance. |
| **Zero-XLM UX (CAP-33 + CAP-15)** | **Native end-to-end.** `beginSponsoringFutureReserves` + `buildFeeBumpTransaction` work out of the box with standard Stellar wallets (Freighter, Stellar Lab). | Contract invokers still require fee sponsorship wrappers and separate SAC (`Stellar Asset Contract`) allowance plumbing. |
| **Non-Custodial Recovery** | Pre-signed Base64 XDR is **100% self-contained & human-verifiable** in Stellar Laboratory even if OrbitEscrow's UI and servers vanish forever. | Requires ABI/contract spec knowledge and RPC simulation (`simulateTransaction`) to construct valid footprint/auth payloads. |
| **When to Upgrade to Soroban** | Ideal for discrete **milestone escrows**, autonomous agent bounties, and 2-of-3 dispute arbitration. | Better suited for future v4 features: **continuous per-second streaming payroll**, multi-tranche partial splits, or on-chain staking pools. |

---

## Cryptographic Security Model (Live-Proven Against Stellar Validators)

Runnable via `npm run test:testnet` OR interactively inside the **Security Lab** view:

| Threat Scenario | Attacker Action | Stellar L1 Enforcement | Live Verified Horizon Result |
| :--- | :--- | :--- | :--- |
| **Rogue Contractor Heist** | Contractor signs payout alone (`1-of-3`), bypassing audit | `medThreshold = 2`, `masterWeight = 0` | `{"transaction":"tx_bad_auth"}` |
| **Rogue Client Rug-Pull** | Client attempts unilateral refund (`1-of-3`) mid-milestone | `medThreshold = 2`, `masterWeight = 0` | `{"transaction":"tx_bad_auth"}` |
| **Premature Time-Lock Recovery** | Client broadcasts pre-signed `2-of-3` Recovery XDR before `minTime` | Ledger `timeBounds.minTime` check | `{"transaction":"tx_too_early"}` |
| **Post-Deadline Abandonment** | Contractor disappears after deadline expires | Pre-signed `2-of-3` Recovery XDR broadcast after `minTime` | **100% USDC refunded (`REFUNDED_TIMELOCK`)** |
| **Oracle Downtime / Censorship** | AI Verifier server disappears forever | Client + Contractor (`2-of-3`) mutual release | **Zero single-point-of-failure** |

---

## Architecture

```mermaid
flowchart LR
    C["Client (Weight 1)"] -->|"1. CAP-33 Sponsor 0-XLM Contractor\n+ Mint Testnet USDC"| K["0-XLM Contractor / AI Agent\n(Weight 1 · 0.0000000 XLM)"]
    C -->|"2. Deploy Vault + Lock USDC\nsetOptions(master=0, thresh=2)"| VLT["Isolated 2-of-3 Stellar Vault\n(Master Key Burned = 0)"]
    VLT -.->|"Pre-Signed minTime XDR\n(tx_too_early -> Live Refund)"| REC["Non-Custodial Recovery\n(Executable in Security Lab)"]
    K -->|"3. Submit GitHub Commit/PR URL"| GH["GitHub file.patch Inspector\n+ AI Oracle (Signs 1-of-3 XDR)"]
    GH -->|"4. Contractor Co-Signs 2-of-3\n(Freighter or Local Key) + manageData"| VLT
    VLT -->|"5. ~5s Finality · 0 XLM Gas"| K
    K -->|"6. CAP-15 Fee-Bump Cashout\n(Sponsor pays tx fee)"| OUT["External USDC Destination\n(Contractor STILL 0.0000000 XLM)"]
```

---

## Live Verifiable Stellar Testnet Proof (v3.3)

Executed live via `npm run demo:testnet` & `scripts/deploy-soroban-testnet.mjs` — see [`DEPLOYMENTS.md`](./DEPLOYMENTS.md) for the full contract and transaction registry:

| Proof Artifact | On-Ledger ID / Result | Stellar Expert Link |
| :--- | :--- | :--- |
| **0-XLM CAP-33 + CAP-15 Contractor** | `GCQGCF3ZC7AFHWZZTPKUGZKAIW6DCHKH3RFCEQOQX5ELKT7JXLWBSU6T` (`0.0000000 XLM` · `200.00 USDC` remaining after 250 settled & 50 cashed out!) | [Verify 0-XLM Lifecycle ↗](https://stellar.expert/explorer/testnet/account/GCQGCF3ZC7AFHWZZTPKUGZKAIW6DCHKH3RFCEQOQX5ELKT7JXLWBSU6T) |
| **CAP-33 Sponsor + 1,000 USDC Mint Tx** | `ef1e21201a1847f5518db0f9996c7cc733cf6bceee48daafd9dffebbf9a01c88` | [Inspect CAP-33 Tx ↗](https://stellar.expert/explorer/testnet/tx/ef1e21201a1847f5518db0f9996c7cc733cf6bceee48daafd9dffebbf9a01c88) |
| **2-of-3 Multi-Sig Vault (`masterWeight=0`)** | `GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU` | [Inspect Signers & manageData ↗](https://stellar.expert/explorer/testnet/account/GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU) |
| **Lock 250 USDC + Burn Master Key (Ledger `#6248995`)** | `5c718eebba16831723911ebc6e402fb9abe2620c504cd31e7e433fe952ba1420` | [View Lock & Quorum Tx ↗](https://stellar.expert/explorer/testnet/tx/5c718eebba16831723911ebc6e402fb9abe2620c504cd31e7e433fe952ba1420) |
| **3 Live Red-Team Horizon Rejections** | `contractor_heist` (`tx_bad_auth`) · `client_rugpull` (`tx_bad_auth`) · `early_recovery` (`tx_too_early`) | Verified Live on Horizon Testnet |
| **2-Step Partial XDR Co-Sign Settlement (Ledger `#6248996`)** | `55dce4ae16cc14ae37f25d381eba9ded7fa9dda93691f4a97c791fdf25d0c6c2` (`orbit:git_sha=d271e67...`, `97/100`, `3,215` patch chars inspected) | [View Settlement Tx ↗](https://stellar.expert/explorer/testnet/tx/55dce4ae16cc14ae37f25d381eba9ded7fa9dda93691f4a97c791fdf25d0c6c2) |
| **CAP-15 Fee-Bump Gasless Cashout (Ledger `#6248997`)** | `0454ab5d9b0fdca8d91b9cb64b3f22226e1015776bcf2b61c9065cb8e9f5be5d` (`50.00 USDC` sent by `0.0000000 XLM` Contractor!) | [View Fee-Bump Tx ↗](https://stellar.expert/explorer/testnet/tx/0454ab5d9b0fdca8d91b9cb64b3f22226e1015776bcf2b61c9065cb8e9f5be5d) |

---

## Quick Start (Zero-Install Browser Demo, Local App, or 9-Tool MCP Server)

### Option A — Instant Browser Demo (Zero Install)
Open **https://tuananh810-fake.github.io/orbit-escrow/** and click **`Run Guided Live Demo`** (top right) to watch all 5 real Stellar Testnet stages execute live—watch the embedded same-origin 90s 1080p walkthrough video, click **`Verify Contract State Live`** in **Ledger & MCP** to read Soroban Protocol 30 RPC live, or connect **Freighter Wallet** in the left rail to co-sign 1-of-3 Partial XDRs with your own keys.

### Option B — Local Node.js App & Full Automated Test Suite (`23/23 PASS`)
```bash
git clone https://github.com/tuananh810-fake/orbit-escrow.git
cd orbit-escrow
npm install --ignore-scripts

# 0. Verify byte-identical parity between modular public/ and GitHub Pages docs/
npm run check:docs

# 1. Verifier, anti-cheat, anti-monolith LOC/MP4/parity, BUIDL sync, x402 HTTP 402, MCP (9 tools) & HTTP/Soroban API tests (21/21 passing)
npm test

# 2. Live Stellar Testnet protocol suite (2/2 passing):
#    - Test 1: CAP-33 0-XLM + 2-of-3 Vault + 3 Red-Team Blocks + GitHub file.patch Audit
#              + 2-Step Partial XDR Co-Sign + CAP-15 Fee-Bump Cashout (0.0000000 XLM end-to-end!)
#    - Test 2: Live executeRecoveryXdr (tx_too_early -> 100% non-custodial refund after minTime!)
npm run test:testnet

# 3. Headless CLI proof printing fresh Stellar Expert links
npm run demo:testnet

# 4. Launch clean Mercury/Linear App-Shell UI + Agent REST API at http://localhost:3000
npm start
```

### Option C — Connect AI Agents via Model Context Protocol (`MCP`)
```json
{
  "mcpServers": {
    "orbit-escrow-stellar": {
      "command": "node",
      "args": ["mcp-server.js"],
      "env": { "STELLAR_HORIZON_URL": "https://horizon-testnet.stellar.org" }
    }
  }
}
```
Exposes **9 tools**: `stellar_bootstrap_workspace`, `stellar_deploy_escrow_vault`, `stellar_run_redteam_attack`, `stellar_prepare_partial_settlement`, `stellar_audit_github_and_settle`, `stellar_execute_recovery`, `stellar_feebump_usdc_cashout`, `stellar_get_vault_state`, `stellar_x402_paid_audit`.

---

## License

MIT — built for **Stellar Hacks: Full Orbit** (Dec 2026).
