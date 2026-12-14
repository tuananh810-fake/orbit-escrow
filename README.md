# OrbitEscrow v2

**Zero-Custody 2-of-3 Multi-Sig USDC Escrow for Freelancers & AI Agents on Stellar Testnet.**

- **Live Zero-Install Interactive Demo (runs real Stellar Testnet txs in your browser):** https://tuananh810-fake.github.io/orbit-escrow/
- **Verified 2-of-3 Multi-Sig Vault on Stellar Expert:** https://stellar.expert/explorer/testnet/account/GDJL4P3P72R27Q5NRSN6G7Z23LCXH7H7SI222BNULJLGIK5M65XA7HJV
- **Atomic 2-of-3 Settlement Proof (Ledger `#6248389`):** https://stellar.expert/explorer/testnet/tx/bf772514d88d46ec693d15a1b35f69476d875d1c8305ec09a24cc23e25d8e44f

![OrbitEscrow v2 Live Stellar Testnet Dashboard](./docs/assets/orbit-escrow-live.png)

---

## Why OrbitEscrow?

Cross-border freelancers and autonomous AI agents lose **\$45–\$80 per milestone** to platform fees (10% Upwork / 20% Fiverr) + SWIFT wire deductions (\$30) and wait 3–5 business days for payout — while naive crypto escrows either require a centralized custodian or let a rogue party drain funds unilaterally.

**OrbitEscrow solves this natively at Stellar Protocol Layer 1** without custom smart-contract attack surfaces:

1. **Isolated 2-of-3 Multi-Sig Vault per Milestone (`masterWeight = 0`):** Every escrow deploys a dedicated Stellar Vault account (`createAccount` + `changeTrust(USDC)` + `payment`), attaches 3 independent Ed25519 signers — **Client (`1`)**, **Contractor / AI Agent (`1`)**, and **AI Verifier Oracle (`1`)** — raises `low/med/highThreshold = 2`, and **permanently burns the vault's master key (`masterWeight = 0`)**.
2. **Real USDC & XLM Support:** Bootstraps Testnet USDC trustlines and settles milestones in **USDC** (or native **XLM**) in **~5 seconds** for **~\$0.00004** in protocol fees.
3. **Non-Custodial Pre-Signed Time-Locked Recovery XDR (`minTime`):** Immediately upon vault creation, Client + AI Verifier pre-sign a time-locked recovery transaction (`minTime = now + deadline`) decodable directly in **Stellar Laboratory**. If the contractor abandons work—even if OrbitEscrow's server disappears forever—the Client can broadcast the recovery XDR after `minTime` to reclaim 100% of funds.
4. **Zero Oracle Lock-In:** Client + Contractor (`2-of-3`) can always execute a mutual fast-track release directly on Stellar even without the AI Verifier.
5. **Atomic On-Ledger Receipt + Settlement:** When a deliverable passes auditing (Gemini 2.5 Flash BYOK or deterministic offline rubric, score $\ge 65/100$), AI Verifier + Contractor co-sign a **single atomic Stellar transaction** that anchors `manageData("orbit:receipt") = <sha256>` and `manageData("orbit:status")` on the Vault AND pays the exact USDC/XLM to the Contractor.

---

## Cryptographic Security Model (Live-Proven on Stellar Testnet)

OrbitEscrow includes **3 live adversarial tests** (runnable both via `npm run test:testnet` and directly in the Web UI Red-Team Console) that submit real unauthorized transactions to Stellar Horizon Testnet validators:

| Threat Scenario | Attacker Action | Stellar Protocol Enforcement | Verified Live Horizon Code |
| :--- | :--- | :--- | :--- |
| **Rogue Contractor Heist** | Contractor signs vault payout alone (`1-of-3`) bypassing AI audit | `medThreshold = 2`, `masterWeight = 0` | `{"transaction":"tx_bad_auth"}` |
| **Rogue Client Rug-Pull** | Client attempts unilateral refund while contractor is working (`1-of-3`) | `medThreshold = 2`, `masterWeight = 0` | `{"transaction":"tx_bad_auth"}` |
| **Premature Recovery** | Client broadcasts pre-signed `2-of-3` recovery XDR before `minTime` | Stellar ledger `timeBounds.minTime` check | `{"transaction":"tx_too_early"}` |
| **Oracle Downtime / Censorship** | AI Verifier server goes offline permanently | Client + Contractor co-sign (`2-of-3`) OR Client broadcasts recovery XDR after `minTime` | Zero single-point-of-failure |

---

## Architecture

```mermaid
flowchart LR
    C["Client (Weight 1)"] -->|"1. createAccount + changeTrust(USDC)\n+ setOptions(master=0, thresh=2)"| VLT["Isolated 2-of-3 Stellar Vault\n(Master Key Burned = 0)"]
    VLT -.->|"Pre-Signed minTime XDR\n(Client + Verifier)"| REC["Non-Custodial Refund\n(Rejected tx_too_early before deadline)"]
    K["Contractor / AI Agent\n(Weight 1)"] -->|"2. Submit Deliverable + Proof URL"| O["AI Verifier Oracle (Weight 1)\nGemini BYOK / Deterministic Rubric"]
    O -->|"3. Approved >= 65/100\nCo-Sign 2-of-3 (Oracle + Contractor)"| TX["Single Atomic Stellar Tx\nmanageData(SHA-256) + USDC Payment"]
    TX --> VLT
    VLT -->|"4. ~5s USDC Finality\n+ Immutable Vault Audit Record"| K
```

---

## Live Verifiable Stellar Testnet Proof

All artifacts below were executed live on **Stellar Testnet** via `npm run demo:testnet` and can be verified directly on Stellar Expert:

| Step | On-Ledger Artifact | Verifiable Stellar Expert Link |
| :--- | :--- | :--- |
| **2-of-3 Multi-Sig Vault (`masterWeight=0`)** | `GDJL4P3P72R27Q5NRSN6G7Z23LCXH7H7SI222BNULJLGIK5M65XA7HJV` | [Inspect Signers, Thresholds & manageData ↗](https://stellar.expert/explorer/testnet/account/GDJL4P3P72R27Q5NRSN6G7Z23LCXH7H7SI222BNULJLGIK5M65XA7HJV) |
| **Atomic USDC Trustline + 1,000 USDC Mint** | `2631945b904dcae7bee8b739052aa5d07ec7ed8f41dface2416b6b3f8522bc48` | [View Bootstrap Tx ↗](https://stellar.expert/explorer/testnet/tx/2631945b904dcae7bee8b739052aa5d07ec7ed8f41dface2416b6b3f8522bc48) |
| **Lock 250 USDC + Burn Master Key (Ledger `#6248387`)** | `fa9ca3006eb5f07d7020d3e39076c27a603f8bd00e3d50e810d31958a582edd9` | [View Lock & Quorum Tx ↗](https://stellar.expert/explorer/testnet/tx/fa9ca3006eb5f07d7020d3e39076c27a603f8bd00e3d50e810d31958a582edd9) |
| **Red-Team Attacks Blocked On-Chain** | Rogue Contractor (`tx_bad_auth`) · Rogue Client (`tx_bad_auth`) · Early Refund (`tx_too_early`) | 3 / 3 Verified Against Horizon Testnet |
| **Atomic 2-of-3 Settlement (Ledger `#6248389`)** | `bf772514d88d46ec693d15a1b35f69476d875d1c8305ec09a24cc23e25d8e44f` | [View Settlement Tx ↗](https://stellar.expert/explorer/testnet/tx/bf772514d88d46ec693d15a1b35f69476d875d1c8305ec09a24cc23e25d8e44f) |
| **Anchored `manageData[orbit:receipt]`** | `bc38390115a1000a5c126ffe947b52f0fd480e3c739c51ba3f2e2dd95b762489` | Permanently stored on Vault account |

---

## Quick Start (Zero-Install OR 1-Command Local)

### Option A — Instant Browser Demo (Zero Install)
Open **https://tuananh810-fake.github.io/orbit-escrow/** and run the entire 4-account Friendbot + 1,000 USDC mint + 2-of-3 Multi-Sig Vault + live Red-Team `tx_bad_auth` proofs + atomic settlement directly against Stellar Horizon Testnet in Chrome.

### Option B — Local Node.js Server & Automated Test Suite
**Prerequisites:** Node.js `>= 20` (tested on Node `v24.14.1`). Single runtime dependency (`@stellar/stellar-sdk`).

```bash
git clone https://github.com/tuananh810-fake/orbit-escrow.git
cd orbit-escrow
npm install

# 1. Fast offline verifier & economics unit tests (5/5 passing in <200ms)
npm test

# 2. Live Stellar Testnet security & E2E lifecycle test (proves 3 live attack rejections + USDC settlement)
npm run test:testnet

# 3. Headless CLI proof printing fresh Stellar Expert links
npm run demo:testnet

# 4. Launch full local REST API + Web Dashboard at http://localhost:3000
npm start
```

---

## REST API for Autonomous AI Agents

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health, Horizon Testnet endpoint, Gemini BYOK status |
| `GET` | `/api/state` | Current Testnet participant wallets (USDC/XLM) and escrow vaults |
| `POST` | `/api/wallets/setup` | Bootstrap 4 Testnet accounts via Friendbot + atomic 1,000 USDC mint |
| `POST` | `/api/escrows` | Deploy isolated 2-of-3 Multi-Sig Vault (`masterWeight=0`) + pre-signed recovery XDR |
| `POST` | `/api/escrows/:id/simulate-attack` | Submit live unauthorized tx (`contractor_heist`, `client_rugpull`, `early_recovery`) to Horizon |
| `POST` | `/api/escrows/:id/verify-and-settle` | Audit deliverable + co-sign atomic 2-of-3 `manageData` receipt & USDC/XLM settlement |
| `POST` | `/api/escrows/:id/mutual-release` | Client + Contractor mutual 2-of-3 settlement (proves zero Oracle lock-in) |

---

## License

MIT — built for **Stellar Hacks: Full Orbit** (Dec 2026).
