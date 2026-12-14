import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../server.js';

test('HTTP server serves v3 UI, Stellar SDK vendor bundle, and /api/health cleanly', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const [healthRes, htmlRes, sdkRes, stateRes] = await Promise.all([
      fetch(`${base}/api/health`),
      fetch(`${base}/`),
      fetch(`${base}/vendor/stellar-sdk.min.js`),
      fetch(`${base}/api/state`)
    ]);

    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.match(health.service, /CAP-33/);

    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Run Guided Live Demo/);
    assert.match(html, /Security Lab/);
    assert.match(html, /Ledger &amp; MCP/);
    assert.match(html, /rel="icon"/);

    assert.equal(sdkRes.status, 200);
    assert.equal(stateRes.status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
