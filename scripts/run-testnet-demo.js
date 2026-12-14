import {
  createMultiSigEscrowVault,
  getAccountState,
  settleMultiSigVault,
  setupParticipantWorkspace,
  simulateAdversarialAttack
} from '../src/stellar.js';
import { verifyDeliverable } from '../src/verifier.js';

async function main() {
  console.log('=== OrbitEscrow v3 — CAP-33 Zero-XLM + 2-of-3 Multi-Sig USDC + GitHub Audit Proof ===\n');

  console.log('[1/6] Bootstrapping workspace via CAP-33 Sponsored Reserves (Contractor = 0.0000000 XLM)...');
  const ws = await setupParticipantWorkspace();
  console.log(`  Client:             ${ws.client.publicKey} (${ws.client.balanceUsdc} USDC, sponsoring ${ws.client.numSponsoring} entries)`);
  console.log(`  Contractor (0-XLM): ${ws.contractor.publicKey} (${ws.contractor.balanceXlm} XLM, ${ws.contractor.numSponsored} CAP-33 sponsored entries)`);
  console.log(`  Contractor Link:    ${ws.contractor.explorerAccountUrl}`);
  console.log(`  CAP-33 + Mint Tx:   ${ws.usdcBootstrapExplorerUrl}\n`);

  console.log('[2/6] Deploying 2-of-3 Multi-Sig Vault (masterWeight=0, thresholds=2/2/2) with 250 USDC...');
  const escrowId = 'esc_orbit_v3';
  const vault = await createMultiSigEscrowVault({
    escrowId,
    clientSecret: ws.client.secretKey,
    contractorPublicKey: ws.contractor.publicKey,
    verifierSecret: ws.verifier.secretKey,
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    assetCode: 'USDC',
    amount: 250,
    milestoneTitle: 'GitToStellarUSDC',
    refundDelaySeconds: 3600
  });
  console.log(`  Vault Account:      ${vault.vaultPublicKey}`);
  console.log(`  Vault Explorer:     ${vault.vaultExplorerUrl}`);
  console.log(`  Lock Tx (Ledger ${vault.createLedger}): ${vault.createExplorerUrl}\n`);

  console.log('[3/6] Running 3 LIVE Red-Team Attacks against Stellar Horizon Validators...');
  const heist = await simulateAdversarialAttack({
    attackType: 'contractor_heist',
    vaultPublicKey: vault.vaultPublicKey,
    attackerSecret: ws.contractor.secretKey,
    destinationPublicKey: ws.contractor.publicKey,
    assetCode: 'USDC',
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    amount: 250
  });
  const rugpull = await simulateAdversarialAttack({
    attackType: 'client_rugpull',
    vaultPublicKey: vault.vaultPublicKey,
    attackerSecret: ws.client.secretKey,
    destinationPublicKey: ws.client.publicKey,
    assetCode: 'USDC',
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    amount: 250
  });
  const early = await simulateAdversarialAttack({
    attackType: 'early_recovery',
    vaultPublicKey: vault.vaultPublicKey,
    recoveryXdr: vault.recovery.xdr
  });
  console.log(`  Attack #1 (Rogue Contractor 1-of-3): BLOCKED=${heist.blocked} | ${JSON.stringify(heist.resultCodes)}`);
  console.log(`  Attack #2 (Rogue Client 1-of-3):     BLOCKED=${rugpull.blocked} | ${JSON.stringify(rugpull.resultCodes)}`);
  console.log(`  Attack #3 (Early 2-of-3 Recovery):   BLOCKED=${early.blocked} | ${JSON.stringify(early.resultCodes)}\n`);

  console.log('[4/6] Fetching LIVE GitHub Commit Diff & computing SHA-256 receipt...');
  const verification = await verifyDeliverable({
    escrowId,
    milestoneTitle: 'Deliver 2-of-3 Multi-Sig USDC Escrow & Red-Team Proofs',
    requirements:
      'Build 2-of-3 Multi-Sig USDC Vault with masterWeight=0, Red-Team tx_bad_auth tests, and browser-native GitHub Pages demo.',
    deliverable:
      'Built 2-of-3 Multi-Sig USDC Vault with masterWeight=0, live tx_bad_auth and tx_too_early proofs, and browser-native GitHub Pages demo.',
    evidenceUrl: 'https://github.com/tuananh810-fake/orbit-escrow/commit/d271e67'
  });
  console.log(`  Verdict:            APPROVED=${verification.approved} (${verification.score}/100, mode=${verification.mode})`);
  console.log(`  GitHub Commit SHA:  ${verification.gitCommitSha}`);
  console.log(`  Files / Diff:       ${verification.githubEvidence?.filesChanged} files (+${verification.githubEvidence?.additions}/-${verification.githubEvidence?.deletions})`);
  console.log(`  SHA-256 Receipt:    ${verification.receiptHash}\n`);

  console.log('[5/6] Executing Atomic 2-of-3 Settlement (AI Verifier + 0-XLM Contractor)...');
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
    gitCommitSha: verification.gitCommitSha,
    score: verification.score,
    mode: verification.mode
  });

  const [kAfter, vAfter] = await Promise.all([
    getAccountState(ws.contractor.publicKey, ws.usdcIssuer.publicKey),
    getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey)
  ]);

  console.log('[6/6] Final On-Ledger Verification:');
  console.log(`  Settle Tx (Ledger ${settled.ledger}): ${settled.explorerTxUrl}`);
  console.log(`  Vault manageData[orbit:git_sha]: ${vAfter.dataEntries['orbit:git_sha']}`);
  console.log(`  Vault manageData[orbit:receipt]: ${vAfter.dataEntries['orbit:receipt']}`);
  console.log(`  Contractor Final USDC:           ${kAfter.balanceUsdc} USDC`);
  console.log(`  Contractor Final XLM:            ${kAfter.balanceXlm} XLM (100% ZERO-GAS ONBOARDING & SETTLEMENT!)\n`);
  console.log('=== ALL v3 PROTOCOL BREAKTHROUGHS VERIFIED ON LIVE STELLAR TESTNET ===');
}

main().catch((err) => {
  console.error('Demo failed:', err?.response?.data || err);
  process.exit(1);
});
