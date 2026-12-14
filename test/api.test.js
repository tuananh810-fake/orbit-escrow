import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../server.js';

test('HTTP server serves v3.1 UI, Stellar SDK vendor bundle, /api/health, and blocks path traversal', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const [healthRes, htmlRes, sdkRes, stateRes, traversalRes] = await Promise.all([
      fetch(`${base}/api/health`),
      fetch(`${base}/`),
      fetch(`${base}/vendor/stellar-sdk.min.js`),
      fetch(`${base}/api/state`),
      fetch(`${base}/../package.json`)
    ]);

    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.match(health.service, /CAP-15 Fee-Bump/);

    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Run Guided Live Demo/);
    assert.match(html, /Freighter/);
    assert.match(html, /CAP-15 Fee-Bump/);
    assert.match(html, /Security Lab/);
    assert.match(html, /rel="icon"/);

    assert.equal(sdkRes.status, 200);
    assert.equal(stateRes.status, 200);
    assert.equal(traversalRes.status, 404, 'Path traversal outside PUBLIC_DIR must return 404');

    // Independent Trustless On-Chain Vault Audit against live v3.1 Stellar Testnet Vault
    const auditRes = await fetch(
      `${base}/api/vaults/GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU/verify-onchain`
    );
    assert.equal(auditRes.status, 200);
    const audit = await auditRes.json();
    assert.equal(audit.verifiedTrustlessQuorum, true);
    assert.equal(audit.checks.masterKeyBurned, true);
    assert.equal(audit.checks.thresholdsAre2Of3, true);
    assert.equal(audit.checks.hasReceiptAnchor, true);
    assert.equal(audit.checks.hasGitShaAnchor, true);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
