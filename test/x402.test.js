import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildX402Challenge,
  decodeX402Header,
  resetX402ReplayCache,
  verifyX402PaymentOnHorizon
} from '../src/x402.js';

test('x402 builds and decodes standards-compliant PAYMENT-REQUIRED Base64 challenge', () => {
  const { challenge, headerValue } = buildX402Challenge({
    payTo: 'GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU',
    amountUsdc: '0.01'
  });
  const decoded = decodeX402Header(headerValue);
  assert.equal(decoded.x402Version, 1);
  assert.equal(decoded.scheme, 'stellar-testnet-usdc');
  assert.equal(decoded.network, 'stellar:testnet');
  assert.equal(decoded.amount, '0.01');
  assert.equal(decoded.payTo, challenge.payTo);
});

test('x402 verifies qualifying Stellar USDC payment and blocks replay attacks', async () => {
  resetX402ReplayCache();
  const fakeHash = 'a'.repeat(64);
  const dest = 'GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU';
  const mockFetch = async (url) => {
    if (url.endsWith(`/transactions/${fakeHash}`)) {
      return { ok: true, status: 200, json: async () => ({ successful: true, ledger: 6250001 }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        _embedded: {
          records: [
            {
              type: 'payment',
              from: 'GCQGCF3ZC7AFHWZZTPKUGZKAIW6DCHKH3RFCEQOQX5ELKT7JXLWBSU6T',
              to: dest,
              asset_code: 'USDC',
              asset_issuer: 'GISSUER',
              amount: '0.0500000'
            }
          ]
        }
      })
    };
  };

  const first = await verifyX402PaymentOnHorizon({
    txHash: fakeHash,
    expectedDestination: dest,
    minAmountUsdc: 0.01,
    fetchImpl: mockFetch
  });
  assert.equal(first.valid, true);
  assert.equal(first.ledger, 6250001);

  const replay = await verifyX402PaymentOnHorizon({
    txHash: fakeHash,
    expectedDestination: dest,
    minAmountUsdc: 0.01,
    fetchImpl: mockFetch
  });
  assert.equal(replay.valid, false);
  assert.match(replay.reason, /Replay rejected/i);
  resetX402ReplayCache();
});
