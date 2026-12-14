import {
  anchorReceiptAndClaim,
  createAndFundAccount,
  createMilestoneEscrow,
  getAccountState
} from '../src/stellar.js';
import { verifyDeliverable } from '../src/verifier.js';

async function main() {
  console.log('=== OrbitEscrow Live Stellar Testnet End-to-End Proof ===\n');

  console.log('[1/4] Creating & funding Client and Contractor accounts via Stellar Friendbot...');
  const [client, contractor] = await Promise.all([
    createAndFundAccount('client'),
    createAndFundAccount('contractor')
  ]);
  console.log(`  Client Account:     ${client.publicKey} (${client.balanceXlm} XLM)`);
  console.log(`  Client Explorer:    ${client.explorerAccountUrl}`);
  console.log(`  Contractor Account: ${contractor.publicKey} (${contractor.balanceXlm} XLM)`);
  console.log(`  Contractor Explorer:${contractor.explorerAccountUrl}\n`);

  console.log('[2/4] Locking 50 XLM into a time-locked Stellar Claimable Balance...');
  const escrowId = 'esc_orbit_demo1';
  const created = await createMilestoneEscrow({
    clientSecret: client.secretKey,
    contractorPublicKey: contractor.publicKey,
    amountXlm: 50,
    milestoneTitle: 'AI_Agent_SDK_Milestone',
    clawbackDelaySeconds: 3600
  });
  console.log(`  Create Tx Hash:     ${created.txHash}`);
  console.log(`  Ledger:             ${created.ledger}`);
  console.log(`  Claimable Balance:  ${created.balanceId}`);
  console.log(`  Stellar Expert:     ${created.explorerTxUrl}\n`);

  console.log('[3/4] Running Deliverable Verifier & generating SHA-256 on-ledger receipt...');
  const verification = await verifyDeliverable({
    escrowId,
    milestoneTitle: 'Deliver Stellar Agent Payment SDK & Testnet Proof',
    requirements:
      'Implement programmable Claimable Balance escrow, automated unit tests, and live Stellar Testnet verification.',
    deliverable:
      'Implemented programmable Claimable Balance escrow with relative time-lock refund predicate, automated Node.js unit and Testnet integration tests, and live Stellar Testnet verification.',
    evidenceUrl: 'https://github.com/tuananh810-fake/orbit-escrow'
  });
  console.log(`  Approved:           ${verification.approved} (${verification.score}/100, mode=${verification.mode})`);
  console.log(`  SHA-256 Receipt:    ${verification.receiptHash}\n`);

  console.log('[4/4] Atomically anchoring receipt (manageData) + claiming 50 XLM (claimClaimableBalance)...');
  const claimed = await anchorReceiptAndClaim({
    contractorSecret: contractor.secretKey,
    balanceId: created.balanceId,
    escrowId,
    receiptHash: verification.receiptHash
  });
  const [clientAfter, contractorAfter] = await Promise.all([
    getAccountState(client.publicKey),
    getAccountState(contractor.publicKey)
  ]);

  console.log(`  Claim Tx Hash:      ${claimed.txHash}`);
  console.log(`  Ledger:             ${claimed.ledger}`);
  console.log(`  manageData Key:     ${claimed.manageDataKey}`);
  console.log(`  On-Ledger Value:    ${contractorAfter.dataEntries[claimed.manageDataKey]}`);
  console.log(`  Stellar Expert:     ${claimed.explorerTxUrl}`);
  console.log(`  Client Final XLM:   ${clientAfter.balanceXlm} XLM`);
  console.log(`  Contractor Final:   ${contractorAfter.balanceXlm} XLM\n`);
  console.log('=== ALL 3 LIVE STELLAR TESTNET TRANSACTIONS VERIFIED ===');
}

main().catch((err) => {
  console.error('Demo failed:', err);
  process.exit(1);
});
