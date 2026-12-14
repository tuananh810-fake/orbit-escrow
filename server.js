import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  HORIZON_URL,
  createMultiSigEscrowVault,
  getAccountState,
  settleMultiSigVault,
  setupParticipantWorkspace,
  simulateAdversarialAttack
} from './src/stellar.js';
import { computeReceiptHash, estimateFeeSavings, verifyDeliverable } from './src/verifier.js';
import { loadState, saveState } from './src/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg'
};

let state = loadState();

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

function publicWallets() {
  return {
    client: sanitizeWallet(state.wallets.client),
    contractor: sanitizeWallet(state.wallets.contractor),
    verifier: sanitizeWallet(state.wallets.verifier),
    usdcIssuer: sanitizeWallet(state.wallets.usdcIssuer),
    usdcBootstrapTxHash: state.wallets.usdcBootstrapTxHash,
    usdcBootstrapLedger: state.wallets.usdcBootstrapLedger || null,
    usdcBootstrapExplorerUrl: state.wallets.usdcBootstrapExplorerUrl
  };
}

async function refreshStoredBalances() {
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

async function handleApi(req, res, pathname) {
  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        status: 'ok',
        service: 'OrbitEscrow v3 (CAP-33 + 2-of-3 Multi-Sig + GitHub Audit + MCP)',
        network: 'Stellar Testnet',
        horizon: HORIZON_URL,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY)
      });
    }

    if (req.method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, {
        wallets: publicWallets(),
        escrows: state.escrows
      });
    }

    if (req.method === 'POST' && pathname === '/api/wallets/setup') {
      const workspace = await setupParticipantWorkspace();
      state.wallets = workspace;
      saveState(state);
      return sendJson(res, 201, { wallets: publicWallets() });
    }

    if (req.method === 'GET' && pathname === '/api/wallets/refresh') {
      if (!state.wallets.client) {
        return sendJson(res, 400, { error: 'Workspace wallets not initialized yet' });
      }
      await refreshStoredBalances();
      return sendJson(res, 200, { wallets: publicWallets() });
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
        contractorPublicKey: state.wallets.contractor.publicKey,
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
        settlement: null,
        createdAt: vault.createdAt
      };

      state.escrows.unshift(escrow);
      await refreshStoredBalances();

      return sendJson(res, 201, {
        escrow,
        wallets: publicWallets()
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
            : state.wallets.contractor.publicKey,
        assetCode: escrow.assetCode,
        usdcIssuerPublicKey: state.wallets.usdcIssuer?.publicKey,
        amount: escrow.amount,
        recoveryXdr: escrow.recovery?.xdr
      });

      escrow.redTeamProofs = [proof, ...(escrow.redTeamProofs || [])].slice(0, 6);
      saveState(state);
      return sendJson(res, 200, { proof, escrow });
    }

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
      if (!deliverable) return sendJson(res, 400, { error: 'deliverable is required' });

      const verification = await verifyDeliverable({
        escrowId: escrow.id,
        milestoneTitle: escrow.title,
        requirements: escrow.requirements,
        deliverable,
        evidenceUrl,
        geminiApiKey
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
      escrow.settlement = settlement;
      await refreshStoredBalances();

      return sendJson(res, 200, {
        settled: true,
        escrow,
        verification,
        settlement,
        wallets: publicWallets()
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
      await refreshStoredBalances();

      return sendJson(res, 200, {
        settled: true,
        escrow,
        settlement,
        wallets: publicWallets()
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
      return handleApi(req, res, pathname);
    }

    const safePath = pathname === '/' ? '/index.html' : pathname;
    const filePath = path.resolve(PUBLIC_DIR, `.${safePath}`);
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createAppServer();
  server.listen(PORT, () => {
    console.log(`OrbitEscrow v3 running at http://localhost:${PORT} (Stellar Testnet: ${HORIZON_URL})`);
  });
}
