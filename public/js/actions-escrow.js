    // ==================== UNIFIED ACTIONS ====================
    async function bootstrapWorkspace() {
      const btn = document.getElementById('btnBootstrap');
      if (btn) { btn.disabled = true; btn.textContent = 'Sponsoring 0-XLM Contractor & minting 1,000 USDC (~10s)...'; }
      try {
        if (RUNTIME_MODE === 'api') {
          const res = await fetch('/api/wallets/setup', { method: 'POST' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          state.wallets = data.wallets;
        } else {
          const [client, verifier, usdcIssuer] = await Promise.all([
            browserFund('client'), browserFund('verifier'), browserFund('usdcIssuer')
          ]);
          const kKp = StellarSdk.Keypair.random();
          secretKeys.contractor = kKp.secret();
          const contractor = {
            role: 'contractor', publicKey: kKp.publicKey(), sponsoredZeroXlm: true, numSponsored: 3,
            balanceXlm: '0.0000000', balanceUsdc: '0.0000000', explorerAccountUrl: `${EXPLORER}/account/${kKp.publicKey()}`
          };
          const server = new StellarSdk.Horizon.Server(HORIZON_URL);
          const cKp = StellarSdk.Keypair.fromSecret(secretKeys.client);
          const iKp = StellarSdk.Keypair.fromSecret(secretKeys.usdcIssuer);
          const usdc = new StellarSdk.Asset('USDC', usdcIssuer.publicKey);
          const cAcc = await server.loadAccount(client.publicKey);
          const tx = new StellarSdk.TransactionBuilder(cAcc, { fee: String(Number(StellarSdk.BASE_FEE) * 7), networkPassphrase: StellarSdk.Networks.TESTNET })
            .addOperation(StellarSdk.Operation.beginSponsoringFutureReserves({ source: client.publicKey, sponsoredId: contractor.publicKey }))
            .addOperation(StellarSdk.Operation.createAccount({ source: client.publicKey, destination: contractor.publicKey, startingBalance: '0' }))
            .addOperation(StellarSdk.Operation.changeTrust({ source: contractor.publicKey, asset: usdc }))
            .addOperation(StellarSdk.Operation.endSponsoringFutureReserves({ source: contractor.publicKey }))
            .addOperation(StellarSdk.Operation.changeTrust({ source: client.publicKey, asset: usdc }))
            .addOperation(StellarSdk.Operation.payment({ source: usdcIssuer.publicKey, destination: client.publicKey, asset: usdc, amount: '1000.0000000' }))
            .addMemo(StellarSdk.Memo.text('Orbit:CAP33+USDC'))
            .setTimeout(60).build();
          tx.sign(cKp, kKp, iKp);
          const r = await server.submitTransaction(tx);
          state.wallets = {
            client, contractor, verifier, usdcIssuer,
            usdcBootstrapTxHash: r.hash, usdcBootstrapLedger: r.ledger,
            usdcBootstrapExplorerUrl: `${EXPLORER}/tx/${r.hash}`,
            feeBumpTransfers: []
          };
          await browserSyncBalances();
        }
        flowStep = 2;
        renderAll();
        notify('CAP-33 workspace ready: Contractor onboarded with 0.0000000 XLM and Client holds 1,000 USDC.');
      } catch (err) {
        notify(err.message || 'Bootstrap failed', true);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    async function refreshWorkspace() {
      try {
        if (!state.wallets.client) throw new Error('Bootstrap workspace first');
        if (RUNTIME_MODE === 'api') {
          const r = await fetch('/api/wallets/refresh');
          const d = await r.json();
          if (!r.ok) throw new Error(d.error);
          state.wallets = d.wallets;
        } else {
          await browserSyncBalances();
        }
        renderAll();
        notify('Synced live balances from Stellar Horizon Testnet.');
      } catch (err) {
        notify(err.message, true);
      }
    }

    async function deployVault() {
      const btn = document.getElementById('btnDeployVault');
      if (btn) { btn.disabled = true; btn.textContent = 'Deploying 2-of-3 Vault (masterWeight=0)...'; }
      try {
        const title = document.getElementById('escTitle')?.value.trim() || 'Build 2-of-3 Multi-Sig USDC Vault & Red-Team Proofs';
        const requirements = document.getElementById('escReqs')?.value.trim() || 'Implement 2-of-3 Multi-Sig USDC Vault with masterWeight=0, Red-Team tx_bad_auth tests, and browser-native GitHub Pages demo.';
        const assetCode = document.getElementById('escAsset')?.value || 'USDC';
        const amount = Number(document.getElementById('escAmount')?.value || 250);
        const refundDelaySeconds = Number(document.getElementById('escDelay')?.value || 3600);
        const useFreighter = document.getElementById('useFreighterSigner')?.checked && freighterAddress;
        const contractorPublicKey = useFreighter ? freighterAddress : state.wallets.contractor.publicKey;

        if (RUNTIME_MODE === 'api') {
          const res = await fetch('/api/escrows', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, requirements, assetCode, amount, refundDelaySeconds, contractorPublicKey })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          state.escrows.unshift(data.escrow);
          selectedEscrowId = data.escrow.id;
          state.wallets = data.wallets;
        } else {
          const server = new StellarSdk.Horizon.Server(HORIZON_URL);
          const cKp = StellarSdk.Keypair.fromSecret(secretKeys.client);
          const vKp = StellarSdk.Keypair.fromSecret(secretKeys.verifier);
          const vaultKp = StellarSdk.Keypair.random();
          const escrowId = 'esc_' + Math.random().toString(16).slice(2, 10);
          const asset = assetCode === 'USDC' ? new StellarSdk.Asset('USDC', state.wallets.usdcIssuer.publicKey) : StellarSdk.Asset.native();
          const fmtAmt = amount.toFixed(7);
          const startingBalance = assetCode === 'XLM' ? (VAULT_RESERVE_XLM + amount).toFixed(7) : VAULT_RESERVE_XLM.toFixed(7);
          const cAcc = await server.loadAccount(cKp.publicKey());

          let b = new StellarSdk.TransactionBuilder(cAcc, { fee: String(Number(StellarSdk.BASE_FEE) * 10), networkPassphrase: StellarSdk.Networks.TESTNET })
            .addOperation(StellarSdk.Operation.createAccount({ destination: vaultKp.publicKey(), startingBalance }));
          if (assetCode === 'USDC') {
            b = b
              .addOperation(StellarSdk.Operation.changeTrust({ source: vaultKp.publicKey(), asset }))
              .addOperation(StellarSdk.Operation.payment({ source: cKp.publicKey(), destination: vaultKp.publicKey(), asset, amount: fmtAmt }));
          }
          const setupTx = b
            .addOperation(StellarSdk.Operation.manageData({ source: vaultKp.publicKey(), name: 'orbit:escrow_id', value: escrowId }))
            .addOperation(StellarSdk.Operation.setOptions({ source: vaultKp.publicKey(), signer: { ed25519PublicKey: cKp.publicKey(), weight: 1 } }))
            .addOperation(StellarSdk.Operation.setOptions({ source: vaultKp.publicKey(), signer: { ed25519PublicKey: contractorPublicKey, weight: 1 } }))
            .addOperation(StellarSdk.Operation.setOptions({ source: vaultKp.publicKey(), signer: { ed25519PublicKey: vKp.publicKey(), weight: 1 } }))
            .addOperation(StellarSdk.Operation.setOptions({ source: vaultKp.publicKey(), masterWeight: 0, lowThreshold: 2, medThreshold: 2, highThreshold: 2 }))
            .addMemo(StellarSdk.Memo.text(`Vault:${escrowId}`))
            .setTimeout(60).build();
          setupTx.sign(cKp, vaultKp);
          const setupRes = await server.submitTransaction(setupTx);

          const vAcc = await server.loadAccount(vaultKp.publicKey());
          const minTimeUnix = Math.floor(Date.now() / 1000) + Math.max(10, refundDelaySeconds);
          const recTx = new StellarSdk.TransactionBuilder(vAcc, {
            fee: String(Number(StellarSdk.BASE_FEE) * 3), networkPassphrase: StellarSdk.Networks.TESTNET,
            timebounds: { minTime: String(minTimeUnix), maxTime: '0' }
          })
            .addOperation(StellarSdk.Operation.manageData({ name: 'orbit:status', value: 'REFUNDED_TIMELOCK' }))
            .addOperation(StellarSdk.Operation.payment({ destination: cKp.publicKey(), asset, amount: fmtAmt }))
            .addMemo(StellarSdk.Memo.text(`Recover:${escrowId}`)).build();
          recTx.sign(cKp, vKp);
          const xdr = recTx.toEnvelope().toXDR('base64');

          state.escrows.unshift({
            id: escrowId, title, requirements, assetCode, amount: fmtAmt, contractorPublicKey,
            status: 'LOCKED_2OF3',
            vaultPublicKey: vaultKp.publicKey(), vaultExplorerUrl: `${EXPLORER}/account/${vaultKp.publicKey()}`,
            createTxHash: setupRes.hash, createLedger: setupRes.ledger, createExplorerUrl: `${EXPLORER}/tx/${setupRes.hash}`,
            recovery: { minTimeUnix, minTimeIso: new Date(minTimeUnix * 1000).toISOString(), xdr, labDecodeUrl: `https://lab.stellar.org/xdr/view?input=${encodeURIComponent(xdr)}&type=TransactionEnvelope` },
            redTeamProofs: [], verification: null, partialSettlement: null, settlement: null, recoveryExecution: null
          });
          selectedEscrowId = escrowId;
          await browserSyncBalances();
        }
        flowStep = 3;
        renderAll();
        notify(`Locked ${amount} ${assetCode} in 2-of-3 Multi-Sig Vault (masterWeight=0) on Stellar Testnet.`);
      } catch (err) {
        notify(err.message || 'Vault deployment failed', true);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    async function runAttack(escrowId, attackType, btn) {
      if (btn) { btn.disabled = true; btn.textContent = 'Testing...'; }
      try {
        let proof;
        if (RUNTIME_MODE === 'api') {
          const res = await fetch(`/api/escrows/${encodeURIComponent(escrowId)}/simulate-attack`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ attackType })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          proof = data.proof;
          const idx = state.escrows.findIndex((x) => x.id === escrowId);
          if (idx >= 0) state.escrows[idx] = data.escrow;
        } else {
          const e = state.escrows.find((x) => x.id === escrowId);
          if (attackType === 'early_recovery' && e?.recovery?.minTimeUnix && (Date.now() / 1000) >= e.recovery.minTimeUnix) {
            notify('Recovery time-lock has already expired — click "Execute Non-Custodial Recovery Now" below to claim the refund, or deploy a vault with a longer Recovery Lock to test tx_too_early.', true);
            return;
          }
          const server = new StellarSdk.Horizon.Server(HORIZON_URL);
          let submittedRes = null;
          try {
            if (attackType === 'early_recovery') {
              submittedRes = await server.submitTransaction(StellarSdk.TransactionBuilder.fromXDR(e.recovery.xdr, StellarSdk.Networks.TESTNET));
            } else {
              const vAcc = await server.loadAccount(e.vaultPublicKey);
              const kp = StellarSdk.Keypair.fromSecret(attackType === 'client_rugpull' ? secretKeys.client : secretKeys.contractor);
              const dest = attackType === 'client_rugpull' ? state.wallets.client.publicKey : state.wallets.contractor.publicKey;
              const asset = e.assetCode === 'USDC' ? new StellarSdk.Asset('USDC', state.wallets.usdcIssuer.publicKey) : StellarSdk.Asset.native();
              const tx = new StellarSdk.TransactionBuilder(vAcc, { fee: String(Number(StellarSdk.BASE_FEE) * 2), networkPassphrase: StellarSdk.Networks.TESTNET })
                .addOperation(StellarSdk.Operation.payment({ destination: dest, asset, amount: Number(e.amount).toFixed(7) }))
                .setTimeout(60).build();
              tx.sign(kp);
              submittedRes = await server.submitTransaction(tx);
            }
          } catch (err) {
            const codes = err?.response?.data?.extras?.result_codes;
            if (!codes) throw err;
            proof = { attackType, blocked: true, resultCodes: codes };
            e.redTeamProofs = [proof, ...(e.redTeamProofs || []).filter((x) => x.attackType !== attackType)];
          }
          if (submittedRes) {
            if (attackType === 'early_recovery') {
              e.status = 'REFUNDED_TIMELOCK';
              e.recoveryExecution = { recovered: true, txHash: submittedRes.hash, ledger: submittedRes.ledger, explorerTxUrl: `${EXPLORER}/tx/${submittedRes.hash}` };
              await browserSyncBalances();
              renderAll();
              notify('Time-lock had already expired on Stellar validators — Recovery XDR executed on-chain and refunded Client.', true);
              return;
            }
            throw new Error('Attack transaction was unexpectedly accepted by Horizon!');
          }
        }
        renderAll();
        notify(`Verified on-chain: Stellar Horizon rejected ${attackType} with ${proof.resultCodes?.transaction || 'error'}.`);
      } catch (err) {
        notify(err.message, true);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    // TRUE ZERO-CUSTODY STEP 1: Oracle audits GitHub patch diff & signs ONLY 1-of-3 Partial XDR
    async function preparePartialSettlement(escrowId) {
      const btn = document.getElementById('btnPrepare');
      if (btn) { btn.disabled = true; btn.textContent = 'Auditing GitHub patch & signing 1-of-3 XDR...'; }
      try {
        const deliverable = document.getElementById('delivText')?.value || 'Implemented 2-of-3 Multi-Sig USDC Vault with masterWeight=0, live Red-Team tx_bad_auth and tx_too_early proofs, and browser-native GitHub Pages demo.';
        const evidenceUrl = document.getElementById('evidUrl')?.value || DEFAULT_COMMIT_URL;
        const geminiApiKey = document.getElementById('geminiKey')?.value?.trim() || '';

        if (RUNTIME_MODE === 'api') {
          const res = await fetch(`/api/escrows/${encodeURIComponent(escrowId)}/prepare-settlement`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deliverable, evidenceUrl, geminiApiKey })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          const idx = state.escrows.findIndex((x) => x.id === escrowId);
          if (idx >= 0) state.escrows[idx] = data.escrow;
          renderAll();
          if (!data.approved) {
            notify(`Audit rejected (${data.verification.score}/100): ${data.verification.summary}`, true);
            return false;
          }
          notify(`1-of-3 Partial XDR signed by AI Oracle (${data.verification.score}/100). Ready for Contractor co-signature!`);
          return true;
        } else {
          const e = state.escrows.find((x) => x.id === escrowId);
          const ver = await browserVerify({ escrowId, milestoneTitle: e.title, requirements: e.requirements, deliverable, evidenceUrl, geminiApiKey });
          e.verification = { ...ver, deliverable, evidenceUrl };
          if (!ver.approved) {
            e.partialSettlement = null;
            renderAll();
            notify(`Audit rejected (${ver.score}/100): ${ver.summary}`, true);
            return false;
          }
          const server = new StellarSdk.Horizon.Server(HORIZON_URL);
          const vAcc = await server.loadAccount(e.vaultPublicKey);
          const vKp = StellarSdk.Keypair.fromSecret(secretKeys.verifier);
          const destPk = e.contractorPublicKey || state.wallets.contractor.publicKey;
          const asset = e.assetCode === 'USDC' ? new StellarSdk.Asset('USDC', state.wallets.usdcIssuer.publicKey) : StellarSdk.Asset.native();
          const verdictLabel = `AI_2OF3:${ver.score}/100:${ver.mode}`.slice(0, 64);

          let b = new StellarSdk.TransactionBuilder(vAcc, { fee: String(Number(StellarSdk.BASE_FEE) * 5), networkPassphrase: StellarSdk.Networks.TESTNET })
            .addOperation(StellarSdk.Operation.manageData({ name: 'orbit:receipt', value: ver.receiptHash }))
            .addOperation(StellarSdk.Operation.manageData({ name: 'orbit:status', value: verdictLabel }));
          if (ver.gitCommitSha) {
            b = b.addOperation(StellarSdk.Operation.manageData({ name: 'orbit:git_sha', value: ver.gitCommitSha }));
          }
          const tx = b
            .addOperation(StellarSdk.Operation.payment({ destination: destPk, asset, amount: Number(e.amount).toFixed(7) }))
            .addMemo(StellarSdk.Memo.text(`Settle:${e.id}`))
            .setTimeout(300).build();
          tx.sign(vKp); // ONLY 1-of-3 signature!
          const partialXdr = tx.toEnvelope().toXDR('base64');

          e.partialSettlement = {
            partialXdr,
            signaturesCount: tx.signatures.length,
            requiredSignatures: 2,
            signedByRole: 'verifier',
            verdictLabel,
            receiptHash: ver.receiptHash,
            gitCommitSha: ver.gitCommitSha,
            labDecodeUrl: `https://lab.stellar.org/xdr/view?input=${encodeURIComponent(partialXdr)}&type=TransactionEnvelope`
          };
          renderAll();
          notify(`1-of-3 Partial XDR signed by AI Oracle (${ver.score}/100). Ready for Contractor co-signature!`);
          return true;
        }
      } catch (err) {
        notify(err.message || 'Partial XDR preparation failed', true);
        return false;
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    // TRUE ZERO-CUSTODY STEP 2: Co-Sign with Freighter Wallet OR Local Contractor Key & Broadcast
