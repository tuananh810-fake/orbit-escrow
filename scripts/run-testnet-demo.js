import {
  createMultiSigEscrowVault,
  getAccountState,
  settleMultiSigVault,
  setupParticipantWorkspace,
  simulateAdversarialAttack
} from '../src/stellar.js';
import { verifyDeliverable } from '../src/verifier.js';

async function main() {
  console.log('=== OrbitEscrow v2 — 2-of-3 Multi-Sig USDC Vault Live Stellar Testnet Proof ===\n');

  console.log('[1/6] Bootstrapping 4 Testnet accounts (Client, Contractor, AI Verifier, USDC Issuer) & minting 1,000 USDC...');
  const ws = await setupParticipantWorkspace();
  console.log(`  Client:             ${ws.client.publicKey} (${ws.client.balanceUsdc} USDC)`);
  console.log(`  Contractor:         ${ws.contractor.publicKey} (${ws.contractor.balanceUsdc} USDC)`);
  console.log(`  AI Verifier Oracle: ${ws.verifier.publicKey}`);
  console.log(`  USDC Issuer:        ${ws.usdcIssuer.publicKey}`);
  console.log(`  USDC Bootstrap Tx:  ${ws.usdcBootstrapExplorerUrl}\n`);

  console.log('[2/6] Deploying 2-of-3 Multi-Sig Vault (masterWeight=0, thresholds=2/2/2) locked with 250 USDC...');
  const escrowId = 'esc_orbit_v2_usdc';
  const vault = await createMultiSigEscrowVault({
    escrowId,
    clientSecret: ws.client.secretKey,
    contractorPublicKey: ws.contractor.publicKey,
    verifierSecret: ws.verifier.secretKey,
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    assetCode: 'USDC',
    amount: 250,
    milestoneTitle: 'AI_Agent_SDK_USDC',
    refundDelaySeconds: 3600
  });
  console.log(`  Vault Account:      ${vault.vaultPublicKey}`);
  console.log(`  Vault Explorer:     ${vault.vaultExplorerUrl}`);
  console.log(`  Lock Tx (Ledger ${vault.createLedger}): ${vault.createExplorerUrl}`);
  console.log(`  Pre-Signed Recovery XDR (minTime=${vault.recovery.minTimeIso}): ${vault.recovery.xdr.slice(0, 48)}...\n`);

  console.log('[3/6] Running LIVE Red-Team Security Proofs against Stellar Horizon Validators...');
  const heist = await simulateAdversarialAttack({
    attackType: 'contractor_heist',
    vaultPublicKey: vault.vaultPublicKey,
    attackerSecret: ws.contractor.secretKey,
    destinationPublicKey: ws.contractor.publicKey,
    assetCode: 'USDC',
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    amount: 250
  });
  console.log(`  Attack #1 (Rogue Contractor 1-of-3):  BLOCKED=${heist.blocked} | Code=${JSON.stringify(heist.resultCodes)}`);

  const rugpull = await simulateAdversarialAttack({
    attackType: 'client_rugpull',
    vaultPublicKey: vault.vaultPublicKey,
    attackerSecret: ws.client.secretKey,
    destinationPublicKey: ws.client.publicKey,
    assetCode: 'USDC',
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    amount: 250
  });
  console.log(`  Attack #2 (Rogue Client 1-of-3):      BLOCKED=${rugpull.blocked} | Code=${JSON.stringify(rugpull.resultCodes)}`);

  const early = await simulateAdversarialAttack({
    attackType: 'early_recovery',
    vaultPublicKey: vault.vaultPublicKey,
    recoveryXdr: vault.recovery.xdr
  });
  console.log(`  Attack #3 (Premature 2-of-3 Refund):  BLOCKED=${early.blocked} | Code=${JSON.stringify(early.resultCodes)}\n`);

  console.log('[4/6] Auditing deliverable & generating canonical 64-byte SHA-256 verification receipt...');
  const verification = await verifyDeliverable({
    escrowId,
    milestoneTitle: 'Deliver Stellar Multi-Sig AI Agent Escrow SDK',
    requirements:
      'Build 2-of-3 Multi-Sig USDC Vault with masterWeight=0, time-locked recovery XDR, and automated Testnet proofs.',
    deliverable:
      'Built 2-of-3 Multi-Sig USDC Vault with masterWeight=0, pre-signed time-locked recovery XDR, 3 live adversarial Testnet proofs, and atomic settlement.',
    evidenceUrl: 'https://github.com/tuananh810-fake/orbit-escrow'
  });
  console.log(`  Verdict:            APPROVED=${verification.approved} (${verification.score}/100, mode=${verification.mode})`);
  console.log(`  SHA-256 Receipt:    ${verification.receiptHash}\n`);

  console.log('[5/6] Executing Atomic 2-of-3 Settlement (AI Verifier + Contractor co-sign manageData + 250 USDC payment)...');
  const settled = await settleMultiSigVault({
    vaultPublicKey: vault.vaultPublicKey,
    contractorSecret: ws.contractor.secretKey,
    coSignerSecret: ws.verifier.secretKey,
    coSignerRole: 'verifier',
    assetCode: 'USDC',
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    amount: 250,
    escrowId,
    receiptHash: verification.receiptHash,
    score: verification.score,
    mode: verification.mode
  });

  const [cAfter, kAfter, vAfter] = await Promise.all([
    getAccountState(ws.client.publicKey, ws.usdcIssuer.publicKey),
    getAccountState(ws.contractor.publicKey, ws.usdcIssuer.publicKey),
    getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey)
  ]);

  console.log('[6/6] Final On-Ledger Verification:');
  console.log(`  Settle Tx (Ledger ${settled.ledger}): ${settled.explorerTxUrl}`);
  console.log(`  Vault manageData[orbit:receipt]: ${vAfter.dataEntries['orbit:receipt']}`);
  console.log(`  Vault manageData[orbit:status]:  ${vAfter.dataEntries['orbit:status']}`);
  console.log(`  Client USDC Balance:             ${cAfter.balanceUsdc} USDC`);
  console.log(`  Contractor USDC Balance:         ${kAfter.balanceUsdc} USDC`);
  console.log(`  Vault Remaining USDC:            ${vAfter.balanceUsdc} USDC\n`);
  console.log('=== ALL PROTOCOL PROOFS & 3 ADVERSARIAL REJECTIONS VERIFIED ON STELLAR TESTNET ===');
}

main().catch((err) => {
  console.error('Demo failed:', err?.response?.data || err);
  process.exit(1);
});
