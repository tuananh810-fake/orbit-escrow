import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

const defaultState = () => ({
  wallets: {
    client: null,
    contractor: null,
    verifier: null,
    usdcIssuer: null,
    usdcBootstrapTxHash: null,
    usdcBootstrapExplorerUrl: null
  },
  escrows: []
});

export function loadState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return defaultState();
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      wallets: {
        ...defaultState().wallets,
        ...(parsed.wallets || {})
      },
      escrows: Array.isArray(parsed.escrows) ? parsed.escrows : []
    };
  } catch {
    return defaultState();
  }
}

export function saveState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}
