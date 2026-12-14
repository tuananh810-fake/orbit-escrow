import {
  Asset,
  BASE_FEE,
  Claimant,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder
} from '@stellar/stellar-sdk';

export const HORIZON_URL =
  process.env.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org';
export const FRIENDBOT_URL =
  process.env.STELLAR_FRIENDBOT_URL || 'https://friendbot.stellar.org';
export const EXPLORER_BASE = 'https://stellar.expert/explorer/testnet';

export function getServer() {
  return new Horizon.Server(HORIZON_URL);
}

export function txExplorerUrl(hash) {
  return `${EXPLORER_BASE}/tx/${hash}`;
}

export function accountExplorerUrl(publicKey) {
  return `${EXPLORER_BASE}/account/${publicKey}`;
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
    balanceXlm: state.balanceXlm,
    friendbotTxHash: fbJson.hash || null,
    explorerAccountUrl: accountExplorerUrl(publicKey),
    explorerFriendbotTxUrl: fbJson.hash ? txExplorerUrl(fbJson.hash) : null
  };
}

export async function getAccountState(publicKey) {
  const server = getServer();
  const account = await server.loadAccount(publicKey);
  const native = account.balances.find((b) => b.asset_type === 'native');
  const dataEntries = {};
  for (const [k, v] of Object.entries(account.data_attr || {})) {
    dataEntries[k] = Buffer.from(v, 'base64').toString('utf8');
  }

  return {
    publicKey,
    balanceXlm: native ? native.balance : '0',
    sequence: account.sequence,
    dataEntries,
    explorerAccountUrl: accountExplorerUrl(publicKey)
  };
}

export async function createMilestoneEscrow({
  clientSecret,
  contractorPublicKey,
  amountXlm,
  milestoneTitle,
  clawbackDelaySeconds = 3600
}) {
  const server = getServer();
  const clientKeypair = Keypair.fromSecret(clientSecret);
  const sourceAccount = await server.loadAccount(clientKeypair.publicKey());

  const formattedAmount = Number(amountXlm).toFixed(7);
  if (!Number.isFinite(Number(amountXlm)) || Number(amountXlm) <= 0) {
    throw new Error('amountXlm must be a positive number');
  }

  // Claimant 1: Contractor can claim once AI/rubric verification passes
  const contractorClaimant = new Claimant(
    contractorPublicKey,
    Claimant.predicateUnconditional()
  );

  // Claimant 2: Client can reclaim funds automatically after the relative time-lock expires
  const refundPredicate = Claimant.predicateNot(
    Claimant.predicateBeforeRelativeTime(String(Math.max(60, Math.round(clawbackDelaySeconds))))
  );
  const clientRefundClaimant = new Claimant(clientKeypair.publicKey(), refundPredicate);

  const safeMemo = `Orbit:${String(milestoneTitle || 'Escrow')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 20)}`;

  const tx = new TransactionBuilder(sourceAccount, {
    fee: String(Number(BASE_FEE) * 2),
    networkPassphrase: Networks.TESTNET
  })
    .addOperation(
      Operation.createClaimableBalance({
        asset: Asset.native(),
        amount: formattedAmount,
        claimants: [contractorClaimant, clientRefundClaimant]
      })
    )
    .addMemo(Memo.text(safeMemo))
    .setTimeout(60)
    .build();

  tx.sign(clientKeypair);
  const result = await server.submitTransaction(tx);

  // Extract exact claimable balance ID from Horizon effects
  const effectsPage = await server.effects().forTransaction(result.hash).limit(20).call();
  const createdEffect = effectsPage.records.find(
    (e) => e.type === 'claimable_balance_created' && e.balance_id
  );
  if (!createdEffect) {
    throw new Error(`Claimable balance ID not found in tx ${result.hash} effects`);
  }

  return {
    txHash: result.hash,
    ledger: result.ledger,
    balanceId: createdEffect.balance_id,
    amountXlm: formattedAmount,
    memo: safeMemo,
    clawbackDelaySeconds: Math.max(60, Math.round(clawbackDelaySeconds)),
    explorerTxUrl: txExplorerUrl(result.hash),
    createdAt: new Date().toISOString()
  };
}

export async function anchorReceiptAndClaim({
  contractorSecret,
  balanceId,
  escrowId,
  receiptHash
}) {
  const server = getServer();
  const contractorKeypair = Keypair.fromSecret(contractorSecret);
  const sourceAccount = await server.loadAccount(contractorKeypair.publicKey());

  const manageDataKey = `orbit:${String(escrowId).slice(0, 50)}`;
  // Stellar manageData values support up to 64 bytes; SHA-256 hex is exactly 64 ASCII bytes
  const cleanHash = String(receiptHash).slice(0, 64);

  const tx = new TransactionBuilder(sourceAccount, {
    fee: String(Number(BASE_FEE) * 3),
    networkPassphrase: Networks.TESTNET
  })
    .addOperation(
      Operation.manageData({
        name: manageDataKey,
        value: cleanHash
      })
    )
    .addOperation(
      Operation.claimClaimableBalance({
        balanceId
      })
    )
    .addMemo(Memo.text(`Claim:${String(escrowId).slice(0, 20)}`))
    .setTimeout(60)
    .build();

  tx.sign(contractorKeypair);
  const result = await server.submitTransaction(tx);

  return {
    txHash: result.hash,
    ledger: result.ledger,
    balanceId,
    manageDataKey,
    receiptHash: cleanHash,
    explorerTxUrl: txExplorerUrl(result.hash),
    claimedAt: new Date().toISOString()
  };
}

export async function refundExpiredEscrow({ clientSecret, balanceId, escrowId }) {
  const server = getServer();
  const clientKeypair = Keypair.fromSecret(clientSecret);
  const sourceAccount = await server.loadAccount(clientKeypair.publicKey());

  const tx = new TransactionBuilder(sourceAccount, {
    fee: String(Number(BASE_FEE) * 2),
    networkPassphrase: Networks.TESTNET
  })
    .addOperation(
      Operation.claimClaimableBalance({
        balanceId
      })
    )
    .addMemo(Memo.text(`Refund:${String(escrowId).slice(0, 19)}`))
    .setTimeout(60)
    .build();

  tx.sign(clientKeypair);
  const result = await server.submitTransaction(tx);

  return {
    txHash: result.hash,
    ledger: result.ledger,
    balanceId,
    explorerTxUrl: txExplorerUrl(result.hash),
    refundedAt: new Date().toISOString()
  };
}
