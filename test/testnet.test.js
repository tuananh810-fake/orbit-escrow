import test from 'node:test';
import assert from 'node:assert/strict';
import { Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import {
  createMultiSigEscrowVault,
  getAccountState,
  getServer,
  settleMultiSigVault,
  setupParticipantWorkspace,
  simulateAdversarialAttack
} from '../src/stellar.js';
import { verifyDeliverable } from '../src/verifier.js';

test('LIVE STELLAR TESTNET v3: CAP-33 0-XLM Contractor + 2-of-3 Vault + 3 Red-Team Blocks + Live GitHub Commit Audit + Atomic USDC Settlement', async () => {
  // 1. Bootstrap via CAP-33 Sponsored Reserves: Contractor starts with 0.0000000 XLM!
  const ws = await setupParticipantWorkspace();
  assert.equal(Number(ws.client.balanceUsdc), 1000);
  assert.equal(Number(ws.contractor.balanceXlm), 0, 'Contractor MUST start with 0.0000000 XLM (CAP-33 sponsored)');
  assert.ok(ws.contractor.numSponsored >= 2, 'Contractor account & USDC trustline MUST be CAP-33 sponsored');
  assert.equal(Number(ws.contractor.balanceUsdc), 0);

  // 2. Lock 150 USDC into an isolated 2-of-3 Multi-Sig Vault (masterWeight=0, thresholds=2/2/2)
  const escrowId = 'esc_v3_ci';
  const vault = await createMultiSigEscrowVault({
    escrowId,
    clientSecret: ws.client.secretKey,
    contractorPublicKey: ws.contractor.publicKey,
    verifierSecret: ws.verifier.secretKey,
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    assetCode: 'USDC',
    amount: 150,
    milestoneTitle: 'CAP33MultiSigAudit',
    refundDelaySeconds: 3600
  });

  const vaultBefore = await getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey);
  assert.equal(vaultBefore.thresholds.low_threshold, 2);
  assert.equal(vaultBefore.thresholds.med_threshold, 2);
  assert.equal(vaultBefore.thresholds.high_threshold, 2);
  assert.equal(vaultBefore.signers.find((s) => s.key === vault.vaultPublicKey).weight, 0);

  // 3. LIVE RED-TEAM PROOF #1: Rogue Contractor (1-of-3) -> tx_bad_auth
  const heist = await simulateAdversarialAttack({
    attackType: 'contractor_heist',
    vaultPublicKey: vault.vaultPublicKey,
    attackerSecret: ws.contractor.secretKey,
    destinationPublicKey: ws.contractor.publicKey,
    assetCode: 'USDC',
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    amount: 150
  });
  assert.equal(heist.blocked, true);
  assert.equal(heist.verified, true);

  // 4. LIVE RED-TEAM PROOF #2: Rogue Client (1-of-3) -> tx_bad_auth
  const rugpull = await simulateAdversarialAttack({
    attackType: 'client_rugpull',
    vaultPublicKey: vault.vaultPublicKey,
    attackerSecret: ws.client.secretKey,
    destinationPublicKey: ws.client.publicKey,
    assetCode: 'USDC',
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    amount: 150
  });
  assert.equal(rugpull.blocked, true);
  assert.equal(rugpull.verified, true);

  // 5. LIVE RED-TEAM PROOF #3: Premature Recovery XDR (< minTime) -> tx_too_early
  const early = await simulateAdversarialAttack({
    attackType: 'early_recovery',
    vaultPublicKey: vault.vaultPublicKey,
    recoveryXdr: vault.recovery.xdr
  });
  assert.equal(early.blocked, true);
  assert.equal(early.verified, true);

  // 6. Live GitHub Commit Diff Audit + SHA-256 Receipt
  const verification = await verifyDeliverable({
    escrowId,
    milestoneTitle: 'Build 2-of-3 Multi-Sig USDC Vault & Testnet Proofs',
    requirements: 'Implement Multi-Sig USDC Vault, Red-Team tx_bad_auth tests, and GitHub Pages demo',
    deliverable:
      'Implemented 2-of-3 Multi-Sig USDC Vault with masterWeight=0, Red-Team tx_bad_auth proofs, and browser-native GitHub Pages demo.',
    evidenceUrl: 'https://github.com/tuananh810-fake/orbit-escrow/commit/d271e67'
  });
  assert.equal(verification.approved, true);
  assert.ok(verification.githubEvidence?.verified, 'Live GitHub commit diff should be verified');
  assert.ok(verification.gitCommitSha?.startsWith('d271e67'));

  // 7. Atomic 2-of-3 Settlement (AI Verifier + 0-XLM Contractor!)
  const settled = await settleMultiSigVault({
    vaultPublicKey: vault.vaultPublicKey,
    contractorSecret: ws.contractor.secretKey,
    coSignerSecret: ws.verifier.secretKey,
    coSignerRole: 'verifier',
    assetCode: 'USDC',
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    amount: 150,
    escrowId,
    receiptHash: verification.receiptHash,
    gitCommitSha: verification.gitCommitSha,
    score: verification.score,
    mode: verification.mode
  });
  assert.equal(settled.txHash.length, 64);

  // 8. Final On-Ledger Verification: Contractor received 150 USDC while STILL holding 0.0000000 XLM!
  const [contractorAfter, vaultAfter] = await Promise.all([
    getAccountState(ws.contractor.publicKey, ws.usdcIssuer.publicKey),
    getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey)
  ]);
  assert.equal(Number(contractorAfter.balanceUsdc), 150);
  assert.equal(Number(contractorAfter.balanceXlm), 0, 'Contractor paid ZERO XLM gas from onboarding to settlement!');
  assert.equal(vaultAfter.dataEntries['orbit:receipt'], verification.receiptHash);
  assert.equal(vaultAfter.dataEntries['orbit:git_sha'], verification.gitCommitSha);
});

test('LIVE STELLAR TESTNET RECOVERY: Pre-signed 2-of-3 Recovery XDR fails tx_too_early before minTime, then succeeds non-custodially after expiry', async () => {
  const ws = await setupParticipantWorkspace();

  // Short 10-second time-lock to prove real on-ledger recovery end-to-end
  const vault = await createMultiSigEscrowVault({
    escrowId: 'esc_recover_ci',
    clientSecret: ws.client.secretKey,
    contractorPublicKey: ws.contractor.publicKey,
    verifierSecret: ws.verifier.secretKey,
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    assetCode: 'USDC',
    amount: 75,
    milestoneTitle: 'RecoveryProof',
    refundDelaySeconds: 10
  });

  // 1. Before minTime -> Stellar validators MUST reject with tx_too_early
  const early = await simulateAdversarialAttack({
    attackType: 'early_recovery',
    vaultPublicKey: vault.vaultPublicKey,
    recoveryXdr: vault.recovery.xdr
  });
  assert.equal(early.blocked, true);
  assert.equal(early.verified, true, `Expected tx_too_early, got ${JSON.stringify(early.resultCodes)}`);

  // 2. Wait until ledger close time passes minTime (Stellar ledgers close every ~5s)
  const waitMs = Math.max(0, vault.recovery.minTimeUnix * 1000 - Date.now()) + 7000;
  await new Promise((resolve) => setTimeout(resolve, waitMs));

  // 3. Broadcast the EXACT SAME pre-signed XDR directly to Horizon (ZERO Contractor signature!)
  const server = getServer();
  const recoveryTx = TransactionBuilder.fromXDR(vault.recovery.xdr, Networks.TESTNET);
  const res = await server.submitTransaction(recoveryTx);
  assert.equal(res.hash.length, 64);

  // 4. Verify Client reclaimed 100% of 1,000 USDC and Vault recorded REFUNDED_TIMELOCK
  const [clientAfter, vaultAfter] = await Promise.all([
    getAccountState(ws.client.publicKey, ws.usdcIssuer.publicKey),
    getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey)
  ]);
  assert.equal(Number(clientAfter.balanceUsdc), 1000, 'Client should have reclaimed all 75 USDC');
  assert.equal(Number(vaultAfter.balanceUsdc), 0);
  assert.equal(vaultAfter.dataEntries['orbit:status'], 'REFUNDED_TIMELOCK');
});
