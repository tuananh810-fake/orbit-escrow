import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cosignAndBroadcastXdr,
  createMultiSigEscrowVault,
  executeFeeBumpUsdcTransfer,
  executeRecoveryXdr,
  getAccountState,
  preparePartialSettlementXdr,
  setupParticipantWorkspace,
  simulateAdversarialAttack,
  verifyVaultOnChain
} from '../src/stellar.js';
import { verifyDeliverable } from '../src/verifier.js';

test('LIVE STELLAR TESTNET v3.1: CAP-33 0-XLM + 2-of-3 Vault + 3 Red-Team Blocks + GitHub Patch Audit + 2-Step Partial XDR Co-Sign + CAP-15 Fee-Bump Cashout', async () => {
  // 1. Bootstrap via CAP-33 Sponsored Reserves: Contractor starts with 0.0000000 XLM!
  const ws = await setupParticipantWorkspace();
  assert.equal(Number(ws.client.balanceUsdc), 1000);
  assert.equal(Number(ws.contractor.balanceXlm), 0, 'Contractor MUST start with 0.0000000 XLM (CAP-33 sponsored)');
  assert.ok(ws.contractor.numSponsored >= 2, 'Contractor account & USDC trustline MUST be CAP-33 sponsored');
  assert.equal(Number(ws.contractor.balanceUsdc), 0);

  // 2. Lock 150 USDC into an isolated 2-of-3 Multi-Sig Vault (masterWeight=0, thresholds=2/2/2)
  const escrowId = 'esc_v31_ci';
  const vault = await createMultiSigEscrowVault({
    escrowId,
    clientSecret: ws.client.secretKey,
    contractorPublicKey: ws.contractor.publicKey,
    verifierSecret: ws.verifier.secretKey,
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    assetCode: 'USDC',
    amount: 150,
    milestoneTitle: 'CAP33CAP15Audit',
    refundDelaySeconds: 3600
  });

  const vaultBefore = await getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey);
  assert.equal(vaultBefore.thresholds.low_threshold, 2);
  assert.equal(vaultBefore.thresholds.med_threshold, 2);
  assert.equal(vaultBefore.thresholds.high_threshold, 2);
  assert.equal(vaultBefore.signers.find((s) => s.key === vault.vaultPublicKey).weight, 0);

  // 3. LIVE RED-TEAM PROOFS (3 attacks rejected on Stellar Horizon)
  const [heist, rugpull, early] = await Promise.all([
    simulateAdversarialAttack({
      attackType: 'contractor_heist',
      vaultPublicKey: vault.vaultPublicKey,
      attackerSecret: ws.contractor.secretKey,
      destinationPublicKey: ws.contractor.publicKey,
      assetCode: 'USDC',
      usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
      amount: 150
    }),
    simulateAdversarialAttack({
      attackType: 'client_rugpull',
      vaultPublicKey: vault.vaultPublicKey,
      attackerSecret: ws.client.secretKey,
      destinationPublicKey: ws.client.publicKey,
      assetCode: 'USDC',
      usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
      amount: 150
    }),
    simulateAdversarialAttack({
      attackType: 'early_recovery',
      vaultPublicKey: vault.vaultPublicKey,
      recoveryXdr: vault.recovery.xdr
    })
  ]);
  assert.equal(heist.verified, true);
  assert.equal(rugpull.verified, true);
  assert.equal(early.verified, true);

  // 4. Live GitHub Commit Patch Diff Audit + SHA-256 Receipt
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
  assert.ok(verification.githubEvidence?.hasRealCodeDiff, 'Real file.patch code diff MUST be extracted');
  assert.ok(verification.gitCommitSha?.startsWith('d271e67'));

  // 5. TRUE ZERO-CUSTODY 2-STEP CO-SIGN:
  //    Step 5a: AI Oracle signs ONLY 1-of-3 Partial XDR
  const partial = await preparePartialSettlementXdr({
    vaultPublicKey: vault.vaultPublicKey,
    contractorPublicKey: ws.contractor.publicKey,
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
  assert.equal(partial.signaturesCount, 1, 'Oracle MUST attach only 1 signature (cannot spend alone)');

  //    Step 5b: Contractor independently co-signs 1-of-3 XDR -> 2-of-3 & broadcasts
  const settled = await cosignAndBroadcastXdr({
    partialXdr: partial.partialXdr,
    signerSecret: ws.contractor.secretKey,
    coSigners: ['contractor', 'verifier'],
    verdictLabel: partial.verdictLabel,
    receiptHash: partial.receiptHash,
    gitCommitSha: partial.gitCommitSha
  });
  assert.equal(settled.txHash.length, 64);
  assert.equal(settled.signaturesCount, 2);

  // 6. CAP-15 FEE-BUMP GASLESS CASHOUT:
  //    0-XLM Contractor transfers 50 USDC back to Client while STILL holding 0.0000000 XLM!
  const cashout = await executeFeeBumpUsdcTransfer({
    contractorSecret: ws.contractor.secretKey,
    destinationPublicKey: ws.client.publicKey,
    sponsorSecret: ws.client.secretKey,
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    amount: 50
  });
  assert.equal(cashout.txHash.length, 64);

  // 7. Final On-Ledger Verification: Full Zero-XLM Lifecycle Proven!
  const [contractorAfter, clientAfter, vaultAfter] = await Promise.all([
    getAccountState(ws.contractor.publicKey, ws.usdcIssuer.publicKey),
    getAccountState(ws.client.publicKey, ws.usdcIssuer.publicKey),
    getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey)
  ]);
  assert.equal(Number(contractorAfter.balanceUsdc), 100, 'Contractor should hold 150 - 50 = 100 USDC');
  assert.equal(Number(contractorAfter.balanceXlm), 0, 'Contractor MUST STILL hold 0.0000000 XLM after CAP-33 + Settlement + CAP-15 Fee-Bump Cashout!');
  assert.equal(Number(clientAfter.balanceUsdc), 900, 'Client should hold 1000 - 150 + 50 = 900 USDC');
  assert.equal(vaultAfter.dataEntries['orbit:receipt'], verification.receiptHash);
  assert.equal(vaultAfter.dataEntries['orbit:git_sha'], verification.gitCommitSha);

  // 8. Independent Trustless On-Chain Vault Audit (zero reliance on local state.json)
  const onChainAudit = await verifyVaultOnChain(vault.vaultPublicKey, ws.usdcIssuer.publicKey);
  assert.equal(onChainAudit.verifiedTrustlessQuorum, true);
  assert.equal(onChainAudit.checks.masterKeyBurned, true);
  assert.equal(onChainAudit.checks.thresholdsAre2Of3, true);
  assert.equal(onChainAudit.checks.hasReceiptAnchor, true);
  assert.equal(onChainAudit.checks.hasGitShaAnchor, true);
});

test('LIVE STELLAR TESTNET RECOVERY: executeRecoveryXdr returns tx_too_early before minTime, then refunds 100% after expiry', async () => {
  const ws = await setupParticipantWorkspace();

  // Short 10-second time-lock to prove real on-ledger recovery end-to-end
  const vault = await createMultiSigEscrowVault({
    escrowId: 'esc_recover_v31',
    clientSecret: ws.client.secretKey,
    contractorPublicKey: ws.contractor.publicKey,
    verifierSecret: ws.verifier.secretKey,
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    assetCode: 'USDC',
    amount: 75,
    milestoneTitle: 'RecoveryProof',
    refundDelaySeconds: 10
  });

  // 1. Before minTime -> executeRecoveryXdr MUST return { recovered: false, errorCode: 'tx_too_early' }
  const tooEarly = await executeRecoveryXdr({ recoveryXdr: vault.recovery.xdr });
  assert.equal(tooEarly.recovered, false);
  assert.equal(tooEarly.errorCode, 'tx_too_early');

  // 2. Wait until ledger close time passes minTime (Stellar ledgers close every ~5s)
  const waitMs = Math.max(0, vault.recovery.minTimeUnix * 1000 - Date.now()) + 7000;
  await new Promise((resolve) => setTimeout(resolve, waitMs));

  // 3. Broadcast the EXACT SAME pre-signed XDR via executeRecoveryXdr (ZERO Contractor signature!)
  const rec = await executeRecoveryXdr({ recoveryXdr: vault.recovery.xdr });
  assert.equal(rec.recovered, true);
  assert.equal(rec.txHash.length, 64);

  // 4. Verify Client reclaimed 100% of 1,000 USDC and Vault recorded REFUNDED_TIMELOCK
  const [clientAfter, vaultAfter] = await Promise.all([
    getAccountState(ws.client.publicKey, ws.usdcIssuer.publicKey),
    getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey)
  ]);
  assert.equal(Number(clientAfter.balanceUsdc), 1000, 'Client should have reclaimed all 75 USDC');
  assert.equal(Number(vaultAfter.balanceUsdc), 0);
  assert.equal(vaultAfter.dataEntries['orbit:status'], 'REFUNDED_TIMELOCK');
});
