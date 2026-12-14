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
// Base(1.0) + 3 signers(1.5) + trustline(0.5) + 4 manageData(2.0) + fee buffer(0.5) = 5.5 XLM (21.4% less lockup than 7.0 XLM)
export const VAULT_BASE_RESERVE_XLM = 5.5;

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
 * Bootstraps 4 live Stellar Testnet participants using CAP-33 Sponsored Reserves:
 *  - Client, AI Verifier Oracle, and Testnet USDC Issuer are funded via Friendbot.
 *  - Contractor / AI Agent starts with LITERALLY 0.0000000 XLM!
 *    Client atomically sponsors Contractor's base account reserve + USDC trustline via
 *    `beginSponsoringFutureReserves` / `createAccount(startingBalance="0")` / `changeTrust` / `endSponsoringFutureReserves`,
 *    and mints 1,000 Testnet USDC to Client in the exact same transaction.
 */
export async function setupParticipantWorkspace() {
  const [client, verifier, usdcIssuer] = await Promise.all([
    createAndFundAccount('client'),
    createAndFundAccount('verifier'),
    createAndFundAccount('usdcIssuer')
  ]);

  // Brand-new Zero-XLM Contractor keypair (never funded via Friendbot!)
  const contractorKp = Keypair.random();
  const contractor = {
    role: 'contractor',
    publicKey: contractorKp.publicKey(),
    secretKey: contractorKp.secret(),
    sponsoredZeroXlm: true,
    balanceXlm: '0.0000000',
    balanceUsdc: '0.0000000',
    numSponsored: 0,
    numSponsoring: 0,
    friendbotTxHash: null,
    explorerAccountUrl: accountExplorerUrl(contractorKp.publicKey()),
    explorerFriendbotTxUrl: null
  };

  const server = getServer();
  const clientKp = Keypair.fromSecret(client.secretKey);
  const issuerKp = Keypair.fromSecret(usdcIssuer.secretKey);
  const usdcAsset = new Asset('USDC', usdcIssuer.publicKey);

  const clientAccount = await server.loadAccount(client.publicKey);
  const bootstrapTx = new TransactionBuilder(clientAccount, {
    fee: String(Number(BASE_FEE) * 7),
    networkPassphrase: Networks.TESTNET
  })
    // CAP-33 Sponsored Reserves: onboard a 0-XLM freelancer/agent with a USDC trustline
    .addOperation(
      Operation.beginSponsoringFutureReserves({
        source: client.publicKey,
        sponsoredId: contractor.publicKey
      })
    )
    .addOperation(
      Operation.createAccount({
        source: client.publicKey,
        destination: contractor.publicKey,
        startingBalance: '0'
      })
    )
    .addOperation(
      Operation.changeTrust({
        source: contractor.publicKey,
        asset: usdcAsset
      })
    )
    .addOperation(
      Operation.endSponsoringFutureReserves({
        source: contractor.publicKey
      })
    )
    // Establish Client USDC trustline and mint 1,000 Testnet USDC
    .addOperation(
      Operation.changeTrust({
        source: client.publicKey,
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
    .addMemo(Memo.text('Orbit:CAP33+USDC'))
    .setTimeout(60)
    .build();

  bootstrapTx.sign(clientKp, contractorKp, issuerKp);
  const bootRes = await server.submitTransaction(bootstrapTx);

  const [cState, kState, vState] = await Promise.all([
    getAccountState(client.publicKey, usdcIssuer.publicKey),
    getAccountState(contractor.publicKey, usdcIssuer.publicKey),
    getAccountState(verifier.publicKey, usdcIssuer.publicKey)
  ]);

  client.balanceXlm = cState.balanceXlm;
  client.balanceUsdc = cState.balanceUsdc;
  client.numSponsoring = cState.numSponsoring;

  contractor.balanceXlm = kState.balanceXlm;
  contractor.balanceUsdc = kState.balanceUsdc;
  contractor.numSponsored = kState.numSponsored;

  verifier.balanceXlm = vState.balanceXlm;

  return {
    client,
    contractor,
    verifier,
    usdcIssuer,
    usdcBootstrapTxHash: bootRes.hash,
    usdcBootstrapLedger: bootRes.ledger,
    usdcBootstrapExplorerUrl: txExplorerUrl(bootRes.hash)
  };
}

/**
 * Deploys an isolated 2-of-3 Multi-Sig Escrow Vault on Stellar Testnet:
 *  - Master key weight permanently burned (masterWeight=0)
 *  - 3 independent signers: Client (1), Contractor (1), AI Verifier Oracle (1)
 *  - Thresholds: low=2, med=2, high=2
 *  - Generates a Pre-Signed Time-Locked Recovery XDR (Client + Verifier = 2-of-3, minTime)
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

  // Base(1.0) + 3 signers(1.5) + trustline(0.5) + 4 manageData(2.0) + fee buffer(0.5) = 5.5 XLM
  const baseReserveXlm = VAULT_BASE_RESERVE_XLM;
  const startingBalance =
    normalizedAsset === 'XLM' ? (baseReserveXlm + numericAmount).toFixed(7) : baseReserveXlm.toFixed(7);

  const clientAccount = await server.loadAccount(clientKp.publicKey());
  const safeMemo = `Vault:${String(escrowId || milestoneTitle || 'Orbit')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 20)}`;

  let builder = new TransactionBuilder(clientAccount, {
    fee: String(Number(BASE_FEE) * 10),
    networkPassphrase: Networks.TESTNET
  }).addOperation(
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

  // Build Pre-Signed Time-Locked Recovery XDR (Client + Verifier = 2-of-3)
  const vaultAccount = await server.loadAccount(vaultKp.publicKey());
  const delaySec = Math.max(10, Math.round(Number(refundDelaySeconds) || 3600));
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
 * Live Red-Team Adversarial Attack Proof against Stellar Horizon Validators.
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
        summary: `Stellar validators rejected premature 2-of-3 recovery (${codes.transaction || 'error'}) because minTime has not elapsed.`,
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
      summary: `Stellar validators cryptographically rejected 1-of-3 ${attackType} (${codes.transaction || 'error'}) — threshold=2, masterWeight=0.`,
      timestamp: new Date().toISOString()
    };
  }
}

/**
 * Step 1 of True Zero-Custody 2-of-3 Settlement:
 * Builds the atomic settlement transaction (manageData[receipt, status, git_sha] + USDC/XLM payment)
 * and signs ONLY with the first co-signer (AI Verifier Oracle or Client = 1 of 2 required).
 * Returns a Partially-Signed XDR that the Contractor signs independently (Freighter or local key).
 */
export async function preparePartialSettlementXdr({
  vaultPublicKey,
  contractorPublicKey,
  coSignerSecret,
  coSignerRole = 'verifier',
  assetCode,
  usdcIssuerPublicKey,
  amount,
  escrowId,
  receiptHash,
  gitCommitSha = null,
  score,
  mode
}) {
  const server = getServer();
  const vaultAccount = await server.loadAccount(vaultPublicKey);
  const coSignerKp = Keypair.fromSecret(coSignerSecret);
  const asset = buildAsset(assetCode, usdcIssuerPublicKey);

  const verdictLabel =
    coSignerRole === 'client'
      ? 'MUTUAL_2OF3_APPROVED'
      : `AI_2OF3:${score}/100:${String(mode || 'deterministic')}`.slice(0, 64);

  let builder = new TransactionBuilder(vaultAccount, {
    fee: String(Number(BASE_FEE) * 5),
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
    );

  if (gitCommitSha) {
    builder = builder.addOperation(
      Operation.manageData({
        name: 'orbit:git_sha',
        value: String(gitCommitSha).slice(0, 64)
      })
    );
  }

  const tx = builder
    .addOperation(
      Operation.payment({
        destination: contractorPublicKey,
        asset,
        amount: Number(amount).toFixed(7)
      })
    )
    .addMemo(Memo.text(`Settle:${String(escrowId).slice(0, 19)}`))
    .setTimeout(300)
    .build();

  // Only 1-of-3 signature applied here (Zero-Custody: Oracle cannot spend alone!)
  tx.sign(coSignerKp);
  const partialXdr = tx.toEnvelope().toXDR('base64');

  return {
    partialXdr,
    txHashPreview: tx.hash().toString('hex'),
    signaturesCount: tx.signatures.length,
    requiredSignatures: 2,
    signedByRole: coSignerRole,
    signedByPublicKey: coSignerKp.publicKey(),
    pendingSignerPublicKey: contractorPublicKey,
    verdictLabel,
    receiptHash: String(receiptHash).slice(0, 64),
    gitCommitSha: gitCommitSha || null,
    labDecodeUrl: `https://lab.stellar.org/xdr/view?input=${encodeURIComponent(partialXdr)}&type=TransactionEnvelope`,
    preparedAt: new Date().toISOString()
  };
}

/**
 * Step 2 of True Zero-Custody 2-of-3 Settlement:
 * Accepts either an externally co-signed XDR (e.g. signed via Freighter Wallet)
 * OR applies the second signature from `signerSecret` onto `partialXdr`, then broadcasts to Horizon.
 */
export async function cosignAndBroadcastXdr({
  partialXdr = null,
  signedXdr = null,
  signerSecret = null,
  coSigners = ['contractor', 'verifier'],
  verdictLabel = null,
  receiptHash = null,
  gitCommitSha = null
}) {
  const server = getServer();
  let tx;

  if (signedXdr) {
    tx = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
  } else if (partialXdr && signerSecret) {
    tx = TransactionBuilder.fromXDR(partialXdr, Networks.TESTNET);
    tx.sign(Keypair.fromSecret(signerSecret));
  } else {
    throw new Error('Provide either signedXdr (Freighter/external) or partialXdr + signerSecret');
  }

  if ((tx.signatures || []).length < 2) {
    throw new Error(`2-of-3 quorum not satisfied: only ${(tx.signatures || []).length} signature(s) attached`);
  }

  const res = await server.submitTransaction(tx);
  return {
    txHash: res.hash,
    ledger: res.ledger,
    coSigners,
    signaturesCount: tx.signatures.length,
    verdictLabel,
    receiptHash: receiptHash ? String(receiptHash).slice(0, 64) : null,
    gitCommitSha: gitCommitSha || null,
    explorerTxUrl: txExplorerUrl(res.hash),
    settledAt: new Date().toISOString()
  };
}

/**
 * Atomic 2-of-3 Settlement convenience helper (uses the exact 2-step partial XDR pipeline).
 * Vault pays tx fees so the 0-XLM Contractor pays ZERO gas!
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
  gitCommitSha = null,
  score,
  mode
}) {
  const contractorKp = Keypair.fromSecret(contractorSecret);
  const prepared = await preparePartialSettlementXdr({
    vaultPublicKey,
    contractorPublicKey: contractorKp.publicKey(),
    coSignerSecret,
    coSignerRole,
    assetCode,
    usdcIssuerPublicKey,
    amount,
    escrowId,
    receiptHash,
    gitCommitSha,
    score,
    mode
  });

  const settled = await cosignAndBroadcastXdr({
    partialXdr: prepared.partialXdr,
    signerSecret: contractorSecret,
    coSigners: ['contractor', coSignerRole],
    verdictLabel: prepared.verdictLabel,
    receiptHash: prepared.receiptHash,
    gitCommitSha: prepared.gitCommitSha
  });

  return {
    ...settled,
    partialXdr: prepared.partialXdr
  };
}

/**
 * Live Non-Custodial Recovery Execution:
 * Broadcasts the pre-signed 2-of-3 Recovery XDR directly to Stellar Horizon.
 * Returns { recovered: false, errorCode: 'tx_too_early' } if minTime has not elapsed yet.
 */
export async function executeRecoveryXdr({ recoveryXdr }) {
  if (!recoveryXdr) throw new Error('recoveryXdr is required');
  const server = getServer();
  const tx = TransactionBuilder.fromXDR(recoveryXdr, Networks.TESTNET);

  try {
    const res = await server.submitTransaction(tx);
    return {
      recovered: true,
      txHash: res.hash,
      ledger: res.ledger,
      explorerTxUrl: txExplorerUrl(res.hash),
      recoveredAt: new Date().toISOString()
    };
  } catch (err) {
    const codes = err?.response?.data?.extras?.result_codes || {};
    if (codes.transaction === 'tx_too_early') {
      return {
        recovered: false,
        errorCode: 'tx_too_early',
        resultCodes: codes,
        summary: 'Recovery time-lock (minTime) has not elapsed yet on Stellar validators.'
      };
    }
    throw err;
  }
}

/**
 * CAP-15 Fee-Bump Gasless USDC Cashout:
 * Completes the 100% Zero-XLM lifecycle!
 * A Contractor holding LITERALLY 0.0000000 XLM signs an inner USDC payment transaction,
 * and the Sponsor/Relayer wraps it with TransactionBuilder.buildFeeBumpTransaction so the
 * Sponsor pays the network fee while Contractor stays at 0.0000000 XLM.
 */
export async function executeFeeBumpUsdcTransfer({
  contractorSecret = null,
  signedInnerXdr = null,
  destinationPublicKey,
  sponsorSecret,
  usdcIssuerPublicKey,
  amount,
  memoText = 'Orbit:CAP15-FeeBump'
}) {
  const server = getServer();
  const sponsorKp = Keypair.fromSecret(sponsorSecret);
  let innerTx;

  if (signedInnerXdr) {
    innerTx = TransactionBuilder.fromXDR(signedInnerXdr, Networks.TESTNET);
  } else {
    if (!contractorSecret) throw new Error('contractorSecret or signedInnerXdr is required');
    const contractorKp = Keypair.fromSecret(contractorSecret);
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new Error('Cashout amount must be a positive number');
    }
    const asset = buildAsset('USDC', usdcIssuerPublicKey);
    const contractorAccount = await server.loadAccount(contractorKp.publicKey());

    innerTx = new TransactionBuilder(contractorAccount, {
      fee: String(Number(BASE_FEE)),
      networkPassphrase: Networks.TESTNET
    })
      .addOperation(
        Operation.payment({
          destination: destinationPublicKey,
          asset,
          amount: numericAmount.toFixed(7)
        })
      )
      .addMemo(Memo.text(String(memoText).slice(0, 28)))
      .setTimeout(120)
      .build();

    innerTx.sign(contractorKp);
  }

  const feeBumpTx = TransactionBuilder.buildFeeBumpTransaction(
    sponsorKp.publicKey(),
    String(Number(BASE_FEE) * 3),
    innerTx,
    Networks.TESTNET
  );
  feeBumpTx.sign(sponsorKp);

  const res = await server.submitTransaction(feeBumpTx);
  return {
    txHash: res.hash,
    innerTxHash: innerTx.hash().toString('hex'),
    ledger: res.ledger,
    feeSourcePublicKey: sponsorKp.publicKey(),
    destinationPublicKey: destinationPublicKey || null,
    amount: Number(amount).toFixed(7),
    explorerTxUrl: txExplorerUrl(res.hash),
    executedAt: new Date().toISOString()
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
