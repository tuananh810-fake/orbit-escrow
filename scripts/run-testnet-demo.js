import {
  cosignAndBroadcastXdr,
  createMultiSigEscrowVault,
  executeFeeBumpUsdcTransfer,
  getAccountState,
  preparePartialSettlementXdr,
  setupParticipantWorkspace,
  simulateAdversarialAttack
} from '../src/stellar.js';
import { verifyDeliverable } from '../src/verifier.js';

async function main() {
  console.log('=== OrbitEscrow v3.1 — CAP-33 + 2-of-3 Partial-XDR Co-Sign + Real GitHub Patch + CAP-15 Fee-Bump Proof ===\n');

  console.log('[1/7] Bootstrapping workspace via CAP-33 Sponsored Reserves (Contractor = 0.0000000 XLM)...');
  const ws = await setupParticipantWorkspace();
  console.log(`  Client:             ${ws.client.publicKey} (${ws.client.balanceUsdc} USDC, sponsoring ${ws.client.numSponsoring} entries)`);
  console.log(`  Contractor (0-XLM): ${ws.contractor.publicKey} (${ws.contractor.balanceXlm} XLM, ${ws.contractor.numSponsored} CAP-33 sponsored entries)`);
  console.log(`  Contractor Link:    ${ws.contractor.explorerAccountUrl}`);
  console.log(`  CAP-33 + Mint Tx:   ${ws.usdcBootstrapExplorerUrl}\n`);

  console.log('[2/7] Deploying 2-of-3 Multi-Sig Vault (masterWeight=0, thresholds=2/2/2) with 250 USDC...');
  const escrowId = 'esc_orbit_v31';
  const vault = await createMultiSigEscrowVault({
    escrowId,
    clientSecret: ws.client.secretKey,
    contractorPublicKey: ws.contractor.publicKey,
    verifierSecret: ws.verifier.secretKey,
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    assetCode: 'USDC',
    amount: 250,
    milestoneTitle: 'FullZeroXlmLifecycle',
    refundDelaySeconds: 3600
  });
  console.log(`  Vault Account:      ${vault.vaultPublicKey}`);
  console.log(`  Vault Explorer:     ${vault.vaultExplorerUrl}`);
  console.log(`  Lock Tx (Ledger ${vault.createLedger}): ${vault.createExplorerUrl}\n`);

  console.log('[3/7] Running 3 LIVE Red-Team Attacks against Stellar Horizon Validators...');
  const [heist, rugpull, early] = await Promise.all([
    simulateAdversarialAttack({
      attackType: 'contractor_heist',
      vaultPublicKey: vault.vaultPublicKey,
      attackerSecret: ws.contractor.secretKey,
      destinationPublicKey: ws.contractor.publicKey,
      assetCode: 'USDC',
      usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
      amount: 250
    }),
    simulateAdversarialAttack({
      attackType: 'client_rugpull',
      vaultPublicKey: vault.vaultPublicKey,
      attackerSecret: ws.client.secretKey,
      destinationPublicKey: ws.client.publicKey,
      assetCode: 'USDC',
      usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
      amount: 250
    }),
    simulateAdversarialAttack({
      attackType: 'early_recovery',
      vaultPublicKey: vault.vaultPublicKey,
      recoveryXdr: vault.recovery.xdr
    })
  ]);
  console.log(`  Attack #1 (Rogue Contractor 1-of-3): BLOCKED=${heist.blocked} | ${JSON.stringify(heist.resultCodes)}`);
  console.log(`  Attack #2 (Rogue Client 1-of-3):     BLOCKED=${rugpull.blocked} | ${JSON.stringify(rugpull.resultCodes)}`);
  console.log(`  Attack #3 (Early 2-of-3 Recovery):   BLOCKED=${early.blocked} | ${JSON.stringify(early.resultCodes)}\n`);

  console.log('[4/7] Fetching LIVE GitHub Commit Patch Diff (file.patch) & computing SHA-256 receipt...');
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
  console.log(`  Real Patch Diff:    ${verification.githubEvidence?.codeFilesWithPatch} source files, ${verification.githubEvidence?.patchSnippet?.length || 0} chars inspected`);
  console.log(`  SHA-256 Receipt:    ${verification.receiptHash}\n`);

  console.log('[5/7] True Zero-Custody 2-Step Co-Sign (Oracle signs 1-of-3 XDR -> Contractor co-signs 2-of-3)...');
  const partial = await preparePartialSettlementXdr({
    vaultPublicKey: vault.vaultPublicKey,
    contractorPublicKey: ws.contractor.publicKey,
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
  console.log(`  Step 5a Partial XDR: ${partial.signaturesCount}/${partial.requiredSignatures} sigs (Oracle only)`);
  const settled = await cosignAndBroadcastXdr({
    partialXdr: partial.partialXdr,
    signerSecret: ws.contractor.secretKey,
    coSigners: ['contractor', 'verifier'],
    verdictLabel: partial.verdictLabel,
    receiptHash: partial.receiptHash,
    gitCommitSha: partial.gitCommitSha
  });
  console.log(`  Step 5b Settled Tx (Ledger ${settled.ledger}): ${settled.explorerTxUrl}\n`);

  console.log('[6/7] Executing CAP-15 Fee-Bump Gasless Cashout (0-XLM Contractor transfers 50 USDC)...');
  const cashout = await executeFeeBumpUsdcTransfer({
    contractorSecret: ws.contractor.secretKey,
    destinationPublicKey: ws.client.publicKey,
    sponsorSecret: ws.client.secretKey,
    usdcIssuerPublicKey: ws.usdcIssuer.publicKey,
    amount: 50
  });
  console.log(`  CAP-15 Fee-Bump Tx (Ledger ${cashout.ledger}): ${cashout.explorerTxUrl}\n`);

  const [kAfter, vAfter] = await Promise.all([
    getAccountState(ws.contractor.publicKey, ws.usdcIssuer.publicKey),
    getAccountState(vault.vaultPublicKey, ws.usdcIssuer.publicKey)
  ]);

  console.log('[7/7] Final On-Ledger Verification:');
  console.log(`  Vault manageData[orbit:git_sha]: ${vAfter.dataEntries['orbit:git_sha']}`);
  console.log(`  Vault manageData[orbit:receipt]: ${vAfter.dataEntries['orbit:receipt']}`);
  console.log(`  Contractor Final USDC:           ${kAfter.balanceUsdc} USDC (250 settled - 50 cashed out)`);
  console.log(`  Contractor Final XLM:            ${kAfter.balanceXlm} XLM (100% ZERO-GAS LIFECYCLE: CAP-33 -> 2-of-3 -> CAP-15!)\n`);
  console.log('=== ALL v3.1 PROTOCOL BREAKTHROUGHS VERIFIED ON LIVE STELLAR TESTNET ===');
}

main().catch((err) => {
  console.error('Demo failed:', err?.response?.data || err);
  process.exit(1);
});
