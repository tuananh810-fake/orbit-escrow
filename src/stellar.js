/**
 * OrbitEscrow v3.3 — Modular Stellar Layer-1 & Soroban Protocol 30 Facade
 *
 * Re-exports focused <= 350 LOC submodules so all callers (`server.js`, `mcp-server.js`,
 * `src/x402.js`, CLI demo, and tests) keep a single stable import path:
 *  - `./horizon-audit.js`: Horizon/Soroban RPC config, account state, zero-trust vault & contract auditors
 *  - `./vault-tx.js`: CAP-33 0-XLM workspace bootstrap, 2-of-3 Multi-Sig Vault deploy, Red-Team attack proofs
 *  - `./feebump.js`: 2-step Partial XDR settlement, non-custodial Recovery XDR, CAP-15 Fee-Bump gasless cashout
 */
export {
  EXPLORER_BASE,
  FRIENDBOT_URL,
  HORIZON_URL,
  SOROBAN_CONTRACT_ID,
  SOROBAN_RPC_URL,
  VAULT_BASE_RESERVE_XLM,
  accountExplorerUrl,
  buildAsset,
  contractExplorerUrl,
  createAndFundAccount,
  getAccountState,
  getServer,
  querySorobanAttestationState,
  txExplorerUrl,
  verifyVaultOnChain
} from './horizon-audit.js';

export {
  createMultiSigEscrowVault,
  setupParticipantWorkspace,
  simulateAdversarialAttack
} from './vault-tx.js';

export {
  cosignAndBroadcastXdr,
  executeFeeBumpUsdcTransfer,
  executeRecoveryXdr,
  preparePartialSettlementXdr,
  settleMultiSigVault
} from './feebump.js';
