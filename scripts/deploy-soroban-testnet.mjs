#!/usr/bin/env node
/**
 * Deploy & live-verify contracts/orbit-attestation (Soroban Rust WASM) on Stellar Testnet
 * using @stellar/stellar-sdk v14 — zero external CLI required.
 *
 * Outputs public Contract ID (C...), WASM hash, and live Stellar Expert Testnet links
 * to contracts/orbit-attestation/testnet-deployment.json (never stores secret keys).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as StellarSdk from "@stellar/stellar-sdk";

const {
  Address,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
  rpc,
} = StellarSdk;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WASM_PATH = path.join(
  ROOT,
  "contracts",
  "orbit-attestation",
  "target",
  "wasm32v1-none",
  "release",
  "orbit_attestation.wasm"
);
const OUT_JSON = path.join(ROOT, "contracts", "orbit-attestation", "testnet-deployment.json");
const RPC_URL = process.env.SOROBAN_RPC_URL || "https://soroban-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";

async function fundTestnet(publicKey) {
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Friendbot failed (${res.status}): ${txt.slice(0, 200)}`);
  }
}

async function submitAndWait(server, signedTx) {
  const send = await server.sendTransaction(signedTx);
  if (send.status === "ERROR") {
    throw new Error(`sendTransaction ERROR: ${JSON.stringify(send.errorResult || send)}`);
  }
  const hash = send.hash;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const tx = await server.getTransaction(hash);
    if (tx.status === "SUCCESS") return { hash, tx };
    if (tx.status === "FAILED") {
      throw new Error(`Transaction ${hash} FAILED: ${JSON.stringify(tx.resultXdr || tx)}`);
    }
  }
  throw new Error(`Timed out waiting for transaction ${hash}`);
}

async function runOp(server, signer, op) {
  const account = await server.getAccount(signer.publicKey());
  const built = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(60)
    .build();

  const prepared = await server.prepareTransaction(built);
  prepared.sign(signer);
  return submitAndWait(server, prepared);
}

async function main() {
  if (!fs.existsSync(WASM_PATH)) {
    throw new Error(`Compiled WASM not found at ${WASM_PATH}. Build with cargo --target wasm32v1-none --release first.`);
  }

  const wasmBytes = fs.readFileSync(WASM_PATH);
  const wasmSha256 = crypto.createHash("sha256").update(wasmBytes).digest("hex");
  const server = new rpc.Server(RPC_URL);

  const verifier = Keypair.random();
  console.log(`[1/5] Funding ephemeral Testnet verifier/deployer ${verifier.publicKey()} via Friendbot...`);
  await fundTestnet(verifier.publicKey());

  console.log(`[2/5] Uploading orbit_attestation.wasm (${wasmBytes.length} bytes, sha256=${wasmSha256.slice(0, 12)}...)...`);
  const uploadRes = await runOp(server, verifier, Operation.uploadContractWasm({ wasm: wasmBytes }));
  const wasmHashBuf = Buffer.from(wasmSha256, "hex");
  console.log(`      Upload TX: ${uploadRes.hash}`);

  console.log(`[3/5] Deploying OrbitAttestationContract instance on Stellar Testnet...`);
  const salt = crypto.randomBytes(32);
  const deployRes = await runOp(
    server,
    verifier,
    Operation.createCustomContract({
      address: Address.fromString(verifier.publicKey()),
      wasmHash: wasmHashBuf,
      salt,
    })
  );
  const returnVal = deployRes.tx.returnValue;
  const contractId = Address.fromScVal(returnVal).toString();
  console.log(`      Contract ID: ${contractId}`);
  console.log(`      Deploy TX  : ${deployRes.hash}`);

  console.log(`[4/5] Invoking record_attestation() on-chain for OrbitEscrow v3.3...`);
  const contract = new Contract(contractId);
  const escrowId = "orbit-v33-live-001";
  const vaultAddr = "GCW5LW72Z33OQ3I2V6DQKXXAUTIPV7LIRSDCQSYKYJYZTVQHQXCU3UNZ";
  const contractorAddr = "GAAIOD7EGKOPQEYZAL6KIVMMUT67SX7WVUFAEW6TYKCIAZE3URVXHMZJ";
  const receiptBytes = crypto.createHash("sha256").update("orbit-escrow-v33-live-attestation-d271e67").digest();
  const gitSha = "bc5e81c";

  const invokeRes = await runOp(
    server,
    verifier,
    contract.call(
      "record_attestation",
      nativeToScVal(escrowId, { type: "string" }),
      new Address(vaultAddr).toScVal(),
      new Address(contractorAddr).toScVal(),
      new Address(verifier.publicKey()).toScVal(),
      xdr.ScVal.scvBytes(receiptBytes),
      nativeToScVal(gitSha, { type: "string" }),
      nativeToScVal(2500000000n, { type: "i128" }),
      nativeToScVal(98, { type: "u32" })
    )
  );
  console.log(`      Attestation TX: ${invokeRes.hash}`);

  console.log(`[5/5] Read-only RPC simulation of total_attestations() & get_attestation()...`);
  const simAccount = await server.getAccount(verifier.publicKey());
  const readTx = new TransactionBuilder(simAccount, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call("total_attestations"))
    .setTimeout(30)
    .build();
  const simRes = await server.simulateTransaction(readTx);
  const totalCount = scValToNative(simRes.result.retval);
  console.log(`      total_attestations() => ${totalCount}`);

  const readRecTx = new TransactionBuilder(simAccount, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call("get_attestation", nativeToScVal(escrowId, { type: "string" })))
    .setTimeout(30)
    .build();
  const simRec = await server.simulateTransaction(readRecTx);
  const fetched = scValToNative(simRec.result.retval);

  const proof = {
    network: "Stellar Testnet",
    rpcUrl: RPC_URL,
    deployedAt: new Date().toISOString(),
    wasmSizeBytes: wasmBytes.length,
    wasmSha256,
    contractId,
    verifierPublicKey: verifier.publicKey(),
    uploadTxHash: uploadRes.hash,
    deployTxHash: deployRes.hash,
    attestationTxHash: invokeRes.hash,
    sampleEscrowId: escrowId,
    sampleGitSha: gitSha,
    totalAttestations: Number(totalCount),
    verifiedScore: Number(fetched?.score ?? 0),
    stellarExpertContract: `https://stellar.expert/explorer/testnet/contract/${contractId}`,
    stellarExpertDeployTx: `https://stellar.expert/explorer/testnet/tx/${deployRes.hash}`,
    stellarExpertAttestationTx: `https://stellar.expert/explorer/testnet/tx/${invokeRes.hash}`,
  };

  fs.writeFileSync(OUT_JSON, `${JSON.stringify(proof, null, 2)}\n`, "utf8");
  console.log("\n=== SOROBAN TESTNET DEPLOYMENT VERIFIED ===");
  console.log(JSON.stringify(proof, null, 2));
}

main().catch((err) => {
  console.error("DEPLOY FAILED:", err);
  process.exit(1);
});
