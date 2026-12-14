import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMultiSigEscrowVault,
  getAccountState,
  settleMultiSigVault,
  setupParticipantWorkspace,
  simulateAdversarialAttack
} from '../src/stellar.js';
import { verifyDeliverable } from '../src/verifier.js';

test('LIVE STELLAR TESTNET SECURITY & LIFECYCLE: 2-of-3 USDC Vault blocks 3 attacks (tx_bad_auth / tx_too_early) and settles atomically', async () => {
  // 1. Bootstrap 4 live Testnet accounts + mint 1,000 Testnet USDC
  const ws = await setupParticipantWorkspace();
  assert.equal(Number(ws.client.balanceUsdc), 1000);
  assert.equal(Number(ws.contractor.balanceUsdc), 0);

  // 2. Lock 150 USDC into a 2-of-3 Multi-Sig Vault (masterWeight=0, thresholds=2/2/2)
  const escrowId = 'esc_sec_ci';
  const vault = await createMultiSigEscrowVault({
    escrowId,
    clientSecret: ws.client.secretKey,
    contractorPublicKey: ws.contractor.publicKey,
    verifierSecret: ws.verifier.secretKey,
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    assetCode: 'USDC',
    amount: 150,
    milestoneTitle: 'MultiSigAudit',
    refundDelaySeconds: 3600
  });

  // Verify on-ledger protocol quorum configuration
  const vaultStateBefore = await getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey);
  assert.equal(vaultStateBefore.thresholds.low_threshold, 2);
  assert.equal(vaultStateBefore.thresholds.med_threshold, 2);
  assert.equal(vaultStateBefore.thresholds.high_threshold, 2);
  const masterSigner = vaultStateBefore.signers.find((s) => s.key === vault.vaultPublicKey);
  assert.equal(masterSigner.weight, 0, 'Vault master key MUST be permanently neutralized (weight=0)');
  assert.equal(Number(vaultStateBefore.balanceUsdc), 150);

  // 3. ADVERSARIAL PROOF #1: Rogue Contractor tries to steal 150 USDC without AI Verifier -> MUST FAIL tx_bad_auth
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
  assert.equal(heist.verified, true, `Expected tx_bad_auth, got ${JSON.stringify(heist.resultCodes)}`);

  // 4. ADVERSARIAL PROOF #2: Rogue Client tries to rug-pull 150 USDC unilaterally -> MUST FAIL tx_bad_auth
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
  assert.equal(rugpull.verified, true, `Expected tx_bad_auth, got ${JSON.stringify(rugpull.resultCodes)}`);

  // 5. ADVERSARIAL PROOF #3: Client submits pre-signed 2-of-3 recovery XDR before minTime -> MUST FAIL tx_too_early
  const earlyRecover = await simulateAdversarialAttack({
    attackType: 'early_recovery',
    vaultPublicKey: vault.vaultPublicKey,
    recoveryXdr: vault.recovery.xdr
  });
  assert.equal(earlyRecover.blocked, true);
  assert.equal(earlyRecover.verified, true, `Expected tx_too_early, got ${JSON.stringify(earlyRecover.resultCodes)}`);

  // 6. Deliverable audit passes -> AI Verifier + Contractor co-sign 2-of-3 Atomic Settlement
  const verification = await verifyDeliverable({
    escrowId,
    milestoneTitle: 'Build Stellar Webhook Indexer',
    requirements: 'Implement Horizon listener, USDC trustline verification, and unit tests',
    deliverable:
      'Implemented Horizon listener, USDC trustline verification, and automated unit tests verified on Stellar Testnet.',
    evidenceUrl: 'https://github.com/tuananh810-fake/orbit-escrow'
  });
  assert.equal(verification.approved, true);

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
    score: verification.score,
    mode: verification.mode
  });
  assert.equal(settled.txHash.length, 64);

  // 7. Verify final on-ledger state: Contractor received 150 USDC & Vault permanently stores SHA-256 receipt
  const [contractorAfter, vaultAfter] = await Promise.all([
    getAccountState(ws.contractor.publicKey, ws.usdcIssuer.publicKey),
    getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey)
  ]);
  assert.equal(Number(contractorAfter.balanceUsdc), 150);
  assert.equal(Number(vaultAfter.balanceUsdc), 0);
  assert.equal(vaultAfter.dataEntries['orbit:receipt'], verification.receiptHash);
});
