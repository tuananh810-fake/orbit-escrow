import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  HORIZON_URL,
  SOROBAN_CONTRACT_ID,
  cosignAndBroadcastXdr,
  createMultiSigEscrowVault,
  executeFeeBumpUsdcTransfer,
  executeRecoveryXdr,
  getAccountState,
  preparePartialSettlementXdr,
  querySorobanAttestationState,
  settleMultiSigVault,
  setupParticipantWorkspace,
  simulateAdversarialAttack,
  verifyVaultOnChain
} from './src/stellar.js';
import { computeReceiptHash, estimateFeeSavings, getVerificationCacheStats, verifyDeliverable } from './src/verifier.js';
import { loadState, saveState } from './src/store.js';
import { X402_DEFAULT_AMOUNT_USDC, buildX402Challenge, verifyX402PaymentOnHorizon } from './src/x402.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4'
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error('Request payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sanitizeWallet(w) {
  if (!w) return null;
  return {
    role: w.role,
    publicKey: w.publicKey,
    sponsoredZeroXlm: Boolean(w.sponsoredZeroXlm),
    numSponsored: Number(w.numSponsored || 0),
    numSponsoring: Number(w.numSponsoring || 0),
    balanceXlm: w.balanceXlm,
    balanceUsdc: w.balanceUsdc || '0.0000000',
    friendbotTxHash: w.friendbotTxHash,
    explorerAccountUrl: w.explorerAccountUrl,
    explorerFriendbotTxUrl: w.explorerFriendbotTxUrl
  };
}

function publicWallets(state) {
  return {
    client: sanitizeWallet(state.wallets.client),
    contractor: sanitizeWallet(state.wallets.contractor),
    verifier: sanitizeWallet(state.wallets.verifier),
    usdcIssuer: sanitizeWallet(state.wallets.usdcIssuer),
    usdcBootstrapTxHash: state.wallets.usdcBootstrapTxHash,
    usdcBootstrapLedger: state.wallets.usdcBootstrapLedger || null,
    usdcBootstrapExplorerUrl: state.wallets.usdcBootstrapExplorerUrl,
    feeBumpTransfers: state.wallets.feeBumpTransfers || []
  };
}

async function refreshStoredBalances(state) {
  if (!state.wallets.client || !state.wallets.contractor || !state.wallets.verifier) return;
  const issuer = state.wallets.usdcIssuer?.publicKey || null;
  const [cState, kState, vState] = await Promise.all([
    getAccountState(state.wallets.client.publicKey, issuer),
    getAccountState(state.wallets.contractor.publicKey, issuer),
    getAccountState(state.wallets.verifier.publicKey, issuer)
  ]);
  state.wallets.client.balanceXlm = cState.balanceXlm;
  state.wallets.client.balanceUsdc = cState.balanceUsdc;
  state.wallets.client.numSponsoring = cState.numSponsoring;
  state.wallets.contractor.balanceXlm = kState.balanceXlm;
  state.wallets.contractor.balanceUsdc = kState.balanceUsdc;
  state.wallets.contractor.numSponsored = kState.numSponsored;
  state.wallets.verifier.balanceXlm = vState.balanceXlm;
  saveState(state);
}

async function handleApi(req, res, pathname, urlObj) {
  // Always load fresh state from disk so HTTP Server and MCP Server never overwrite each other
  const state = loadState();

  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        status: 'ok',
        service: 'OrbitEscrow v3.3 (CAP-33 + CAP-15 Fee-Bump + 2-of-3 Partial-XDR + x402 HTTP 402 + Trustless Horizon Auditor + 9-Tool MCP)',
        network: 'Stellar Testnet',
        horizon: HORIZON_URL,
        vaultReserveXlm: 5.5,
        x402Enabled: true,
        x402PriceUsdc: X402_DEFAULT_AMOUNT_USDC,
        sorobanContractId: SOROBAN_CONTRACT_ID,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN),
        verificationCache: getVerificationCacheStats()
      });
    }

    // HTTP 402 (x402) Stellar Testnet USDC Agentic Pay-Per-Audit Endpoint
    if (req.method === 'POST' && pathname === '/api/x402/verify') {
      const body = await readJsonBody(req);
      const payTo = state.wallets.verifier?.publicKey || 'GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU';
      const usdcIssuer = state.wallets.usdcIssuer?.publicKey || null;
      const paymentTx = req.headers['x-payment-tx'] || body.paymentTxHash || '';

      if (!paymentTx) {
        const { challenge, headerValue } = buildX402Challenge({
          payTo,
          usdcIssuer,
          amountUsdc: X402_DEFAULT_AMOUNT_USDC,
          resource: '/api/x402/verify'
        });
        res.writeHead(402, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'PAYMENT-REQUIRED': headerValue
        });
        return res.end(
          JSON.stringify({
            error: 'Payment Required (x402 Stellar Testnet USDC)',
            x402: challenge,
            howToPay: 'Send >= 0.01 Testnet USDC to payTo and retry with header `X-PAYMENT-TX: <tx_hash>`.'
          })
        );
      }

      const proof = await verifyX402PaymentOnHorizon({
        txHash: String(paymentTx),
        expectedDestination: body.skipDestinationCheck ? null : payTo,
        minAmountUsdc: Number(X402_DEFAULT_AMOUNT_USDC),
        usdcIssuer
      });
      if (!proof.valid) {
        return sendJson(res, 402, { error: 'x402 payment verification failed', reason: proof.reason });
      }

      const verification = await verifyDeliverable({
        title: String(body.title || 'x402 Paid GitHub Code Audit'),
        requirements: String(body.requirements || 'Verify real code changes and implementation quality.'),
        deliverable: String(body.deliverable || ''),
        evidenceUrl: String(body.evidenceUrl || '')
      });

      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-PAYMENT-RESPONSE': Buffer.from(JSON.stringify({ settled: true, txHash: proof.txHash, ledger: proof.ledger })).toString('base64')
      });
      return res.end(JSON.stringify({ paid: true, payment: proof, verification }));
    }

    if (req.method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, {
        wallets: publicWallets(state),
        escrows: state.escrows
      });
    }

    if (req.method === 'GET' && pathname === '/api/soroban/state') {
      const escrowId = (urlObj?.searchParams?.get('escrowId') || 'orbit-v33-live-001').trim();
      const contractId = (urlObj?.searchParams?.get('contractId') || SOROBAN_CONTRACT_ID).trim();
      const sorobanState = await querySorobanAttestationState({ contractId, escrowId });
      return sendJson(res, 200, sorobanState);
    }

    const verifyVaultMatch = pathname.match(/^\/api\/vaults\/(G[A-Z2-7]{55})\/verify-onchain$/);
    if (req.method === 'GET' && verifyVaultMatch) {
      const vaultPk = verifyVaultMatch[1];
      const audit = await verifyVaultOnChain(vaultPk, state.wallets.usdcIssuer?.publicKey || null);
      return sendJson(res, 200, audit);
    }

    if (req.method === 'POST' && pathname === '/api/wallets/setup') {
      const workspace = await setupParticipantWorkspace();
      state.wallets = { ...workspace, feeBumpTransfers: [] };
      saveState(state);
      return sendJson(res, 201, { wallets: publicWallets(state) });
    }

    if (req.method === 'GET' && pathname === '/api/wallets/refresh') {
      if (!state.wallets.client) {
        return sendJson(res, 400, { error: 'Workspace wallets not initialized yet' });
      }
      await refreshStoredBalances(state);
      return sendJson(res, 200, { wallets: publicWallets(state) });
    }

    // CAP-15 Fee-Bump Gasless USDC Cashout (Contractor with 0.0000000 XLM sends USDC!)
    if (req.method === 'POST' && pathname === '/api/wallets/feebump-cashout') {
      if (!state.wallets.client || !state.wallets.contractor || !state.wallets.usdcIssuer) {
        return sendJson(res, 400, { error: 'Initialize Stellar Testnet workspace first' });
      }
      const body = await readJsonBody(req);
      const amount = Number(body.amount || 0);
      const destinationPublicKey = String(body.destinationPublicKey || state.wallets.client.publicKey).trim();
      const signedInnerXdr = body.signedInnerXdr ? String(body.signedInnerXdr).trim() : null;

      if (!signedInnerXdr && (!Number.isFinite(amount) || amount <= 0)) {
        return sendJson(res, 400, { error: 'amount must be a positive number' });
      }

      const transfer = await executeFeeBumpUsdcTransfer({
        contractorSecret: signedInnerXdr ? null : state.wallets.contractor.secretKey,
        signedInnerXdr,
        destinationPublicKey,
        sponsorSecret: state.wallets.client.secretKey,
        usdcIssuerPublicKey: state.wallets.usdcIssuer.publicKey,
        amount
      });

      state.wallets.feeBumpTransfers = [transfer, ...(state.wallets.feeBumpTransfers || [])].slice(0, 12);
      await refreshStoredBalances(state);

      return sendJson(res, 200, {
        transfer,
        wallets: publicWallets(state)
      });
    }

    if (req.method === 'POST' && pathname === '/api/escrows') {
      if (!state.wallets.client || !state.wallets.contractor || !state.wallets.verifier) {
        return sendJson(res, 400, { error: 'Initialize Stellar Testnet workspace first via POST /api/wallets/setup' });
      }
      const body = await readJsonBody(req);
      const title = String(body.title || '').trim();
      const requirements = String(body.requirements || '').trim();
      const assetCode = String(body.assetCode || 'USDC').toUpperCase() === 'XLM' ? 'XLM' : 'USDC';
      const amount = Number(body.amount ?? body.amountXlm ?? 0);
      const refundDelaySeconds = Number(body.refundDelaySeconds || 3600);
      const customContractorPublicKey = String(body.contractorPublicKey || '').trim();
      const contractorPk = /^G[A-Z2-7]{55}$/.test(customContractorPublicKey)
        ? customContractorPublicKey
        : state.wallets.contractor.publicKey;

      if (!title || !requirements) {
        return sendJson(res, 400, { error: 'title and requirements are required' });
      }
      if (!Number.isFinite(amount) || amount <= 0 || amount > 900) {
        return sendJson(res, 400, { error: 'amount must be between 0.01 and 900' });
      }

      const escrowId = `esc_${crypto.randomBytes(4).toString('hex')}`;
      const vault = await createMultiSigEscrowVault({
        escrowId,
        clientSecret: state.wallets.client.secretKey,
        contractorPublicKey: contractorPk,
        verifierSecret: state.wallets.verifier.secretKey,
        usdcIssuerPublicKey: state.wallets.usdcIssuer?.publicKey,
        assetCode,
        amount,
        milestoneTitle: title,
        refundDelaySeconds
      });

      const escrow = {
        id: escrowId,
        title,
        requirements,
        assetCode: vault.assetCode,
        amount: vault.amount,
        contractorPublicKey: contractorPk,
        status: 'LOCKED_2OF3',
        vaultPublicKey: vault.vaultPublicKey,
        vaultExplorerUrl: vault.vaultExplorerUrl,
        createTxHash: vault.createTxHash,
        createLedger: vault.createLedger,
        createExplorerUrl: vault.createExplorerUrl,
        quorum: vault.quorum,
        recovery: vault.recovery,
        savings: estimateFeeSavings(assetCode === 'USDC' ? amount : amount * 0.12),
        redTeamProofs: [],
        verification: null,
        partialSettlement: null,
        settlement: null,
        recoveryExecution: null,
        createdAt: vault.createdAt
      };

      state.escrows.unshift(escrow);
      await refreshStoredBalances(state);

      return sendJson(res, 201, {
        escrow,
        wallets: publicWallets(state)
      });
    }

    const attackMatch = pathname.match(/^\/api\/escrows\/([^/]+)\/simulate-attack$/);
    if (req.method === 'POST' && attackMatch) {
      const escrowId = decodeURIComponent(attackMatch[1]);
      const escrow = state.escrows.find((e) => e.id === escrowId);
      if (!escrow) return sendJson(res, 404, { error: 'Escrow not found' });
      if (escrow.status !== 'LOCKED_2OF3') {
        return sendJson(res, 409, { error: `Escrow is already ${escrow.status}` });
      }

      const body = await readJsonBody(req);
      const attackType = ['contractor_heist', 'client_rugpull', 'early_recovery'].includes(body.attackType)
        ? body.attackType
        : 'contractor_heist';

      const proof = await simulateAdversarialAttack({
        attackType,
        vaultPublicKey: escrow.vaultPublicKey,
        attackerSecret:
          attackType === 'client_rugpull'
            ? state.wallets.client.secretKey
            : state.wallets.contractor.secretKey,
        destinationPublicKey:
          attackType === 'client_rugpull'
            ? state.wallets.client.publicKey
            : escrow.contractorPublicKey || state.wallets.contractor.publicKey,
        assetCode: escrow.assetCode,
        usdcIssuerPublicKey: state.wallets.usdcIssuer?.publicKey,
        amount: escrow.amount,
        recoveryXdr: escrow.recovery?.xdr
      });

      escrow.redTeamProofs = [
        proof,
        ...(escrow.redTeamProofs || []).filter((p) => p.attackType !== attackType)
      ].slice(0, 6);
      saveState(state);
      return sendJson(res, 200, { proof, escrow });
    }

    // TRUE ZERO-CUSTODY STEP 1: Oracle audits GitHub patch diff & signs ONLY 1-of-3 Partial XDR
    const prepareMatch = pathname.match(/^\/api\/escrows\/([^/]+)\/prepare-settlement$/);
    if (req.method === 'POST' && prepareMatch) {
      const escrowId = decodeURIComponent(prepareMatch[1]);
      const escrow = state.escrows.find((e) => e.id === escrowId);
      if (!escrow) return sendJson(res, 404, { error: 'Escrow not found' });
      if (escrow.status !== 'LOCKED_2OF3') {
        return sendJson(res, 409, { error: `Escrow is already ${escrow.status}` });
      }

      const body = await readJsonBody(req);
      const deliverable = String(body.deliverable || '').trim();
      const evidenceUrl = String(body.evidenceUrl || '').trim();
      const geminiApiKey = String(body.geminiApiKey || '').trim();
      const githubToken = String(body.githubToken || '').trim();
      if (!deliverable) return sendJson(res, 400, { error: 'deliverable is required' });

      const verification = await verifyDeliverable({
        escrowId: escrow.id,
        milestoneTitle: escrow.title,
        requirements: escrow.requirements,
        deliverable,
        evidenceUrl,
        geminiApiKey,
        githubToken
      });

      escrow.verification = { ...verification, deliverable, evidenceUrl };

      if (!verification.approved) {
        escrow.partialSettlement = null;
        saveState(state);
        return sendJson(res, 200, { approved: false, escrow, verification });
      }

      const partialSettlement = await preparePartialSettlementXdr({
        vaultPublicKey: escrow.vaultPublicKey,
        contractorPublicKey: escrow.contractorPublicKey || state.wallets.contractor.publicKey,
        coSignerSecret: state.wallets.verifier.secretKey,
        coSignerRole: 'verifier',
        assetCode: escrow.assetCode,
        usdcIssuerPublicKey: state.wallets.usdcIssuer?.publicKey,
        amount: escrow.amount,
        escrowId: escrow.id,
        receiptHash: verification.receiptHash,
        gitCommitSha: verification.gitCommitSha,
        score: verification.score,
        mode: verification.mode
      });

      escrow.partialSettlement = partialSettlement;
      saveState(state);

      return sendJson(res, 200, {
        approved: true,
        escrow,
        verification,
        partialSettlement
      });
    }

    // TRUE ZERO-CUSTODY STEP 2: Contractor co-signs via Freighter Wallet (signedXdr) OR local sandbox key
    const broadcastMatch = pathname.match(/^\/api\/escrows\/([^/]+)\/broadcast-cosigned$/);
    if (req.method === 'POST' && broadcastMatch) {
      const escrowId = decodeURIComponent(broadcastMatch[1]);
      const escrow = state.escrows.find((e) => e.id === escrowId);
      if (!escrow) return sendJson(res, 404, { error: 'Escrow not found' });
      if (escrow.status !== 'LOCKED_2OF3') {
        return sendJson(res, 409, { error: `Escrow is already ${escrow.status}` });
      }
      if (!escrow.partialSettlement?.partialXdr) {
        return sendJson(res, 400, { error: 'Prepare 1-of-3 partial XDR first via /prepare-settlement' });
      }

      const body = await readJsonBody(req);
      const signedXdr = body.signedXdr ? String(body.signedXdr).trim() : null;
      const signingMethod = signedXdr ? 'freighter-external' : 'local-contractor';

      const settlement = await cosignAndBroadcastXdr({
        partialXdr: signedXdr ? null : escrow.partialSettlement.partialXdr,
        signedXdr,
        signerSecret: signedXdr ? null : state.wallets.contractor.secretKey,
        coSigners: ['contractor', escrow.partialSettlement.signedByRole || 'verifier'],
        verdictLabel: escrow.partialSettlement.verdictLabel,
        receiptHash: escrow.partialSettlement.receiptHash,
        gitCommitSha: escrow.partialSettlement.gitCommitSha
      });

      escrow.status = 'SETTLED_2OF3';
      escrow.settlement = { ...settlement, signingMethod };
      await refreshStoredBalances(state);

      return sendJson(res, 200, {
        settled: true,
        escrow,
        settlement: escrow.settlement,
        wallets: publicWallets(state)
      });
    }

    // One-click Audit + Settle (internally runs the exact same 2-step partial XDR pipeline)
    const verifyMatch = pathname.match(/^\/api\/escrows\/([^/]+)\/verify-and-settle$/);
    if (req.method === 'POST' && verifyMatch) {
      const escrowId = decodeURIComponent(verifyMatch[1]);
      const escrow = state.escrows.find((e) => e.id === escrowId);
      if (!escrow) return sendJson(res, 404, { error: 'Escrow not found' });
      if (escrow.status !== 'LOCKED_2OF3') {
        return sendJson(res, 409, { error: `Escrow is already ${escrow.status}` });
      }

      const body = await readJsonBody(req);
      const deliverable = String(body.deliverable || '').trim();
      const evidenceUrl = String(body.evidenceUrl || '').trim();
      const geminiApiKey = String(body.geminiApiKey || '').trim();
      const githubToken = String(body.githubToken || '').trim();
      if (!deliverable) return sendJson(res, 400, { error: 'deliverable is required' });

      const verification = await verifyDeliverable({
        escrowId: escrow.id,
        milestoneTitle: escrow.title,
        requirements: escrow.requirements,
        deliverable,
        evidenceUrl,
        geminiApiKey,
        githubToken
      });

      escrow.verification = { ...verification, deliverable, evidenceUrl };

      if (!verification.approved) {
        saveState(state);
        return sendJson(res, 200, { settled: false, escrow, verification });
      }

      const settlement = await settleMultiSigVault({
        vaultPublicKey: escrow.vaultPublicKey,
        contractorSecret: state.wallets.contractor.secretKey,
        coSignerSecret: state.wallets.verifier.secretKey,
        coSignerRole: 'verifier',
        assetCode: escrow.assetCode,
        usdcIssuerPublicKey: state.wallets.usdcIssuer?.publicKey,
        amount: escrow.amount,
        escrowId: escrow.id,
        receiptHash: verification.receiptHash,
        gitCommitSha: verification.gitCommitSha,
        score: verification.score,
        mode: verification.mode
      });

      escrow.status = 'SETTLED_2OF3';
      escrow.settlement = { ...settlement, signingMethod: 'guided-2of3' };
      await refreshStoredBalances(state);

      return sendJson(res, 200, {
        settled: true,
        escrow,
        verification,
        settlement: escrow.settlement,
        wallets: publicWallets(state)
      });
    }

    const mutualMatch = pathname.match(/^\/api\/escrows\/([^/]+)\/mutual-release$/);
    if (req.method === 'POST' && mutualMatch) {
      const escrowId = decodeURIComponent(mutualMatch[1]);
      const escrow = state.escrows.find((e) => e.id === escrowId);
      if (!escrow) return sendJson(res, 404, { error: 'Escrow not found' });
      if (escrow.status !== 'LOCKED_2OF3') {
        return sendJson(res, 409, { error: `Escrow is already ${escrow.status}` });
      }

      const receiptHash = computeReceiptHash({
        escrowId: escrow.id,
        mode: 'mutual_2of3_client_contractor',
        timestamp: new Date().toISOString()
      });

      const settlement = await settleMultiSigVault({
        vaultPublicKey: escrow.vaultPublicKey,
        contractorSecret: state.wallets.contractor.secretKey,
        coSignerSecret: state.wallets.client.secretKey,
        coSignerRole: 'client',
        assetCode: escrow.assetCode,
        usdcIssuerPublicKey: state.wallets.usdcIssuer?.publicKey,
        amount: escrow.amount,
        escrowId: escrow.id,
        receiptHash,
        score: 100,
        mode: 'mutual'
      });

      escrow.status = 'SETTLED_MUTUAL';
      escrow.settlement = settlement;
      await refreshStoredBalances(state);

      return sendJson(res, 200, {
        settled: true,
        escrow,
        settlement,
        wallets: publicWallets(state)
      });
    }

    // LIVE NON-CUSTODIAL RECOVERY EXECUTION (broadcast pre-signed recovery XDR after minTime)
    const recoverMatch = pathname.match(/^\/api\/escrows\/([^/]+)\/recover$/);
    if (req.method === 'POST' && recoverMatch) {
      const escrowId = decodeURIComponent(recoverMatch[1]);
      const escrow = state.escrows.find((e) => e.id === escrowId);
      if (!escrow) return sendJson(res, 404, { error: 'Escrow not found' });
      if (escrow.status !== 'LOCKED_2OF3') {
        return sendJson(res, 409, { error: `Escrow is already ${escrow.status}` });
      }
      if (!escrow.recovery?.xdr) {
        return sendJson(res, 400, { error: 'No recovery XDR stored for this vault' });
      }

      const rec = await executeRecoveryXdr({ recoveryXdr: escrow.recovery.xdr });
      if (!rec.recovered) {
        return sendJson(res, 200, {
          recovered: false,
          errorCode: rec.errorCode,
          summary: rec.summary,
          minTimeIso: escrow.recovery.minTimeIso,
          secondsRemaining: Math.max(0, Math.ceil(escrow.recovery.minTimeUnix - Date.now() / 1000))
        });
      }

      escrow.status = 'REFUNDED_TIMELOCK';
      escrow.recoveryExecution = rec;
      await refreshStoredBalances(state);

      return sendJson(res, 200, {
        recovered: true,
        recoveryExecution: rec,
        escrow,
        wallets: publicWallets(state)
      });
    }

    return sendJson(res, 404, { error: 'API route not found' });
  } catch (err) {
    return sendJson(res, 500, {
      error: err?.response?.data?.extras?.result_codes
        ? `Stellar Horizon rejected transaction: ${JSON.stringify(err.response.data.extras.result_codes)}`
        : err.message || 'Internal server error'
    });
  }
}

export function createAppServer() {
  return http.createServer(async (req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    if (pathname.startsWith('/api/')) {
      return handleApi(req, res, pathname, urlObj);
    }

    const safePath = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
    const filePath = path.resolve(PUBLIC_DIR, `.${safePath}`);
    const isInsidePublic = filePath === PUBLIC_DIR || filePath.startsWith(PUBLIC_DIR + path.sep);

    if (!isInsidePublic || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    const ext = path.extname(filePath);
    const contentType = MIME[ext] || 'application/octet-stream';
    const stat = fs.statSync(filePath);
    const range = req.headers.range;
    if (ext === '.mp4' && range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
      if (m) {
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
        if (start >= 0 && start <= end && end < stat.size) {
          res.writeHead(206, {
            'Content-Type': contentType,
            'Accept-Ranges': 'bytes',
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Content-Length': end - start + 1
          });
          return fs.createReadStream(filePath, { start, end }).pipe(res);
        }
      }
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      ...(ext === '.mp4' ? { 'Accept-Ranges': 'bytes' } : {})
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createAppServer();
  server.listen(PORT, () => {
    console.log(`OrbitEscrow v3.3 running at http://localhost:${PORT} (Stellar Testnet: ${HORIZON_URL})`);
  });
}
