# OrbitEscrow

**Programmable Milestone Escrow for Freelancers & AI Agents on Stellar Testnet.**

OrbitEscrow combines **Stellar Claimable Balances** (with relative time-lock client refund predicates), **AI/Deterministic Deliverable Auditing** (Gemini 2.5 Flash BYOK + offline deterministic rubric fallback), and **atomic on-ledger settlement** (`Operation.manageData` + `Operation.claimClaimableBalance` in a single Stellar transaction) so cross-border freelancers and autonomous AI agents get paid in under 5 seconds for fractions of a cent — with an immutable SHA-256 verification receipt permanently anchored on Stellar.

---

## Why OrbitEscrow?

- **Zero-custody programmable escrow:** Funds are locked natively on Stellar via `createClaimableBalance` with two protocol-enforced claimants:
  1. **Contractor / AI Agent:** Can claim upon verified milestone completion.
  2. **Client Refund Safety Valve:** `Claimant.predicateNot(Claimant.predicateBeforeRelativeTime(delay))` automatically allows the client to reclaim funds if the milestone is abandoned past the deadline — no middleman required.
- **Atomic Verification Receipt + Settlement:** When a deliverable passes auditing (score $\ge 65/100$), OrbitEscrow submits a **single atomic Stellar transaction** containing:
  - `Operation.manageData({ name: "orbit:<escrowId>", value: "<sha256_receipt>" })`
  - `Operation.claimClaimableBalance({ balanceId })`
  Either both the audit receipt is anchored and the XLM is released, or neither happens.
- **Works out-of-the-box for judges (zero external infrastructure):** Single dependency (`@stellar/stellar-sdk`), Node.js native HTTP server and test runner, Friendbot one-click Testnet funding, and deterministic rubric verification when `GEMINI_API_KEY` is not set.

---

## Architecture

```mermaid
flowchart LR
    C["Client Wallet"] -->|"1. createClaimableBalance\n(Contractor + Time-Locked Refund)"| S["Stellar Testnet Ledger"]
    F["Freelancer / AI Agent"] -->|"2. Submit Deliverable + Proof URL"| V["Deliverable Verifier\n(Gemini BYOK / Deterministic Rubric)"]
    V -->|"3. SHA-256 Audit Receipt\n(Approved >= 65/100)"| A["Atomic Stellar Tx\nmanageData + claimClaimableBalance"]
    A --> S
    S -->|"4. Instant XLM Settlement\n+ Immutable On-Ledger Proof"| F
```

---

## Live Verifiable Stellar Testnet Proof

All transactions below were executed live on **Stellar Testnet** via `npm run demo:testnet` and can be verified directly on Stellar Expert:

| Step | On-Ledger Artifact | Verifiable Link |
| :--- | :--- | :--- |
| **Client Account** | `GDS24H3L7N3ZB4MIWPFFZKRH4DED5N2JDLDCQY2GWS5JEBJX6CMSDARI` | [Stellar Expert Account](https://stellar.expert/explorer/testnet/account/GDS24H3L7N3ZB4MIWPFFZKRH4DED5N2JDLDCQY2GWS5JEBJX6CMSDARI) |
| **Contractor Account** | `GBVE5ERRADTWE3SKYSCCMO6GLCJIGQ2VHUCE5RIIQUKIPTDHILJW2BQZ` | [Stellar Expert Account](https://stellar.expert/explorer/testnet/account/GBVE5ERRADTWE3SKYSCCMO6GLCJIGQ2VHUCE5RIIQUKIPTDHILJW2BQZ) |
| **Lock 50 XLM Escrow** (`createClaimableBalance`, Ledger `6248174`) | `b579ec4ffd639743daffc80895de2163243074ccdad5e57916b6ab5d0fde97b6` | [View Tx on Stellar Expert](https://stellar.expert/explorer/testnet/tx/b579ec4ffd639743daffc80895de2163243074ccdad5e57916b6ab5d0fde97b6) |
| **Claimable Balance ID** | `000000008eb37ad5c2b15631d4e149024bff9b3470832be60e2a81b49f860b1b945a86e7` | Created & claimed atomically |
| **Atomic Receipt + Claim** (`manageData` + `claimClaimableBalance`, Ledger `6248175`) | `752ef3134a4b745a6a8bc2974d19eddb5fcbb1957763d8d1988659efbefe983e` | [View Tx on Stellar Expert](https://stellar.expert/explorer/testnet/tx/752ef3134a4b745a6a8bc2974d19eddb5fcbb1957763d8d1988659efbefe983e) |
| **Anchored `manageData` Proof** | `orbit:esc_orbit_demo1` = `204d8e6b5d7e0bca21556c33e5e2da1525b822a2fd1eaec8008e7a82fbe0764a` | Stored on Contractor Account |

---

## Quick Start (1 Command)

**Prerequisites:** Node.js `>= 20` (tested on Node `v24.14.1`).

```bash
git clone https://github.com/tuananh810-fake/orbit-escrow.git
cd orbit-escrow
npm install
npm start
```

Open **`http://localhost:3000`** in your browser:
1. Click **Create & Fund Client + Contractor** (funds two fresh Stellar Testnet accounts via Friendbot).
2. Click **Lock XLM on Stellar Testnet** to submit a real `createClaimableBalance` transaction.
3. Click **Verify Deliverable & Atomically Claim** (optionally paste a `GEMINI_API_KEY` for AI auditing, or leave blank for deterministic rubric verification) to anchor the SHA-256 receipt via `manageData` and settle the XLM in one atomic transaction.

---

## Automated Tests & CLI Proof

```bash
# 1. Fast offline unit tests (4/4 passing in <200ms)
npm test

# 2. Live end-to-end Stellar Testnet integration test (Friendbot -> ClaimableBalance -> Atomic Claim)
npm run test:testnet

# 3. Headless CLI proof printing fresh Account IDs & Stellar Expert links
npm run demo:testnet
```

---

## REST API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service status, Horizon URL, and Gemini configuration flag |
| `GET` | `/api/state` | Current Testnet wallets (public keys & balances) and escrows |
| `POST` | `/api/wallets/setup` | Generate & fund fresh Client + Contractor accounts via Friendbot |
| `GET` | `/api/wallets/refresh` | Fetch live XLM balances and `manageData` entries from Horizon |
| `POST` | `/api/escrows` | Submit `createClaimableBalance` with relative time-lock refund predicate |
| `POST` | `/api/escrows/:id/verify-and-claim` | Audit deliverable + atomically anchor `manageData` receipt & claim XLM |
| `POST` | `/api/escrows/:id/refund` | Client reclaims expired balance after relative time-lock elapses |

---

## License

MIT — built for **Stellar Hacks: Full Orbit** (Dec 2026).
