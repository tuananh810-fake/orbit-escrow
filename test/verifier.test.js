import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearVerificationCache,
  computeReceiptHash,
  estimateFeeSavings,
  extractPatchSnippet,
  getVerificationCacheStats,
  parseGitHubUrl,
  verifyDeliverable,
  verifyDeterministic
} from '../src/verifier.js';
import { VAULT_BASE_RESERVE_XLM } from '../src/stellar.js';

test('deterministic verifier approves complete milestone deliverable with proof URL', () => {
  const res = verifyDeterministic({
    milestoneTitle: 'Build Stellar Webhook Indexer',
    requirements: 'Implement Horizon stream listener, PostgreSQL storage, and unit tests',
    deliverable:
      'Built the Stellar Horizon stream listener backed by PostgreSQL storage with 14 passing unit tests covering reconnection logic.',
    evidenceUrl: 'https://github.com/example/stellar-indexer/commit/9f3c21a'
  });

  assert.equal(res.approved, true);
  assert.ok(res.score >= 65, `Expected score >= 65, got ${res.score}`);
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

test('anti-cheat: rejects verbatim copy-paste of requirements without verified GitHub code diff', () => {
  const reqs = 'Implement Horizon stream listener, PostgreSQL storage, and integration test suite';
  const res = verifyDeterministic({
    milestoneTitle: 'Build Stellar Webhook Indexer',
    requirements: reqs,
    deliverable: reqs,
    evidenceUrl: 'https://example.com/fake-proof'
  });

  assert.equal(res.approved, false, 'Verbatim requirements copy-paste must be rejected');
  assert.ok(res.score < 65, `Expected penalty score < 65, got ${res.score}`);
});

test('anti-cheat: rejects unrelated GitHub commit with 0 overlap with milestone requirements', () => {
  const res = verifyDeterministic({
    milestoneTitle: 'Build Stellar CAP-15 Fee-Bump Module',
    requirements: 'Implement buildFeeBumpTransaction and Horizon test cases for gasless USDC cashout',
    deliverable: 'Implemented buildFeeBumpTransaction and Horizon test cases for gasless USDC cashout.',
    evidenceUrl: 'https://github.com/random/recipe-app/commit/abcdef1',
    githubEvidence: {
      verified: true,
      kind: 'commit',
      sha: 'abcdef1234567890',
      message: 'update chocolate cake baking temperature',
      filesChanged: 1,
      additions: 5,
      deletions: 2,
      hasTests: false,
      hasRealCodeDiff: true,
      sampleFiles: ['recipes/cake.md'],
      patchSnippet: '--- recipes/cake.md\n+Bake at 180C for 35 minutes'
    }
  });

  assert.equal(res.approved, false, 'Unrelated commit must be rejected even if deliverable text matches');
});

test('no false positive: legitimate commit message mentioning "todo" is NOT penalized', () => {
  const res = verifyDeterministic({
    milestoneTitle: 'Clean up Stellar Escrow Verifier',
    requirements: 'Refactor verifier logic and add unit tests',
    deliverable: 'Refactored verifier logic with stricter diff parsing and added regression unit tests.',
    evidenceUrl: 'https://github.com/example/escrow/commit/1234567',
    githubEvidence: {
      verified: true,
      kind: 'commit',
      sha: '1234567890abcdef',
      message: 'chore: remove obsolete todo comments in verifier',
      filesChanged: 2,
      additions: 42,
      deletions: 18,
      hasTests: true,
      hasRealCodeDiff: true,
      sampleFiles: ['src/verifier.js', 'test/verifier.test.js'],
      patchSnippet: '--- src/verifier.js\n+export function verifyDeterministic() {}'
    }
  });

  assert.equal(res.approved, true, 'Word "todo" inside commit message must not trigger deliverable placeholder rejection');
  assert.ok(res.score >= 80, `Expected high score, got ${res.score}`);
});

test('extractPatchSnippet skips lockfiles and vendor bundles while keeping real code diffs', () => {
  const { patchSnippet, codeFilesWithPatch } = extractPatchSnippet([
    { filename: 'package-lock.json', additions: 500, deletions: 0, patch: '+huge lockfile' },
    { filename: 'public/vendor/stellar-sdk.min.js', additions: 1, deletions: 0, patch: '+minified' },
    { filename: 'src/stellar.js', additions: 20, deletions: 3, patch: '@@ -1,3 +1,5 @@\n+export function buildFeeBump() {}' }
  ]);
  assert.equal(codeFilesWithPatch, 1);
  assert.match(patchSnippet, /src\/stellar\.js/);
  assert.doesNotMatch(patchSnippet, /package-lock\.json/);
  assert.doesNotMatch(patchSnippet, /stellar-sdk\.min\.js/);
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

test('estimateFeeSavings accurately quantifies cross-border Stellar savings and optimized 5.5 XLM reserve', () => {
  const savings = estimateFeeSavings(250);
  assert.equal(savings.legacyPlatformAndSwiftFeeUsd, 55);
  assert.equal(savings.vaultReserveXlm, 5.5);
  assert.equal(VAULT_BASE_RESERVE_XLM, 5.5);
  assert.ok(savings.burnedProtocolFeeStroops > 0 && savings.burnedProtocolFeeStroops <= 2500);
  assert.ok(savings.netSavedUsd > 54.99);
});

test('verifyDeliverable TTL cache eliminates duplicate GitHub/LLM calls on repeated identical audits', async () => {
  clearVerificationCache();
  const payload = {
    escrowId: 'esc_cache01',
    milestoneTitle: 'Build CAP-15 Fee-Bump Cashout',
    requirements: 'Implement buildFeeBumpTransaction and automated Horizon tests',
    deliverable: 'Implemented buildFeeBumpTransaction with automated Horizon tests and CAP-15 proof.',
    evidenceUrl: 'https://github.com/example/repo/commit/abcdef1',
    geminiApiKey: '',
    skipGitHubFetch: true
  };
  const first = await verifyDeliverable(payload);
  assert.equal(first.cached, false);
  const second = await verifyDeliverable({ ...payload, escrowId: 'esc_cache02' });
  assert.equal(second.cached, true);
  assert.equal(second.score, first.score);
  assert.equal(second.approved, first.approved);
  const stats = getVerificationCacheStats();
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 1);
});
