import {
  Asset,
  BASE_FEE,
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
    balanceXlm: state.balanceXlm,
    balanceUsdc: '0.0000000',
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
 * Bootstraps 4 live Stellar Testnet accounts (Client, Contractor, AI Verifier Oracle, USDC Issuer),
 * establishes USDC trustlines for Client & Contractor, and mints 1,000 Testnet USDC to Client
 * in a single atomic transaction.
 */
export async function setupParticipantWorkspace() {
  const [client, contractor, verifier, usdcIssuer] = await Promise.all([
    createAndFundAccount('client'),
    createAndFundAccount('contractor'),
    createAndFundAccount('verifier'),
    createAndFundAccount('usdcIssuer')
  ]);

  const server = getServer();
  const clientKp = Keypair.fromSecret(client.secretKey);
  const contractorKp = Keypair.fromSecret(contractor.secretKey);
  const issuerKp = Keypair.fromSecret(usdcIssuer.secretKey);
  const usdcAsset = new Asset('USDC', usdcIssuer.publicKey);

  const issuerAccount = await server.loadAccount(usdcIssuer.publicKey);
  const mintTx = new TransactionBuilder(issuerAccount, {
    fee: String(Number(BASE_FEE) * 4),
    networkPassphrase: Networks.TESTNET
  })
    .addOperation(
      Operation.changeTrust({
        source: client.publicKey,
        asset: usdcAsset
      })
    )
    .addOperation(
      Operation.changeTrust({
        source: contractor.publicKey,
        asset: usdcAsset
      })
    )
    .addOperation(
      Operation.payment({
        source: usdcIssuer.publicKey,
        destination: client.publicKey,
        asset: usdcAsset,
        amount: '1000.0000000'
      })
    )
    .addMemo(Memo.text('Orbit:InitUSDC'))
    .setTimeout(60)
    .build();

  mintTx.sign(issuerKp, clientKp, contractorKp);
  const mintRes = await server.submitTransaction(mintTx);

  const [cState, kState, vState] = await Promise.all([
    getAccountState(client.publicKey, usdcIssuer.publicKey),
    getAccountState(contractor.publicKey, usdcIssuer.publicKey),
    getAccountState(verifier.publicKey, usdcIssuer.publicKey)
  ]);

  client.balanceXlm = cState.balanceXlm;
  client.balanceUsdc = cState.balanceUsdc;
  contractor.balanceXlm = kState.balanceXlm;
  contractor.balanceUsdc = kState.balanceUsdc;
  verifier.balanceXlm = vState.balanceXlm;

  return {
    client,
    contractor,
    verifier,
    usdcIssuer,
    usdcBootstrapTxHash: mintRes.hash,
    usdcBootstrapExplorerUrl: txExplorerUrl(mintRes.hash)
  };
}

/**
 * Creates a dedicated 2-of-3 Multi-Sig Escrow Vault on Stellar Testnet:
 *  - Master key weight is permanently set to 0 (burned)
 *  - Signers: Client (1), Contractor (1), AI Verifier Oracle (1)
 *  - Thresholds: low=2, med=2, high=2
 *  - Supports real Stellar USDC (with changeTrust) or native XLM
 *  - Also generates a 2-of-3 Pre-Signed Time-Locked Recovery XDR (minTime) so Client
 *    can reclaim funds after the deadline even if the OrbitEscrow server disappears.
 */
export async function createMultiSigEscrowVault({
  escrowId,
  clientSecret,
  contractorPublicKey,
  verifierSecret,
  usdcIssuerPublicKey,
  assetCode = 'USDC',
  amount,
  milestoneTitle,
  refundDelaySeconds = 3600
}) {
  const server = getServer();
  const clientKp = Keypair.fromSecret(clientSecret);
  const verifierKp = Keypair.fromSecret(verifierSecret);
  const vaultKp = Keypair.random();

  const normalizedAsset = String(assetCode || 'USDC').toUpperCase() === 'XLM' ? 'XLM' : 'USDC';
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('Escrow amount must be a positive number');
  }
  const formattedAmount = numericAmount.toFixed(7);
  const asset = buildAsset(normalizedAsset, usdcIssuerPublicKey);

  // Reserve math: base(1) + 3 signers(1.5) + trustline(0.5) + data entries(1.5) + fee buffer(1.5) = 6 XLM
  const baseReserveXlm = 6;
  const startingBalance =
    normalizedAsset === 'XLM' ? (baseReserveXlm + numericAmount).toFixed(7) : baseReserveXlm.toFixed(7);

  const clientAccount = await server.loadAccount(clientKp.publicKey());
  const safeMemo = `Vault:${String(escrowId || milestoneTitle || 'Orbit')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 20)}`;

  let builder = new TransactionBuilder(clientAccount, {
    fee: String(Number(BASE_FEE) * 10),
    networkPassphrase: Networks.TESTNET
  })
    .addOperation(
      Operation.createAccount({
        destination: vaultKp.publicKey(),
        startingBalance
      })
    );

  if (normalizedAsset === 'USDC') {
    builder = builder
      .addOperation(
        Operation.changeTrust({
          source: vaultKp.publicKey(),
          asset
        })
      )
      .addOperation(
        Operation.payment({
          source: clientKp.publicKey(),
          destination: vaultKp.publicKey(),
          asset,
          amount: formattedAmount
        })
      );
  }

  builder = builder
    .addOperation(
      Operation.manageData({
        source: vaultKp.publicKey(),
        name: 'orbit:escrow_id',
        value: String(escrowId).slice(0, 64)
      })
    )
    .addOperation(
      Operation.setOptions({
        source: vaultKp.publicKey(),
        signer: { ed25519PublicKey: clientKp.publicKey(), weight: 1 }
      })
    )
    .addOperation(
      Operation.setOptions({
        source: vaultKp.publicKey(),
        signer: { ed25519PublicKey: contractorPublicKey, weight: 1 }
      })
    )
    .addOperation(
      Operation.setOptions({
        source: vaultKp.publicKey(),
        signer: { ed25519PublicKey: verifierKp.publicKey(), weight: 1 }
      })
    )
    .addOperation(
      Operation.setOptions({
        source: vaultKp.publicKey(),
        masterWeight: 0,
        lowThreshold: 2,
        medThreshold: 2,
        highThreshold: 2
      })
    )
    .addMemo(Memo.text(safeMemo))
    .setTimeout(60);

  const setupTx = builder.build();
  setupTx.sign(clientKp, vaultKp);
  const setupRes = await server.submitTransaction(setupTx);

  // Immediately construct a Pre-Signed Time-Locked Recovery XDR (Client + Verifier = 2-of-3)
  // Valid ONLY after minTime; automatically invalidated if settlement consumes the vault sequence first.
  const vaultAccount = await server.loadAccount(vaultKp.publicKey());
  const delaySec = Math.max(60, Math.round(Number(refundDelaySeconds) || 3600));
  const minTimeUnix = Math.floor(Date.now() / 1000) + delaySec;

  const recoveryTx = new TransactionBuilder(vaultAccount, {
    fee: String(Number(BASE_FEE) * 3),
    networkPassphrase: Networks.TESTNET,
    timebounds: {
      minTime: String(minTimeUnix),
      maxTime: '0'
    }
  })
    .addOperation(
      Operation.manageData({
        name: 'orbit:status',
        value: 'REFUNDED_TIMELOCK'
      })
    )
    .addOperation(
      Operation.payment({
        destination: clientKp.publicKey(),
        asset,
        amount: formattedAmount
      })
    )
    .addMemo(Memo.text(`Recover:${String(escrowId).slice(0, 18)}`))
    .build();

  recoveryTx.sign(clientKp, verifierKp);
  const recoveryXdr = recoveryTx.toEnvelope().toXDR('base64');

  return {
    vaultPublicKey: vaultKp.publicKey(),
    vaultExplorerUrl: accountExplorerUrl(vaultKp.publicKey()),
    createTxHash: setupRes.hash,
    createLedger: setupRes.ledger,
    createExplorerUrl: txExplorerUrl(setupRes.hash),
    assetCode: normalizedAsset,
    amount: formattedAmount,
    quorum: {
      masterWeight: 0,
      threshold: 2,
      signers: [
        { role: 'client', publicKey: clientKp.publicKey(), weight: 1 },
        { role: 'contractor', publicKey: contractorPublicKey, weight: 1 },
        { role: 'verifier', publicKey: verifierKp.publicKey(), weight: 1 }
      ]
    },
    recovery: {
      minTimeUnix,
      minTimeIso: new Date(minTimeUnix * 1000).toISOString(),
      delaySeconds: delaySec,
      xdr: recoveryXdr,
      labDecodeUrl: `https://lab.stellar.org/xdr/view?input=${encodeURIComponent(recoveryXdr)}&type=TransactionEnvelope`
    },
    createdAt: new Date().toISOString()
  };
}

/**
 * Executes a LIVE Red-Team Attack directly against Stellar Horizon Testnet to prove
 * protocol-level enforcement:
 *  - 'contractor_heist': Contractor attempts to drain Vault with ONLY 1-of-3 signature -> tx_bad_auth
 *  - 'client_rugpull': Client attempts to reclaim Vault with ONLY 1-of-3 signature -> tx_bad_auth
 *  - 'early_recovery': Client submits the 2-of-3 time-locked recovery XDR before minTime -> tx_too_early
 */
export async function simulateAdversarialAttack({
  attackType,
  vaultPublicKey,
  attackerSecret,
  destinationPublicKey,
  assetCode,
  usdcIssuerPublicKey,
  amount,
  recoveryXdr
}) {
  const server = getServer();

  if (attackType === 'early_recovery') {
    if (!recoveryXdr) throw new Error('recoveryXdr is required for early_recovery simulation');
    const tx = TransactionBuilder.fromXDR(recoveryXdr, Networks.TESTNET);
    try {
      await server.submitTransaction(tx);
      return {
        attackType,
        blocked: false,
        reason: 'Unexpectedly accepted (time-lock already expired)'
      };
    } catch (err) {
      const codes = err?.response?.data?.extras?.result_codes || {};
      return {
        attackType,
        blocked: true,
        httpStatus: err?.response?.status || 400,
        resultCodes: codes,
        expectedCode: 'tx_too_early',
        verified: codes.transaction === 'tx_too_early',
        summary: `Stellar Horizon rejected premature 2-of-3 recovery with "${codes.transaction || 'error'}" (minTime not reached).`,
        timestamp: new Date().toISOString()
      };
    }
  }

  const vaultAccount = await server.loadAccount(vaultPublicKey);
  const attackerKp = Keypair.fromSecret(attackerSecret);
  const asset = buildAsset(assetCode, usdcIssuerPublicKey);

  const maliciousTx = new TransactionBuilder(vaultAccount, {
    fee: String(Number(BASE_FEE) * 2),
    networkPassphrase: Networks.TESTNET
  })
    .addOperation(
      Operation.payment({
        destination: destinationPublicKey,
        asset,
        amount: Number(amount).toFixed(7)
      })
    )
    .addMemo(Memo.text(`Attack:${attackType.slice(0, 18)}`))
    .setTimeout(60)
    .build();

  // Attacker signs ALONE (weight 1 < threshold 2)
  maliciousTx.sign(attackerKp);

  try {
    await server.submitTransaction(maliciousTx);
    return {
      attackType,
      blocked: false,
      reason: 'CRITICAL: Single-signer transaction was not rejected!'
    };
  } catch (err) {
    const codes = err?.response?.data?.extras?.result_codes || {};
    const rejectedByAuth =
      codes.transaction === 'tx_bad_auth' ||
      (Array.isArray(codes.operations) && codes.operations.includes('op_bad_auth'));
    return {
      attackType,
      blocked: true,
      httpStatus: err?.response?.status || 400,
      resultCodes: codes,
      expectedCode: 'tx_bad_auth',
      verified: rejectedByAuth,
      summary: `Stellar Horizon cryptographically rejected 1-of-3 ${attackType} with "${codes.transaction || JSON.stringify(codes)}" (threshold=2, masterWeight=0).`,
      timestamp: new Date().toISOString()
    };
  }
}

/**
 * Atomic 2-of-3 Settlement:
 *  - Default mode ('ai_verifier'): Co-signed by AI Verifier Oracle (1) + Contractor (1) = 2-of-3
 *  - Mutual mode ('mutual_fasttrack'): Co-signed by Client (1) + Contractor (1) = 2-of-3 (zero oracle lock-in!)
 * Atomically anchors SHA-256 receipt + verdict in Vault manageData AND pays USDC/XLM to Contractor.
 */
export async function settleMultiSigVault({
  vaultPublicKey,
  contractorSecret,
  coSignerSecret,
  coSignerRole = 'verifier',
  assetCode,
  usdcIssuerPublicKey,
  amount,
  escrowId,
  receiptHash,
  score,
  mode
}) {
  const server = getServer();
  const vaultAccount = await server.loadAccount(vaultPublicKey);
  const contractorKp = Keypair.fromSecret(contractorSecret);
  const coSignerKp = Keypair.fromSecret(coSignerSecret);
  const asset = buildAsset(assetCode, usdcIssuerPublicKey);

  const verdictLabel =
    coSignerRole === 'client'
      ? 'MUTUAL_2OF3_APPROVED'
      : `AI_2OF3:${score}/100:${String(mode || 'deterministic')}`.slice(0, 64);

  const tx = new TransactionBuilder(vaultAccount, {
    fee: String(Number(BASE_FEE) * 4),
    networkPassphrase: Networks.TESTNET
  })
    .addOperation(
      Operation.manageData({
        name: 'orbit:receipt',
        value: String(receiptHash).slice(0, 64)
      })
    )
    .addOperation(
      Operation.manageData({
        name: 'orbit:status',
        value: verdictLabel
      })
    )
    .addOperation(
      Operation.payment({
        destination: contractorKp.publicKey(),
        asset,
        amount: Number(amount).toFixed(7)
      })
    )
    .addMemo(Memo.text(`Settle:${String(escrowId).slice(0, 19)}`))
    .setTimeout(60)
    .build();

  // 2-of-3 cryptographic quorum satisfied!
  tx.sign(contractorKp, coSignerKp);
  const res = await server.submitTransaction(tx);

  return {
    txHash: res.hash,
    ledger: res.ledger,
    coSigners: ['contractor', coSignerRole],
    verdictLabel,
    receiptHash: String(receiptHash).slice(0, 64),
    explorerTxUrl: txExplorerUrl(res.hash),
    settledAt: new Date().toISOString()
  };
}
