import test from 'node:test';
import assert from 'node:assert/strict';
import {
  anchorReceiptAndClaim,
  createAndFundAccount,
  createMilestoneEscrow,
  getAccountState
} from '../src/stellar.js';
import { verifyDeliverable } from '../src/verifier.js';

test('end-to-end Stellar Testnet lifecycle: Friendbot -> ClaimableBalance -> Verify -> Atomic manageData + Claim', async () => {
  const [client, contractor] = await Promise.all([
    createAndFundAccount('client'),
    createAndFundAccount('contractor')
  ]);

  assert.ok(Number(client.balanceXlm) >= 9999, 'Client should be funded via Friendbot');
  assert.ok(Number(contractor.balanceXlm) >= 9999, 'Contractor should be funded via Friendbot');

  const escrowAmount = 25;
  const created = await createMilestoneEscrow({
    clientSecret: client.secretKey,
    contractorPublicKey: contractor.publicKey,
    amountXlm: escrowAmount,
    milestoneTitle: 'TestnetIntegration',
    clawbackDelaySeconds: 3600
  });

  assert.ok(created.txHash && created.txHash.length === 64);
  assert.ok(created.balanceId);

  const verification = await verifyDeliverable({
    escrowId: 'esc_ci_01',
    milestoneTitle: 'Stellar Integration Test',
    requirements: 'Deploy Horizon escrow script with automated claimable balance tests',
    deliverable:
      'Deployed Horizon escrow script with automated claimable balance tests and verified on Stellar Testnet.',
    evidenceUrl: 'https://github.com/tuananh810-fake/orbit-escrow'
  });

  assert.equal(verification.approved, true);

  const claimed = await anchorReceiptAndClaim({
    contractorSecret: contractor.secretKey,
    balanceId: created.balanceId,
    escrowId: 'esc_ci_01',
    receiptHash: verification.receiptHash
  });

  assert.ok(claimed.txHash && claimed.txHash.length === 64);

  const contractorAfter = await getAccountState(contractor.publicKey);
  assert.equal(contractorAfter.dataEntries[claimed.manageDataKey], verification.receiptHash);
  assert.ok(
    Number(contractorAfter.balanceXlm) > Number(contractor.balanceXlm) + 24,
    'Contractor XLM balance should increase by ~25 XLM'
  );
});
