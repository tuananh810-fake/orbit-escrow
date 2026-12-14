# OrbitEscrow v3

**Zero-XLM Freelancer Onboarding (CAP-33) + 2-of-3 Multi-Sig USDC Escrow + Live GitHub Commit Auditing + MCP Server on Stellar.**

- **Live Zero-Install Interactive Demo (runs real CAP-33 & 2-of-3 Stellar Testnet txs in your browser):** https://tuananh810-fake.github.io/orbit-escrow/
- **CAP-33 Zero-XLM Contractor Proof (`0.0000000 XLM` · `250.00 USDC` Settled!):** https://stellar.expert/explorer/testnet/account/GAAIOD7EGKOPQEYZAL6KIVMMUT67SX7WVUFAEW6TYKCIAZE3URVXHMZJ
- **Verified 2-of-3 Multi-Sig Vault (`masterWeight=0`, `thresholds=2/2/2`):** https://stellar.expert/explorer/testnet/account/GCW5LW72Z33OQ3I2V6DQKXXAUTIPV7LIRSDCQSYKYJYZTVQHQXCU3UNZ
- **Atomic 2-of-3 Settlement + GitHub SHA Proof (Ledger `#6248666`):** https://stellar.expert/explorer/testnet/tx/aaa0ddbce7a0f00d9470fe2abf4f1615910121804397b6d712da7aa4af534387

### Interface Overview (Mercury / Linear App-Shell)

![OrbitEscrow v3 Escrow Flow — CAP-33 Zero-XLM USDC Settlement](./docs/assets/orbit-escrow-live.png)

![OrbitEscrow v3 Cryptographic Security Lab — Live Horizon Attack Proofs](./docs/assets/orbit-escrow-security.png)

---

## Why OrbitEscrow v3 Breaks Through

Cross-border freelancers and autonomous AI coding agents face **three unsolved friction points** today:
1. **Legacy Rail Tax:** Upwork (10%) / Fiverr (20%) + SWIFT wire deductions (\$30) eat **\$45–\$80 per milestone** and take 3–5 business days.
2. **Crypto Cold-Start Barrier:** On Stellar, brand-new freelancers cannot even open an account or USDC trustline without buying XLM first.
3. **Unverifiable & Fragile Escrows:** Custodial platforms hold user funds; naive escrows allow unilateral claims or lack real cryptographic proof linking shipped code to payout.

**OrbitEscrow v3 eliminates all three natively at Stellar Protocol Layer 1** (zero smart-contract attack surface, single runtime dependency `@stellar/stellar-sdk`):

1. **CAP-33 Zero-XLM Freelancer Onboarding (`beginSponsoringFutureReserves`):** Client atomically sponsors the Contractor's Stellar account (`startingBalance = "0"`) and `USDC` trustline. Because the Escrow Vault pays settlement fees, the **Contractor starts at `0.0000000 XLM`, signs 2-of-3 settlement, and receives `250.00 USDC` while still holding `0.0000000 XLM` (100% gasless UX)!**
2. **Isolated 2-of-3 Multi-Sig Vault per Milestone (`masterWeight = 0`):** Every milestone deploys a dedicated Stellar Vault with 3 independent signers (**Client [1]**, **Contractor [1]**, **AI Verifier Oracle [1]**), `low/med/highThreshold = 2`, and the Vault master key permanently burned (`masterWeight = 0`).
3. **Live GitHub Commit / PR Diff Auditing → On-Chain Proof:** Accepts any public GitHub Commit, Pull Request, or Repo URL, inspects real files/additions/deletions/tests live via the GitHub REST API (evaluated by Gemini 2.5 Flash BYOK or deterministic rubric), and atomically anchors BOTH **`manageData["orbit:git_sha"]`** and **`manageData["orbit:receipt"]` (SHA-256)** on the Vault alongside the USDC payout.
4. **Non-Custodial Liveness & Zero Oracle Lock-In:** Pre-signs a time-locked `2-of-3` Recovery XDR (`minTime`, decodable directly in Stellar Laboratory) so Client can recover funds after deadline even if the server disappears; and Client + Contractor (`2-of-3`) can always execute a mutual fast-track release without the AI Oracle.
5. **Native Model Context Protocol (`MCP`) Server for AI Agents (`npm run mcp`):** Exposes 5 stdio JSON-RPC 2.0 tools so Claude Desktop, Cursor, or autonomous coding agents can hire peers, lock USDC in Stellar Vaults, verify GitHub diffs, and settle payouts programmatically.

---

## Cryptographic Security Model (Live-Proven Against Stellar Validators)

Runnable via `npm run test:testnet` OR interactively inside the **Security Lab** view:

| Threat Scenario | Attacker Action | Stellar L1 Enforcement | Live Verified Horizon Error |
| :--- | :--- | :--- | :--- |
| **Rogue Contractor Heist** | Contractor signs payout alone (`1-of-3`), bypassing audit | `medThreshold = 2`, `masterWeight = 0` | `{"transaction":"tx_bad_auth"}` |
| **Rogue Client Rug-Pull** | Client attempts unilateral refund (`1-of-3`) mid-milestone | `medThreshold = 2`, `masterWeight = 0` | `{"transaction":"tx_bad_auth"}` |
| **Premature Time-Lock Recovery** | Client broadcasts pre-signed `2-of-3` Recovery XDR before `minTime` | Ledger `timeBounds.minTime` check | `{"transaction":"tx_too_early"}` |
| **Oracle Downtime / Censorship** | AI Verifier server disappears forever | Client + Contractor (`2-of-3`) mutual release OR post-`minTime` Recovery XDR | Zero single-point-of-failure |

---

## Architecture

```mermaid
flowchart LR
    C["Client (Weight 1)"] -->|"1. CAP-33 Sponsor 0-XLM Contractor\n+ Mint Testnet USDC"| K["0-XLM Contractor / AI Agent\n(Weight 1 · 0.0000000 XLM)"]
    C -->|"2. Deploy Vault + Lock USDC\nsetOptions(master=0, thresh=2)"| VLT["Isolated 2-of-3 Stellar Vault\n(Master Key Burned = 0)"]
    VLT -.->|"Pre-Signed minTime XDR\n(tx_too_early before deadline)"| REC["Non-Custodial Recovery\n(Stellar Lab Decodable)"]
    K -->|"3. Submit GitHub Commit/PR URL"| GH["Live GitHub API Diff Inspector\n+ AI / Rubric Verifier (Weight 1)"]
    GH -->|"4. Co-Sign 2-of-3 Atomic Tx\nmanageData(git_sha + receipt) + USDC"| VLT
    VLT -->|"5. ~5s Finality · 0 XLM Gas Paid"| K
```

---

## Live Verifiable Stellar Testnet Proof (v3)

Executed live via `npm run demo:testnet` — every single artifact is publicly inspectable on Stellar Expert:

| Proof Artifact | On-Ledger ID / Result | Stellar Expert Link |
| :--- | :--- | :--- |
| **0-XLM CAP-33 Contractor Account** | `GAAIOD7EGKOPQEYZAL6KIVMMUT67SX7WVUFAEW6TYKCIAZE3URVXHMZJ` (`0.0000000 XLM` · `250.00 USDC` · `3` sponsored entries) | [Verify 0-XLM + 250 USDC ↗](https://stellar.expert/explorer/testnet/account/GAAIOD7EGKOPQEYZAL6KIVMMUT67SX7WVUFAEW6TYKCIAZE3URVXHMZJ) |
| **CAP-33 Sponsor + 1,000 USDC Mint Tx** | `3816d789be913729d63db538d6b6c21ddd69e1ac42aba62c846d4ec39331fc35` | [Inspect CAP-33 Tx ↗](https://stellar.expert/explorer/testnet/tx/3816d789be913729d63db538d6b6c21ddd69e1ac42aba62c846d4ec39331fc35) |
| **2-of-3 Multi-Sig Vault (`masterWeight=0`)** | `GCW5LW72Z33OQ3I2V6DQKXXAUTIPV7LIRSDCQSYKYJYZTVQHQXCU3UNZ` | [Inspect Signers & manageData ↗](https://stellar.expert/explorer/testnet/account/GCW5LW72Z33OQ3I2V6DQKXXAUTIPV7LIRSDCQSYKYJYZTVQHQXCU3UNZ) |
| **Lock 250 USDC + Burn Master Key (Ledger `#6248664`)** | `099493a82d5765fbb49245a52e0784fe9b2ba3bedbf42dd1a2d36bcf6f2cc3ad` | [View Lock & Quorum Tx ↗](https://stellar.expert/explorer/testnet/tx/099493a82d5765fbb49245a52e0784fe9b2ba3bedbf42dd1a2d36bcf6f2cc3ad) |
| **3 Live Red-Team Horizon Rejections** | `contractor_heist` (`tx_bad_auth`) · `client_rugpull` (`tx_bad_auth`) · `early_recovery` (`tx_too_early`) | Verified Live on Horizon Testnet |
| **Atomic 2-of-3 Settlement + GitHub SHA (Ledger `#6248666`)** | `aaa0ddbce7a0f00d9470fe2abf4f1615910121804397b6d712da7aa4af534387` (`orbit:git_sha=d271e67...`, `14 files, +3667/-632`) | [View Settlement Tx ↗](https://stellar.expert/explorer/testnet/tx/aaa0ddbce7a0f00d9470fe2abf4f1615910121804397b6d712da7aa4af534387) |

---

## Quick Start (Zero-Install Browser Demo, Local App, or MCP Agent Server)

### Option A — Instant Browser Demo (Zero Install)
Open **https://tuananh810-fake.github.io/orbit-escrow/** and click **`Run Guided Live Demo`** (top right) to watch all 4 real Stellar Testnet stages execute live in ~25 seconds—or walk step-by-step through `Escrow Flow`, `Security Lab`, and `Ledger & MCP`.

### Option B — Local Node.js App & Full Automated Test Suite (`12/12 PASS`)
```bash
git clone https://github.com/tuananh810-fake/orbit-escrow.git
cd orbit-escrow
npm install

# 1. Fast offline verifier, GitHub URL parser, MCP & HTTP tests (10/10 passing in <2s)
npm test

# 2. Live Stellar Testnet protocol suite (2/2 passing):
#    - Test 1: CAP-33 0-XLM + 2-of-3 Vault + 3 Red-Team Blocks + Live GitHub Diff + Settlement
#    - Test 2: Live Non-Custodial Recovery XDR (tx_too_early -> succeeds after minTime expiry!)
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
Exposes 5 tools: `stellar_bootstrap_workspace`, `stellar_deploy_escrow_vault`, `stellar_run_redteam_attack`, `stellar_audit_github_and_settle`, `stellar_get_vault_state`.

---

## License

MIT — built for **Stellar Hacks: Full Orbit** (Dec 2026).
