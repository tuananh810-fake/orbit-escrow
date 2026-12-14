import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReceiptHash,
  estimateFeeSavings,
  parseGitHubUrl,
  verifyDeliverable,
  verifyDeterministic
} from '../src/verifier.js';

test('deterministic verifier approves complete milestone deliverable with proof URL', () => {
  const res = verifyDeterministic({
    milestoneTitle: 'Build Stellar Webhook Indexer',
    requirements: 'Implement Horizon stream listener, PostgreSQL storage, and unit tests',
    deliverable:
      'Implemented the Stellar Horizon stream listener with PostgreSQL storage and 14 passing unit tests covering reconnection logic.',
    evidenceUrl: 'https://github.com/example/stellar-indexer/commit/9f3c21a'
  });

  assert.equal(res.approved, true);
  assert.ok(res.score >= 75, `Expected score >= 75, got ${res.score}`);
});

test('deterministic verifier rejects stub/placeholder submission', () => {
  const res = verifyDeterministic({
    milestoneTitle: 'Build Stellar Webhook Indexer',
    requirements: 'Implement Horizon stream listener and unit tests',
    deliverable: 'TODO placeholder coming soon',
    evidenceUrl: ''
  });

  assert.equal(res.approved, false);
  assert.ok(res.score < 65, `Expected score < 65, got ${res.score}`);
});

test('parseGitHubUrl extracts commit, pull request, and repo URLs accurately', () => {
  assert.deepEqual(
    parseGitHubUrl('https://github.com/tuananh810-fake/orbit-escrow/commit/d271e67'),
    { kind: 'commit', owner: 'tuananh810-fake', repo: 'orbit-escrow', ref: 'd271e67' }
  );
  assert.deepEqual(
    parseGitHubUrl('https://github.com/stellar/js-stellar-sdk/pull/1001'),
    { kind: 'pull', owner: 'stellar', repo: 'js-stellar-sdk', number: '1001' }
  );
  assert.deepEqual(
    parseGitHubUrl('https://github.com/tuananh810-fake/orbit-escrow'),
    { kind: 'repo', owner: 'tuananh810-fake', repo: 'orbit-escrow' }
  );
  assert.equal(parseGitHubUrl('https://example.com/demo'), null);
});

test('verifyDeliverable returns 64-char SHA-256 receiptHash suitable for Stellar manageData', async () => {
  const res = await verifyDeliverable({
    escrowId: 'esc_test01',
    milestoneTitle: 'Audit Soroban Token Contract',
    requirements: 'Deliver security report with test cases and remediation diff',
    deliverable:
      'Completed security report for Soroban token contract with 8 regression test cases and full remediation diff.',
    evidenceUrl: 'https://github.com/example/audit-report/pull/12',
    geminiApiKey: '',
    skipGitHubFetch: true
  });

  assert.equal(res.approved, true);
  assert.match(res.receiptHash, /^[0-9a-f]{64}$/);
  assert.equal(Buffer.byteLength(res.receiptHash, 'utf8'), 64);
});

test('computeReceiptHash is deterministic regardless of key insertion order', () => {
  const a = computeReceiptHash({ b: 2, a: 1, c: 'orbit' });
  const b = computeReceiptHash({ c: 'orbit', a: 1, b: 2 });
  assert.equal(a, b);
});

test('estimateFeeSavings accurately quantifies cross-border Stellar savings vs Upwork + SWIFT', () => {
  const savings = estimateFeeSavings(250);
  assert.equal(savings.legacyPlatformAndSwiftFeeUsd, 55);
  assert.ok(savings.netSavedUsd > 54.99);
});
