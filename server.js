import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  HORIZON_URL,
  anchorReceiptAndClaim,
  createAndFundAccount,
  createMilestoneEscrow,
  getAccountState,
  refundExpiredEscrow
} from './src/stellar.js';
import { verifyDeliverable } from './src/verifier.js';
import { loadState, saveState } from './src/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

let state = loadState();

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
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
    balanceXlm: w.balanceXlm,
    friendbotTxHash: w.friendbotTxHash,
    explorerAccountUrl: w.explorerAccountUrl,
    explorerFriendbotTxUrl: w.explorerFriendbotTxUrl
  };
}

async function handleApi(req, res, pathname) {
  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        status: 'ok',
        service: 'OrbitEscrow',
        network: 'Stellar Testnet',
        horizon: HORIZON_URL,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY)
      });
    }

    if (req.method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, {
        wallets: {
          client: sanitizeWallet(state.wallets.client),
          contractor: sanitizeWallet(state.wallets.contractor)
        },
        escrows: state.escrows
      });
    }

    if (req.method === 'POST' && pathname === '/api/wallets/setup') {
      const [client, contractor] = await Promise.all([
        createAndFundAccount('client'),
        createAndFundAccount('contractor')
      ]);
      state.wallets = { client, contractor };
      saveState(state);
      return sendJson(res, 201, {
        wallets: {
          client: sanitizeWallet(client),
          contractor: sanitizeWallet(contractor)
        }
      });
    }

    if (req.method === 'GET' && pathname === '/api/wallets/refresh') {
      if (!state.wallets.client || !state.wallets.contractor) {
        return sendJson(res, 400, { error: 'Wallets not initialized yet' });
      }
      const [cState, kState] = await Promise.all([
        getAccountState(state.wallets.client.publicKey),
        getAccountState(state.wallets.contractor.publicKey)
      ]);
      state.wallets.client.balanceXlm = cState.balanceXlm;
      state.wallets.contractor.balanceXlm = kState.balanceXlm;
      saveState(state);
      return sendJson(res, 200, {
        client: { ...sanitizeWallet(state.wallets.client), dataEntries: cState.dataEntries },
        contractor: { ...sanitizeWallet(state.wallets.contractor), dataEntries: kState.dataEntries }
      });
    }

    if (req.method === 'POST' && pathname === '/api/escrows') {
      if (!state.wallets.client || !state.wallets.contractor) {
        return sendJson(res, 400, { error: 'Initialize Testnet wallets first via POST /api/wallets/setup' });
      }
      const body = await readJsonBody(req);
      const title = String(body.title || '').trim();
      const requirements = String(body.requirements || '').trim();
      const amountXlm = Number(body.amountXlm);
      const clawbackDelaySeconds = Number(body.clawbackDelaySeconds || 3600);

      if (!title || !requirements) {
        return sendJson(res, 400, { error: 'title and requirements are required' });
      }
      if (!Number.isFinite(amountXlm) || amountXlm <= 0 || amountXlm > 5000) {
        return sendJson(res, 400, { error: 'amountXlm must be between 0.01 and 5000 XLM' });
      }

      const txInfo = await createMilestoneEscrow({
        clientSecret: state.wallets.client.secretKey,
        contractorPublicKey: state.wallets.contractor.publicKey,
        amountXlm,
        milestoneTitle: title,
        clawbackDelaySeconds
      });

      const escrow = {
        id: `esc_${crypto.randomBytes(4).toString('hex')}`,
        title,
        requirements,
        amountXlm: txInfo.amountXlm,
        status: 'FUNDED',
        clientPublicKey: state.wallets.client.publicKey,
        contractorPublicKey: state.wallets.contractor.publicKey,
        balanceId: txInfo.balanceId,
        clawbackDelaySeconds: txInfo.clawbackDelaySeconds,
        createTxHash: txInfo.txHash,
        createLedger: txInfo.ledger,
        createExplorerUrl: txInfo.explorerTxUrl,
        createdAt: txInfo.createdAt,
        verification: null,
        claimTxHash: null,
        claimLedger: null,
        claimExplorerUrl: null,
        manageDataKey: null
      };

      state.escrows.unshift(escrow);
      const cState = await getAccountState(state.wallets.client.publicKey);
      state.wallets.client.balanceXlm = cState.balanceXlm;
      saveState(state);

      return sendJson(res, 201, {
        escrow,
        clientBalanceXlm: cState.balanceXlm
      });
    }

    const verifyMatch = pathname.match(/^\/api\/escrows\/([^/]+)\/verify-and-claim$/);
    if (req.method === 'POST' && verifyMatch) {
      const escrowId = decodeURIComponent(verifyMatch[1]);
      const escrow = state.escrows.find((e) => e.id === escrowId);
      if (!escrow) return sendJson(res, 404, { error: 'Escrow not found' });
      if (escrow.status !== 'FUNDED') {
        return sendJson(res, 409, { error: `Escrow is already ${escrow.status}` });
      }
      if (!state.wallets.contractor) {
        return sendJson(res, 400, { error: 'Contractor wallet unavailable' });
      }

      const body = await readJsonBody(req);
      const deliverable = String(body.deliverable || '').trim();
      const evidenceUrl = String(body.evidenceUrl || '').trim();
      const geminiApiKey = String(body.geminiApiKey || '').trim();

      if (!deliverable) {
        return sendJson(res, 400, { error: 'deliverable description is required' });
      }

      const verification = await verifyDeliverable({
        escrowId: escrow.id,
        milestoneTitle: escrow.title,
        requirements: escrow.requirements,
        deliverable,
        evidenceUrl,
        geminiApiKey
      });

      escrow.verification = {
        ...verification,
        deliverable,
        evidenceUrl
      };

      if (!verification.approved) {
        saveState(state);
        return sendJson(res, 200, {
          released: false,
          escrow,
          verification
        });
      }

      const claimInfo = await anchorReceiptAndClaim({
        contractorSecret: state.wallets.contractor.secretKey,
        balanceId: escrow.balanceId,
        escrowId: escrow.id,
        receiptHash: verification.receiptHash
      });

      escrow.status = 'RELEASED';
      escrow.claimTxHash = claimInfo.txHash;
      escrow.claimLedger = claimInfo.ledger;
      escrow.claimExplorerUrl = claimInfo.explorerTxUrl;
      escrow.manageDataKey = claimInfo.manageDataKey;
      escrow.claimedAt = claimInfo.claimedAt;

      const kState = await getAccountState(state.wallets.contractor.publicKey);
      state.wallets.contractor.balanceXlm = kState.balanceXlm;
      saveState(state);

      return sendJson(res, 200, {
        released: true,
        escrow,
        verification,
        contractorBalanceXlm: kState.balanceXlm
      });
    }

    const refundMatch = pathname.match(/^\/api\/escrows\/([^/]+)\/refund$/);
    if (req.method === 'POST' && refundMatch) {
      const escrowId = decodeURIComponent(refundMatch[1]);
      const escrow = state.escrows.find((e) => e.id === escrowId);
      if (!escrow) return sendJson(res, 404, { error: 'Escrow not found' });
      if (escrow.status !== 'FUNDED') {
        return sendJson(res, 409, { error: `Escrow is already ${escrow.status}` });
      }
      const refundInfo = await refundExpiredEscrow({
        clientSecret: state.wallets.client.secretKey,
        balanceId: escrow.balanceId,
        escrowId: escrow.id
      });
      escrow.status = 'REFUNDED';
      escrow.refundTxHash = refundInfo.txHash;
      escrow.refundExplorerUrl = refundInfo.explorerTxUrl;
      const cState = await getAccountState(state.wallets.client.publicKey);
      state.wallets.client.balanceXlm = cState.balanceXlm;
      saveState(state);
      return sendJson(res, 200, { escrow, clientBalanceXlm: cState.balanceXlm });
    }

    return sendJson(res, 404, { error: 'API route not found' });
  } catch (err) {
    return sendJson(res, 500, {
      error: err?.response?.data?.extras?.result_codes
        ? `Stellar transaction failed: ${JSON.stringify(err.response.data.extras.result_codes)}`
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
    console.log(`OrbitEscrow running at http://localhost:${PORT} (Stellar Testnet: ${HORIZON_URL})`);
  });
}
