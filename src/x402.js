/**
 * OrbitEscrow v3.3 — HTTP 402 (x402) Stellar Testnet USDC Agentic Pay-Per-Audit Protocol
 *
 * Allows autonomous AI agents to pay a micro-fee (default 0.01 USDC on Stellar Testnet)
 * per verified GitHub code-diff audit via standard HTTP 402 `PAYMENT-REQUIRED` headers,
 * verified directly against Stellar Horizon Testnet with replay protection.
 */
import { HORIZON_URL } from './stellar.js';

export const X402_DEFAULT_AMOUNT_USDC = '0.01';
export const X402_SCHEME = 'stellar-testnet-usdc';
export const X402_NETWORK = 'stellar:testnet';

const consumedTxHashes = new Set();

export function buildX402Challenge({
  payTo,
  usdcIssuer = null,
  amountUsdc = X402_DEFAULT_AMOUNT_USDC,
  resource = '/api/x402/verify',
  description = 'OrbitEscrow AI GitHub Code-Diff Verification & SHA-256 On-Chain Receipt'
}) {
  const challenge = {
    x402Version: 1,
    scheme: X402_SCHEME,
    network: X402_NETWORK,
    asset: usdcIssuer ? `USDC:${usdcIssuer}` : 'USDC:TESTNET',
    amount: String(amountUsdc),
    payTo: payTo || 'GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU',
    resource,
    description,
    maxTimeoutSeconds: 120
  };
  const headerValue = Buffer.from(JSON.stringify(challenge), 'utf8').toString('base64');
  return { challenge, headerValue };
}

export function decodeX402Header(headerValue) {
  return JSON.parse(Buffer.from(String(headerValue || ''), 'base64').toString('utf8'));
}

export function isTxAlreadyConsumed(txHash) {
  return consumedTxHashes.has(String(txHash || '').trim().toLowerCase());
}

export function markTxConsumed(txHash) {
  consumedTxHashes.add(String(txHash || '').trim().toLowerCase());
}

export function resetX402ReplayCache() {
  consumedTxHashes.clear();
}

/**
 * Verify a Stellar Testnet transaction hash on Horizon for x402 payment fulfillment.
 * Validates: (1) tx succeeded on ledger, (2) not replayed, (3) contains a USDC payment
 * to `expectedDestination` >= `minAmountUsdc` (when `expectedDestination` is provided).
 */
export async function verifyX402PaymentOnHorizon({
  txHash,
  expectedDestination = null,
  minAmountUsdc = Number(X402_DEFAULT_AMOUNT_USDC),
  usdcIssuer = null,
  fetchImpl = fetch
}) {
  const cleanHash = String(txHash || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanHash)) {
    return { valid: false, reason: 'Invalid Stellar transaction hash format (expected 64 hex chars).' };
  }
  if (isTxAlreadyConsumed(cleanHash)) {
    return { valid: false, reason: 'Replay rejected: this Stellar transaction hash was already consumed for an x402 audit.' };
  }

  const [txRes, opsRes] = await Promise.all([
    fetchImpl(`${HORIZON_URL}/transactions/${cleanHash}`),
    fetchImpl(`${HORIZON_URL}/transactions/${cleanHash}/operations?limit=20`)
  ]);
  if (!txRes.ok) {
    return { valid: false, reason: `Horizon could not find transaction ${cleanHash} (HTTP ${txRes.status}).` };
  }
  const txJson = await txRes.json();
  if (!txJson.successful) {
    return { valid: false, reason: 'Stellar transaction did not succeed on-chain.' };
  }
  const opsJson = opsRes.ok ? await opsRes.json() : { _embedded: { records: [] } };
  const records = opsJson?._embedded?.records || [];

  const matchingPayment = records.find((op) => {
    if (op.type !== 'payment') return false;
    const isUsdc = op.asset_code === 'USDC' && (!usdcIssuer || op.asset_issuer === usdcIssuer);
    const amtOk = Number(op.amount || 0) >= Number(minAmountUsdc);
    const destOk = !expectedDestination || op.to === expectedDestination;
    return isUsdc && amtOk && destOk;
  });

  if (!matchingPayment) {
    return {
      valid: false,
      reason: `No qualifying USDC payment (>= ${minAmountUsdc} USDC${expectedDestination ? ` to ${expectedDestination}` : ''}) found in tx ${cleanHash}.`
    };
  }

  markTxConsumed(cleanHash);
  return {
    valid: true,
    txHash: cleanHash,
    ledger: txJson.ledger,
    payer: matchingPayment.from,
    recipient: matchingPayment.to,
    amountUsdc: matchingPayment.amount,
    assetIssuer: matchingPayment.asset_issuer,
    explorerUrl: `https://stellar.expert/explorer/testnet/tx/${cleanHash}`
  };
}
