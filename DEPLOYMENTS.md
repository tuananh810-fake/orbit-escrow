# OrbitEscrow v3.3 — Verified Stellar Testnet Deployments & On-Chain Proofs

Every contract address, transaction hash, and explorer link below is live on **Stellar Testnet** and independently verifiable via Stellar Expert, Horizon (`https://horizon-testnet.stellar.org`), Soroban Protocol 30 RPC (`https://soroban-testnet.stellar.org`), or directly inside the [OrbitEscrow Live App](https://tuananh810-fake.github.io/orbit-escrow/#ledger).

---

## 1. Companion Soroban Protocol 30 Attestation Contract (`soroban-sdk 30.0.0`)

Source: [`contracts/orbit-attestation/src/lib.rs`](./contracts/orbit-attestation/src/lib.rs) · Machine-readable deployment receipt: [`contracts/orbit-attestation/testnet-deployment.json`](./contracts/orbit-attestation/testnet-deployment.json)

| Artifact | Verified Value | Explorer / Verification |
| :--- | :--- | :--- |
| **Network & RPC** | Stellar Testnet (Protocol 30) · `https://soroban-testnet.stellar.org` | Live read-only simulation via UI (`Verify Contract State Live`) & `GET /api/soroban/state` |
| **Contract ID** | `CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4` | [View Contract on Stellar Expert ↗](https://stellar.expert/explorer/testnet/contract/CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4) |
| **Compiled WASM** | `3,266` bytes · SHA-256 `32612d15a455a1d1820173ef44536126145a4290e3ca6ca985ff46dcbf8a79e2` | Deployed via [`scripts/deploy-soroban-testnet.mjs`](./scripts/deploy-soroban-testnet.mjs) |
| **WASM Upload TX** | `bd859179b3ac3709b18428d8cbae474347fb65c026e3dbb7b9d945eee17c2237` | [Inspect Upload TX ↗](https://stellar.expert/explorer/testnet/tx/bd859179b3ac3709b18428d8cbae474347fb65c026e3dbb7b9d945eee17c2237) |
| **Contract Deploy TX** | `e2b64881773a128111c884534f5d03edd05c7be63097c1f7f5afcc76ed0407e3` | [Inspect Deploy TX ↗](https://stellar.expert/explorer/testnet/tx/e2b64881773a128111c884534f5d03edd05c7be63097c1f7f5afcc76ed0407e3) |
| **Live `record_attestation()` TX** | `d996ea4a8bc8cf381ef4de43467f93a3062c2d6d767d23958ab5643537923377` (`escrow_id="orbit-v33-live-001"`, `score=98`, `git_sha="bc5e81c"`, `250.00 USDC`) | [Inspect Attestation TX ↗](https://stellar.expert/explorer/testnet/tx/d996ea4a8bc8cf381ef4de43467f93a3062c2d6d767d23958ab5643537923377) |
| **Verifier Oracle Account** | `GBCVMR77X7E6I34YN2VIDXJATWKA6OXIQTSDFMVQ2IEJZRA2KTMNKGPK` | [Inspect Account ↗](https://stellar.expert/explorer/testnet/account/GBCVMR77X7E6I34YN2VIDXJATWKA6OXIQTSDFMVQ2IEJZRA2KTMNKGPK) |

---

## 2. Stellar Layer-1 Zero-XLM Lifecycle Proofs (`CAP-33` + `2-of-3 Multi-Sig` + `CAP-15`)

| Lifecycle Stage | On-Ledger Account / Transaction Hash | Stellar Expert Link |
| :--- | :--- | :--- |
| **0-XLM CAP-33 + CAP-15 Contractor** | `GCQGCF3ZC7AFHWZZTPKUGZKAIW6DCHKH3RFCEQOQX5ELKT7JXLWBSU6T` (`0.0000000 XLM` · `200.00 USDC` remaining after 250 USDC settlement & 50 USDC gasless cashout) | [Verify 0-XLM Account ↗](https://stellar.expert/explorer/testnet/account/GCQGCF3ZC7AFHWZZTPKUGZKAIW6DCHKH3RFCEQOQX5ELKT7JXLWBSU6T) |
| **CAP-33 Sponsor + 1,000 USDC Mint** | `ef1e21201a1847f5518db0f9996c7cc733cf6bceee48daafd9dffebbf9a01c88` | [Inspect CAP-33 TX ↗](https://stellar.expert/explorer/testnet/tx/ef1e21201a1847f5518db0f9996c7cc733cf6bceee48daafd9dffebbf9a01c88) |
| **Isolated 2-of-3 Multi-Sig Vault** | `GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU` (`masterWeight=0`, `thresholds=2/2/2`, 3 weight-1 signers) | [Inspect Vault Signers & `manageData` ↗](https://stellar.expert/explorer/testnet/account/GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU) |
| **Vault Lock + Master Key Burn (Ledger `#6248995`)** | `5c718eebba16831723911ebc6e402fb9abe2620c504cd31e7e433fe952ba1420` | [View Lock TX ↗](https://stellar.expert/explorer/testnet/tx/5c718eebba16831723911ebc6e402fb9abe2620c504cd31e7e433fe952ba1420) |
| **2-Step Partial XDR Settlement (Ledger `#6248996`)** | `55dce4ae16cc14ae37f25d381eba9ded7fa9dda93691f4a97c791fdf25d0c6c2` (`orbit:git_sha=d271e67...`, `orbit:receipt` SHA-256) | [View Settlement TX ↗](https://stellar.expert/explorer/testnet/tx/55dce4ae16cc14ae37f25d381eba9ded7fa9dda93691f4a97c791fdf25d0c6c2) |
| **CAP-15 Fee-Bump Gasless Cashout (Ledger `#6248997`)** | `0454ab5d9b0fdca8d91b9cb64b3f22226e1015776bcf2b61c9065cb8e9f5be5d` (`50.00 USDC` sent while Contractor stayed at `0.0000000 XLM`) | [View Fee-Bump TX ↗](https://stellar.expert/explorer/testnet/tx/0454ab5d9b0fdca8d91b9cb64b3f22226e1015776bcf2b61c9065cb8e9f5be5d) |

---

## 3. Public Endpoints, Live Demo & Release Artifacts

- **Live Zero-Install App (GitHub Pages):** https://tuananh810-fake.github.io/orbit-escrow/
- **Instant Zero-Trust Horizon Vault Audit Link:** https://tuananh810-fake.github.io/orbit-escrow/?audit=GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU#ledger
- **90-Second 1080p Walkthrough Video (Same-Origin + Release v3.3.0):** https://github.com/tuananh810-fake/orbit-escrow/releases/download/v3.3.0/orbitescrow_v33_demo.mp4
- **DoraHacks BUIDL `#54444`:** https://dorahacks.io/build/54444

---

## 4. Independent CLI Verification

```bash
npm run check:docs    # 17/17 public/ <-> docs/ byte-identical parity
npm test              # 21/21 tests (incl. live Horizon Vault Audit, live Soroban RPC state, HTTP 402 x402, 9-tool MCP, BUIDL sync & <=350 LOC guard)
npm run test:testnet  # 2/2 live Stellar Testnet E2E protocol tests (CAP-33 -> 2-of-3 -> CAP-15 + live minTime recovery)
```
