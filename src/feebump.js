import {
  BASE_FEE,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder
} from '@stellar/stellar-sdk';
import { buildAsset, getServer, txExplorerUrl } from './horizon-audit.js';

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
