import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAppServer } from '../server.js';
import { decodeX402Header } from '../src/x402.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('HTTP server serves modular v3.3 UI, x402 HTTP 402 challenge, /api/health, docs parity, and blocks traversal', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const [healthRes, htmlRes, cssRes, jsRes, sdkRes, stateRes, traversalRes, x402Res] = await Promise.all([
      fetch(`${base}/api/health`),
      fetch(`${base}/`),
      fetch(`${base}/styles.css`),
      fetch(`${base}/js/view-flow.js`),
      fetch(`${base}/vendor/stellar-sdk.min.js`),
      fetch(`${base}/api/state`),
      fetch(`${base}/../package.json`),
      fetch(`${base}/api/x402/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    ]);

    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.match(health.service, /x402 HTTP 402/);
    assert.equal(health.vaultReserveXlm, 5.5);
    assert.equal(health.x402Enabled, true);
    assert.ok(health.verificationCache && typeof health.verificationCache.hits === 'number');

    // Verify HTTP 402 x402 Payment-Required challenge
    assert.equal(x402Res.status, 402);
    const payHeader = x402Res.headers.get('payment-required');
    assert.ok(payHeader, 'Missing PAYMENT-REQUIRED header on HTTP 402');
    const decodedChallenge = decodeX402Header(payHeader);
    assert.equal(decodedChallenge.scheme, 'stellar-testnet-usdc');
    assert.equal(decodedChallenge.amount, '0.01');

    // Verify modular frontend HTML + CSS + JS bundle
    assert.equal(htmlRes.status, 200);
    assert.equal(cssRes.status, 200);
    assert.equal(jsRes.status, 200);
    const html = await htmlRes.text();
    const viewFlowJs = await jsRes.text();
    const viewLabsJs = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'view-labs.js'), 'utf8');
    assert.match(html, /Run Guided Live Demo/);
    assert.match(html, /styles\.css/);
    assert.match(html, /js\/core-helpers\.js/);
    assert.match(html, /Security Lab/);
    assert.match(html, /rel="icon"/);
    assert.match(html, /9 Model Context Protocol \(MCP\) tools/);
    assert.match(html, /CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4/);
    assert.match(html, /role="tab"/);
    assert.match(html, /aria-label="Stellar Testnet Vault public key"/);
    assert.match(viewFlowJs, /Freighter/);
    assert.match(viewFlowJs, /CAP-15 Fee-Bump/);
    assert.match(viewFlowJs, /Copy GitHub PR Receipt/);
    assert.match(viewLabsJs, /Independent On-Chain Vault Auditor/);
    assert.doesNotMatch(viewLabsJs, /height="auto"/);

    // Ensure GitHub Pages docs/ files are byte-identical to public/
    for (const rel of ['index.html', 'styles.css', 'js/core-helpers.js', 'js/view-flow.js', 'js/view-labs.js', 'js/actions-escrow.js', 'js/actions-settle.js']) {
      const pubBuf = fs.readFileSync(path.join(ROOT_DIR, 'public', rel));
      const docBuf = fs.readFileSync(path.join(ROOT_DIR, 'docs', rel));
      assert.ok(pubBuf.equals(docBuf), `public/${rel} and docs/${rel} must stay byte-identical`);
    }

    assert.equal(sdkRes.status, 200);
    assert.equal(stateRes.status, 200);
    assert.equal(traversalRes.status, 404, 'Path traversal outside PUBLIC_DIR must return 404');

    // Independent Trustless On-Chain Vault Audit against live Stellar Testnet Vault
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
