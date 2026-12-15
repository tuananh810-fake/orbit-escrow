import {
  Asset,
  BASE_FEE,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder
} from '@stellar/stellar-sdk';
import {
  VAULT_BASE_RESERVE_XLM,
  accountExplorerUrl,
  buildAsset,
  createAndFundAccount,
  getAccountState,
  getServer,
  txExplorerUrl
} from './horizon-audit.js';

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
    .addOperation(Operation.beginSponsoringFutureReserves({ source: client.publicKey, sponsoredId: contractor.publicKey }))
    .addOperation(Operation.createAccount({ source: client.publicKey, destination: contractor.publicKey, startingBalance: '0' }))
    .addOperation(Operation.changeTrust({ source: contractor.publicKey, asset: usdcAsset }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: contractor.publicKey }))
    .addOperation(Operation.changeTrust({ source: client.publicKey, asset: usdcAsset }))
    .addOperation(Operation.payment({ source: usdcIssuer.publicKey, destination: client.publicKey, asset: usdcAsset, amount: '1000.0000000' }))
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
      .addOperation(Operation.changeTrust({ source: vaultKp.publicKey(), asset }))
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
    .addOperation(Operation.manageData({ source: vaultKp.publicKey(), name: 'orbit:escrow_id', value: String(escrowId).slice(0, 64) }))
    .addOperation(Operation.setOptions({ source: vaultKp.publicKey(), signer: { ed25519PublicKey: clientKp.publicKey(), weight: 1 } }))
    .addOperation(Operation.setOptions({ source: vaultKp.publicKey(), signer: { ed25519PublicKey: contractorPublicKey, weight: 1 } }))
    .addOperation(Operation.setOptions({ source: vaultKp.publicKey(), signer: { ed25519PublicKey: verifierKp.publicKey(), weight: 1 } }))
    .addOperation(Operation.setOptions({ source: vaultKp.publicKey(), masterWeight: 0, lowThreshold: 2, medThreshold: 2, highThreshold: 2 }))
    .addMemo(Memo.text(safeMemo))
    .setTimeout(60);

  const setupTx = builder.build();
  setupTx.sign(clientKp, vaultKp);
  const setupRes = await server.submitTransaction(setupTx);

  const vaultAccount = await server.loadAccount(vaultKp.publicKey());
  const delaySec = Math.max(10, Math.round(Number(refundDelaySeconds) || 3600));
  const minTimeUnix = Math.floor(Date.now() / 1000) + delaySec;

  const recoveryTx = new TransactionBuilder(vaultAccount, {
    fee: String(Number(BASE_FEE) * 3),
    networkPassphrase: Networks.TESTNET,
    timebounds: { minTime: String(minTimeUnix), maxTime: '0' }
  })
    .addOperation(Operation.manageData({ name: 'orbit:status', value: 'REFUNDED_TIMELOCK' }))
    .addOperation(
      Operation.payment({ destination: clientKp.publicKey(), asset, amount: formattedAmount })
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
