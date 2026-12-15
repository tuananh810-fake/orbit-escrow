#!/usr/bin/env node
/**
 * OrbitEscrow v3.1 MCP Server (Model Context Protocol over stdio JSON-RPC 2.0)
 * Enables autonomous AI coding agents (Claude Desktop, Cursor, Gemini CLI)
 * to create 2-of-3 Stellar Multi-Sig USDC Escrow Vaults, run live Horizon
 * security proofs, audit real GitHub code patches, prepare 1-of-3 partial XDRs,
 * execute non-custodial recovery, and perform CAP-15 Fee-Bump gasless cashouts.
 */
import readline from 'node:readline';
import crypto from 'node:crypto';
import {
  createMultiSigEscrowVault,
  executeFeeBumpUsdcTransfer,
  executeRecoveryXdr,
  getAccountState,
  preparePartialSettlementXdr,
  settleMultiSigVault,
  setupParticipantWorkspace,
  simulateAdversarialAttack
} from './src/stellar.js';
import { estimateFeeSavings, verifyDeliverable } from './src/verifier.js';
import { loadState, saveState } from './src/store.js';
import { X402_DEFAULT_AMOUNT_USDC, buildX402Challenge, verifyX402PaymentOnHorizon } from './src/x402.js';

export const MCP_TOOLS = [
  {
    name: 'stellar_bootstrap_workspace',
    description:
      'Fund Client, AI Oracle, and USDC Issuer on Stellar Testnet via Friendbot, onboard a 0-XLM Contractor via CAP-33 Sponsored Reserves, and mint 1,000 Testnet USDC to Client.',
    inputSchema: { type: 'object', properties: {}, required: [] }
  },
  {
    name: 'stellar_deploy_escrow_vault',
    description:
      'Deploy an isolated 2-of-3 Multi-Sig Stellar Escrow Vault (masterWeight=0, thresholds=2/2/2) funded with USDC or XLM plus a pre-signed time-locked recovery XDR.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        requirements: { type: 'string' },
        assetCode: { type: 'string', enum: ['USDC', 'XLM'] },
        amount: { type: 'number' },
        refundDelaySeconds: { type: 'number' }
      },
      required: ['title', 'requirements', 'amount']
    }
  },
  {
    name: 'stellar_run_redteam_attack',
    description:
      'Submit a real unauthorized transaction against Stellar Horizon Testnet (contractor_heist, client_rugpull, or early_recovery) to cryptographically verify tx_bad_auth / tx_too_early.',
    inputSchema: {
      type: 'object',
      properties: {
        escrowId: { type: 'string' },
        attackType: { type: 'string', enum: ['contractor_heist', 'client_rugpull', 'early_recovery'] }
      },
      required: ['escrowId', 'attackType']
    }
  },
  {
    name: 'stellar_prepare_partial_settlement',
    description:
      'True Zero-Custody Step 1: Audit a live GitHub commit/PR patch diff and return a 1-of-3 Partially-Signed XDR signed ONLY by the AI Oracle for external Contractor co-signing (e.g., Freighter Wallet).',
    inputSchema: {
      type: 'object',
      properties: {
        escrowId: { type: 'string' },
        deliverable: { type: 'string' },
        evidenceUrl: { type: 'string' }
      },
      required: ['escrowId', 'deliverable', 'evidenceUrl']
    }
  },
  {
    name: 'stellar_audit_github_and_settle',
    description:
      'Fetch live GitHub commit/PR patch diff, audit deliverable against milestone criteria, anchor SHA-256 receipt + Git SHA via manageData, and atomically co-sign 2-of-3 USDC/XLM settlement.',
    inputSchema: {
      type: 'object',
      properties: {
        escrowId: { type: 'string' },
        deliverable: { type: 'string' },
        evidenceUrl: { type: 'string' }
      },
      required: ['escrowId', 'deliverable', 'evidenceUrl']
    }
  },
  {
    name: 'stellar_execute_recovery',
    description:
      'Broadcast the pre-signed 2-of-3 time-locked Recovery XDR directly to Stellar Horizon to reclaim locked funds non-custodially after minTime expires.',
    inputSchema: {
      type: 'object',
      properties: {
        escrowId: { type: 'string' }
      },
      required: ['escrowId']
    }
  },
  {
    name: 'stellar_feebump_usdc_cashout',
    description:
      'CAP-15 Fee-Bump Gasless Cashout: Allow the 0.0000000-XLM Contractor to transfer settled USDC to a destination address while Sponsor pays the Stellar network fee.',
    inputSchema: {
      type: 'object',
      properties: {
        amount: { type: 'number' },
        destinationPublicKey: { type: 'string' }
      },
      required: ['amount']
    }
  },
  {
    name: 'stellar_get_vault_state',
    description: 'Inspect current Testnet workspace balances and deployed 2-of-3 Multi-Sig Escrow Vaults.',
    inputSchema: { type: 'object', properties: {}, required: [] }
  },
  {
    name: 'stellar_x402_paid_audit',
    description:
      'HTTP 402 (x402) Agentic Pay-Per-Audit on Stellar Testnet USDC: omit paymentTxHash to inspect the 0.01 USDC PAYMENT-REQUIRED challenge, or supply paymentTxHash to verify on-chain USDC payment and run a GitHub code-diff audit.',
    inputSchema: {
      type: 'object',
      properties: {
        paymentTxHash: { type: 'string' },
        title: { type: 'string' },
        requirements: { type: 'string' },
        deliverable: { type: 'string' },
        evidenceUrl: { type: 'string' }
      },
      required: []
    }
  }
];

export async function handleMcpRequest(msg) {
  const id = msg.id ?? null;

  if (msg.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'orbit-escrow-stellar-mcp', version: '3.1.0' }
      }
    };
  }

  if (msg.method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
  }

  if (msg.method === 'tools/call') {
    const { name, arguments: args = {} } = msg.params || {};
    const state = loadState();

    try {
      let payload;
      if (name === 'stellar_get_vault_state') {
        payload = {
          hasWorkspace: Boolean(state.wallets.client),
          clientPublicKey: state.wallets.client?.publicKey || null,
          contractorPublicKey: state.wallets.contractor?.publicKey || null,
          contractorBalanceXlm: state.wallets.contractor?.balanceXlm || null,
          contractorBalanceUsdc: state.wallets.contractor?.balanceUsdc || null,
          escrowsCount: state.escrows.length,
          escrows: state.escrows.map((e) => ({
            id: e.id,
            title: e.title,
            status: e.status,
            amount: e.amount,
            assetCode: e.assetCode,
            vaultPublicKey: e.vaultPublicKey
          }))
        };
      } else if (name === 'stellar_bootstrap_workspace') {
        state.wallets = { ...(await setupParticipantWorkspace()), feeBumpTransfers: [] };
        saveState(state);
        payload = {
          clientPublicKey: state.wallets.client.publicKey,
          clientUsdc: state.wallets.client.balanceUsdc,
          contractorPublicKey: state.wallets.contractor.publicKey,
          contractorXlm: state.wallets.contractor.balanceXlm,
          contractorSponsoredEntries: state.wallets.contractor.numSponsored,
          bootstrapTx: state.wallets.usdcBootstrapExplorerUrl
        };
      } else if (name === 'stellar_deploy_escrow_vault') {
        if (!state.wallets.client) throw new Error('Run stellar_bootstrap_workspace first');
        const escrowId = `esc_${crypto.randomBytes(4).toString('hex')}`;
        const vault = await createMultiSigEscrowVault({
          escrowId,
          clientSecret: state.wallets.client.secretKey,
          contractorPublicKey: state.wallets.contractor.publicKey,
          verifierSecret: state.wallets.verifier.secretKey,
          usdcIssuerPublicKey: state.wallets.usdcIssuer?.publicKey,
          assetCode: args.assetCode || 'USDC',
          amount: Number(args.amount),
          milestoneTitle: args.title,
          refundDelaySeconds: Number(args.refundDelaySeconds || 3600)
        });
        const escrow = {
          id: escrowId,
          title: args.title,
          requirements: args.requirements,
          assetCode: vault.assetCode,
          amount: vault.amount,
          contractorPublicKey: state.wallets.contractor.publicKey,
          status: 'LOCKED_2OF3',
          vaultPublicKey: vault.vaultPublicKey,
          vaultExplorerUrl: vault.vaultExplorerUrl,
          createTxHash: vault.createTxHash,
          createLedger: vault.createLedger,
          createExplorerUrl: vault.createExplorerUrl,
          quorum: vault.quorum,
          recovery: vault.recovery,
          savings: estimateFeeSavings(vault.assetCode === 'USDC' ? Number(args.amount) : Number(args.amount) * 0.12),
          redTeamProofs: [],
          verification: null,
          partialSettlement: null,
          settlement: null,
          recoveryExecution: null,
          createdAt: vault.createdAt
        };
        state.escrows.unshift(escrow);
        saveState(state);
        payload = { escrowId, vaultPublicKey: vault.vaultPublicKey, createTx: vault.createExplorerUrl };
      } else if (name === 'stellar_run_redteam_attack') {
        const escrow = state.escrows.find((e) => e.id === args.escrowId);
        if (!escrow) throw new Error('Escrow not found');
        payload = await simulateAdversarialAttack({
          attackType: args.attackType,
          vaultPublicKey: escrow.vaultPublicKey,
          attackerSecret:
            args.attackType === 'client_rugpull'
              ? state.wallets.client.secretKey
              : state.wallets.contractor.secretKey,
          destinationPublicKey:
            args.attackType === 'client_rugpull'
              ? state.wallets.client.publicKey
              : state.wallets.contractor.publicKey,
          assetCode: escrow.assetCode,
          usdcIssuerPublicKey: state.wallets.usdcIssuer?.publicKey,
          amount: escrow.amount,
          recoveryXdr: escrow.recovery?.xdr
        });
      } else if (name === 'stellar_prepare_partial_settlement') {
        const escrow = state.escrows.find((e) => e.id === args.escrowId);
        if (!escrow) throw new Error('Escrow not found');
        const verification = await verifyDeliverable({
          escrowId: escrow.id,
          milestoneTitle: escrow.title,
          requirements: escrow.requirements,
          deliverable: args.deliverable,
          evidenceUrl: args.evidenceUrl
        });
        escrow.verification = verification;
        if (!verification.approved) {
          saveState(state);
          payload = { approved: false, verification };
        } else {
          const partial = await preparePartialSettlementXdr({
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
          escrow.partialSettlement = partial;
          saveState(state);
          payload = { approved: true, verification, partialSettlement: partial };
        }
      } else if (name === 'stellar_audit_github_and_settle') {
        const escrow = state.escrows.find((e) => e.id === args.escrowId);
        if (!escrow) throw new Error('Escrow not found');
        const verification = await verifyDeliverable({
          escrowId: escrow.id,
          milestoneTitle: escrow.title,
          requirements: escrow.requirements,
          deliverable: args.deliverable,
          evidenceUrl: args.evidenceUrl
        });
        if (!verification.approved) {
          payload = { settled: false, verification };
        } else {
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
          escrow.verification = verification;
          escrow.settlement = settlement;
          const kState = await getAccountState(state.wallets.contractor.publicKey, state.wallets.usdcIssuer?.publicKey);
          state.wallets.contractor.balanceUsdc = kState.balanceUsdc;
          state.wallets.contractor.balanceXlm = kState.balanceXlm;
          saveState(state);
          payload = {
            settled: true,
            verification,
            settlement,
            contractorBalanceUsdc: kState.balanceUsdc,
            contractorBalanceXlm: kState.balanceXlm
          };
        }
      } else if (name === 'stellar_execute_recovery') {
        const escrow = state.escrows.find((e) => e.id === args.escrowId);
        if (!escrow) throw new Error('Escrow not found');
        const rec = await executeRecoveryXdr({ recoveryXdr: escrow.recovery?.xdr });
        if (rec.recovered) {
          escrow.status = 'REFUNDED_TIMELOCK';
          escrow.recoveryExecution = rec;
          saveState(state);
        }
        payload = rec;
      } else if (name === 'stellar_feebump_usdc_cashout') {
        if (!state.wallets.client || !state.wallets.contractor || !state.wallets.usdcIssuer) {
          throw new Error('Run stellar_bootstrap_workspace first');
        }
        const dest = args.destinationPublicKey || state.wallets.client.publicKey;
        const transfer = await executeFeeBumpUsdcTransfer({
          contractorSecret: state.wallets.contractor.secretKey,
          destinationPublicKey: dest,
          sponsorSecret: state.wallets.client.secretKey,
          usdcIssuerPublicKey: state.wallets.usdcIssuer.publicKey,
          amount: Number(args.amount)
        });
        const kState = await getAccountState(state.wallets.contractor.publicKey, state.wallets.usdcIssuer.publicKey);
        state.wallets.contractor.balanceUsdc = kState.balanceUsdc;
        state.wallets.contractor.balanceXlm = kState.balanceXlm;
        state.wallets.feeBumpTransfers = [transfer, ...(state.wallets.feeBumpTransfers || [])].slice(0, 12);
        saveState(state);
        payload = {
          transfer,
          contractorBalanceUsdc: kState.balanceUsdc,
          contractorBalanceXlm: kState.balanceXlm
        };
      } else if (name === 'stellar_x402_paid_audit') {
        const payTo = state.wallets.verifier?.publicKey || 'GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU';
        const usdcIssuer = state.wallets.usdcIssuer?.publicKey || null;
        if (!args.paymentTxHash) {
          const { challenge, headerValue } = buildX402Challenge({
            payTo,
            usdcIssuer,
            amountUsdc: X402_DEFAULT_AMOUNT_USDC,
            resource: '/api/x402/verify'
          });
          payload = { httpStatus: 402, paymentRequiredHeader: headerValue, x402: challenge };
        } else {
          const proof = await verifyX402PaymentOnHorizon({
            txHash: String(args.paymentTxHash),
            expectedDestination: payTo,
            minAmountUsdc: Number(X402_DEFAULT_AMOUNT_USDC),
            usdcIssuer
          });
          if (!proof.valid) {
            payload = { httpStatus: 402, valid: false, reason: proof.reason };
          } else {
            const verification = await verifyDeliverable({
              title: String(args.title || 'x402 Paid GitHub Audit'),
              requirements: String(args.requirements || 'Verify real code patch quality.'),
              deliverable: String(args.deliverable || ''),
              evidenceUrl: String(args.evidenceUrl || '')
            });
            payload = { httpStatus: 200, paid: true, payment: proof, verification };
          }
        }
      } else {
        throw new Error(`Unknown MCP tool: ${name}`);
      }

      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] }
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: { isError: true, content: [{ type: 'text', text: err.message || 'Tool execution error' }] }
      };
    }
  }

  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${msg.method}` } };
}

if (process.argv[1]?.endsWith('mcp-server.js')) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    try {
      const msg = JSON.parse(line);
      if (msg.id === undefined && msg.method?.startsWith('notifications/')) return;
      const resp = await handleMcpRequest(msg);
      process.stdout.write(JSON.stringify(resp) + '\n');
    } catch (err) {
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } }) + '\n'
      );
    }
  });
}
