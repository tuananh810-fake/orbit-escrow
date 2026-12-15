import {
  Account,
  Asset,
  Contract,
  Horizon,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative
} from '@stellar/stellar-sdk';

export const HORIZON_URL =
  process.env.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org';
export const FRIENDBOT_URL =
  process.env.STELLAR_FRIENDBOT_URL || 'https://friendbot.stellar.org';
export const SOROBAN_RPC_URL =
  process.env.SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org';
export const SOROBAN_CONTRACT_ID =
  process.env.SOROBAN_CONTRACT_ID ||
  'CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4';
export const EXPLORER_BASE = 'https://stellar.expert/explorer/testnet';
// Base(1.0) + 3 signers(1.5) + trustline(0.5) + 4 manageData(2.0) + fee buffer(0.5) = 5.5 XLM (-21.4% lockup vs 7.0 XLM)
export const VAULT_BASE_RESERVE_XLM = 5.5;
const SIMULATION_SOURCE_PK = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

export function getServer() {
  return new Horizon.Server(HORIZON_URL);
}

export function txExplorerUrl(hash) {
  return `${EXPLORER_BASE}/tx/${hash}`;
}

export function accountExplorerUrl(publicKey) {
  return `${EXPLORER_BASE}/account/${publicKey}`;
}

export function contractExplorerUrl(contractId = SOROBAN_CONTRACT_ID) {
  return `${EXPLORER_BASE}/contract/${contractId}`;
}

export function buildAsset(assetCode, usdcIssuerPublicKey) {
  if (String(assetCode || 'USDC').toUpperCase() === 'USDC') {
    if (!usdcIssuerPublicKey) throw new Error('usdcIssuerPublicKey is required for USDC');
    return new Asset('USDC', usdcIssuerPublicKey);
  }
  return Asset.native();
}

export async function createAndFundAccount(role = 'participant') {
  const pair = Keypair.random();
  const publicKey = pair.publicKey();
  const secretKey = pair.secret();

  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Friendbot funding failed (${res.status}): ${body.slice(0, 200)}`);
  }
  const fbJson = await res.json();
  const state = await getAccountState(publicKey);

  return {
    role,
    publicKey,
    secretKey,
    sponsoredZeroXlm: false,
    balanceXlm: state.balanceXlm,
    balanceUsdc: '0.0000000',
    numSponsored: state.numSponsored,
    numSponsoring: state.numSponsoring,
    friendbotTxHash: fbJson.hash || null,
    explorerAccountUrl: accountExplorerUrl(publicKey),
    explorerFriendbotTxUrl: fbJson.hash ? txExplorerUrl(fbJson.hash) : null
  };
}

export async function getAccountState(publicKey, usdcIssuerPublicKey = null) {
  const server = getServer();
  const account = await server.loadAccount(publicKey);
  const native = account.balances.find((b) => b.asset_type === 'native');
  const usdc = account.balances.find(
    (b) =>
      b.asset_code === 'USDC' &&
      (!usdcIssuerPublicKey || b.asset_issuer === usdcIssuerPublicKey)
  );

  const dataEntries = {};
  for (const [k, v] of Object.entries(account.data_attr || {})) {
    dataEntries[k] = Buffer.from(v, 'base64').toString('utf8');
  }

  return {
    publicKey,
    balanceXlm: native ? native.balance : '0.0000000',
    balanceUsdc: usdc ? usdc.balance : '0.0000000',
    numSponsored: Number(account.num_sponsored || 0),
    numSponsoring: Number(account.num_sponsoring || 0),
    sequence: account.sequence,
    thresholds: account.thresholds,
    signers: (account.signers || []).map((s) => ({
      key: s.key,
      weight: s.weight,
      type: s.type
    })),
    dataEntries,
    explorerAccountUrl: accountExplorerUrl(publicKey)
  };
}

/**
 * Trustless On-Chain Vault Auditor:
 * Independently verifies directly from Stellar Horizon (zero reliance on local server state)
 * that a Vault has burned its master key (weight=0), enforces 2/2/2 multi-sig quorum,
 * and carries anchored manageData cryptographic proofs (orbit:receipt, orbit:git_sha).
 */
export async function verifyVaultOnChain(vaultPublicKey, usdcIssuerPublicKey = null) {
  const state = await getAccountState(vaultPublicKey, usdcIssuerPublicKey);
  const masterSigner = state.signers.find((s) => s.key === vaultPublicKey);
  const activeSigners = state.signers.filter((s) => s.key !== vaultPublicKey && s.weight > 0);
  const masterBurned = Number(masterSigner?.weight ?? -1) === 0;
  const thresholdTwo =
    Number(state.thresholds?.low_threshold) === 2 &&
    Number(state.thresholds?.med_threshold) === 2 &&
    Number(state.thresholds?.high_threshold) === 2;
  const threeIndependentSigners =
    activeSigners.length === 3 && activeSigners.every((s) => Number(s.weight) === 1);

  return {
    vaultPublicKey,
    explorerAccountUrl: state.explorerAccountUrl,
    verifiedTrustlessQuorum: masterBurned && thresholdTwo && threeIndependentSigners,
    checks: {
      masterKeyBurned: masterBurned,
      thresholdsAre2Of3: thresholdTwo,
      threeIndependentWeight1Signers: threeIndependentSigners,
      hasEscrowIdAnchor: Boolean(state.dataEntries['orbit:escrow_id']),
      hasReceiptAnchor: /^[0-9a-f]{64}$/.test(state.dataEntries['orbit:receipt'] || ''),
      hasGitShaAnchor: /^[0-9a-f]{7,40}$/.test(state.dataEntries['orbit:git_sha'] || '')
    },
    balances: {
      xlm: state.balanceXlm,
      usdc: state.balanceUsdc
    },
    thresholds: state.thresholds,
    signers: state.signers,
    dataEntries: state.dataEntries
  };
}

/**
 * Live Read-Only Soroban Protocol 30 Contract State Verifier:
 * Simulates `total_attestations()` and `get_attestation(escrow_id)` directly against
 * `soroban-testnet.stellar.org` with zero fees and zero private keys.
 */
export async function querySorobanAttestationState({
  contractId = SOROBAN_CONTRACT_ID,
  escrowId = 'orbit-v33-live-001',
  rpcUrl = SOROBAN_RPC_URL
} = {}) {
  const cleanContract = String(contractId || SOROBAN_CONTRACT_ID).trim();
  const cleanEscrowId = String(escrowId || 'orbit-v33-live-001').trim();
  if (!/^C[A-Z2-7]{55}$/.test(cleanContract)) {
    throw new Error('Invalid Soroban Contract ID (expected 56-character C... address)');
  }

  const rpcServer = new rpc.Server(rpcUrl);
  const contract = new Contract(cleanContract);
  const dummyAccount = new Account(SIMULATION_SOURCE_PK, '0');

  const countTx = new TransactionBuilder(dummyAccount, {
    fee: '100',
    networkPassphrase: Networks.TESTNET
  })
    .addOperation(contract.call('total_attestations'))
    .setTimeout(30)
    .build();

  const attTx = new TransactionBuilder(dummyAccount, {
    fee: '100',
    networkPassphrase: Networks.TESTNET
  })
    .addOperation(contract.call('get_attestation', nativeToScVal(cleanEscrowId, { type: 'string' })))
    .setTimeout(30)
    .build();

  const [countSim, attSim] = await Promise.all([
    rpcServer.simulateTransaction(countTx),
    rpcServer.simulateTransaction(attTx)
  ]);

  if (!countSim?.result?.retval) {
    throw new Error(countSim?.error || 'Soroban RPC simulation failed for total_attestations()');
  }

  const totalAttestations = Number(scValToNative(countSim.result.retval));
  const rawAtt = attSim?.result?.retval ? scValToNative(attSim.result.retval) : null;
  const receiptHex = rawAtt?.receipt_sha256
    ? Buffer.from(rawAtt.receipt_sha256).toString('hex')
    : null;
  const amountStroops = rawAtt?.amount_stroops != null ? String(rawAtt.amount_stroops) : null;
  const ledgerTimestamp = rawAtt?.ledger_timestamp != null ? Number(rawAtt.ledger_timestamp) : null;

  return {
    network: 'Stellar Testnet (Protocol 30)',
    rpcUrl,
    contractId: cleanContract,
    explorerContractUrl: contractExplorerUrl(cleanContract),
    latestLedger: Number(countSim.latestLedger || attSim?.latestLedger || 0),
    escrowId: cleanEscrowId,
    totalAttestations,
    found: Boolean(rawAtt),
    attestation: rawAtt
      ? {
          vault: String(rawAtt.vault),
          contractor: String(rawAtt.contractor),
          verifier: String(rawAtt.verifier),
          gitSha: String(rawAtt.git_sha),
          score: Number(rawAtt.score),
          amountStroops,
          amountUsdc: (Number(amountStroops) / 1e7).toFixed(7),
          receiptSha256: receiptHex,
          ledgerTimestamp,
          ledgerTimestampIso: ledgerTimestamp ? new Date(ledgerTimestamp * 1000).toISOString() : null
        }
      : null,
    verifiedAt: new Date().toISOString()
  };
}
