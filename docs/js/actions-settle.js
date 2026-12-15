    async function cosignAndBroadcast(escrowId, useFreighter = false) {
      const btn = document.getElementById(useFreighter ? 'btnFreighterSign' : 'btnLocalCosign');
      if (btn) { btn.disabled = true; btn.textContent = useFreighter ? 'Awaiting Freighter signature...' : 'Co-signing 2-of-3 & broadcasting...'; }
      try {
        const e = state.escrows.find((x) => x.id === escrowId);
        if (!e?.partialSettlement?.partialXdr) throw new Error('Prepare 1-of-3 Partial XDR first');

        let signedXdr = null;
        if (useFreighter) {
          signedXdr = await signXdrWithFreighter(e.partialSettlement.partialXdr);
        }

        if (RUNTIME_MODE === 'api') {
          const res = await fetch(`/api/escrows/${encodeURIComponent(escrowId)}/broadcast-cosigned`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(signedXdr ? { signedXdr } : { useLocalContractor: true })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          const idx = state.escrows.findIndex((x) => x.id === escrowId);
          if (idx >= 0) state.escrows[idx] = data.escrow;
          if (data.wallets) state.wallets = data.wallets;
        } else {
          const server = new StellarSdk.Horizon.Server(HORIZON_URL);
          const tx = StellarSdk.TransactionBuilder.fromXDR(signedXdr || e.partialSettlement.partialXdr, StellarSdk.Networks.TESTNET);
          if (!signedXdr) {
            tx.sign(StellarSdk.Keypair.fromSecret(secretKeys.contractor));
          }
          const r = await server.submitTransaction(tx);
          e.status = 'SETTLED_2OF3';
          e.settlement = {
            txHash: r.hash, ledger: r.ledger, coSigners: ['contractor', 'verifier'],
            signingMethod: useFreighter ? 'freighter-external' : 'local-contractor',
            receiptHash: e.partialSettlement.receiptHash, gitCommitSha: e.partialSettlement.gitCommitSha,
            explorerTxUrl: `${EXPLORER}/tx/${r.hash}`
          };
          await browserSyncBalances();
        }
        flowStep = 3;
        renderAll();
        notify('2-of-3 Multi-Sig Settlement finalized! 0-XLM Contractor received USDC with GitHub SHA anchored on-chain.');
      } catch (err) {
        notify(formatHorizonError(err, 'Co-sign broadcast failed'), true);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    async function mutualRelease(escrowId) {
      const btn = document.getElementById('btnMutual');
      if (btn) { btn.disabled = true; btn.textContent = 'Co-signing Client + Contractor...'; }
      try {
        if (RUNTIME_MODE === 'api') {
          const res = await fetch(`/api/escrows/${encodeURIComponent(escrowId)}/mutual-release`, { method: 'POST' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          const idx = state.escrows.findIndex((x) => x.id === escrowId);
          if (idx >= 0) state.escrows[idx] = data.escrow;
          state.wallets = data.wallets;
        } else {
          const e = state.escrows.find((x) => x.id === escrowId);
          const server = new StellarSdk.Horizon.Server(HORIZON_URL);
          const vAcc = await server.loadAccount(e.vaultPublicKey);
          const cKp = StellarSdk.Keypair.fromSecret(secretKeys.client);
          const kKp = StellarSdk.Keypair.fromSecret(secretKeys.contractor);
          const asset = e.assetCode === 'USDC' ? new StellarSdk.Asset('USDC', state.wallets.usdcIssuer.publicKey) : StellarSdk.Asset.native();
          const rh = await sha256Hex({ escrowId, mode: 'mutual', ts: Date.now() });
          const tx = new StellarSdk.TransactionBuilder(vAcc, { fee: String(Number(StellarSdk.BASE_FEE) * 4), networkPassphrase: StellarSdk.Networks.TESTNET })
            .addOperation(StellarSdk.Operation.manageData({ name: 'orbit:receipt', value: rh }))
            .addOperation(StellarSdk.Operation.manageData({ name: 'orbit:status', value: 'MUTUAL_2OF3_APPROVED' }))
            .addOperation(StellarSdk.Operation.payment({ destination: kKp.publicKey(), asset, amount: Number(e.amount).toFixed(7) }))
            .addMemo(StellarSdk.Memo.text(`Mutual:${e.id}`))
            .setTimeout(60).build();
          tx.sign(cKp, kKp);
          const r = await server.submitTransaction(tx);
          e.status = 'SETTLED_MUTUAL';
          e.settlement = { txHash: r.hash, ledger: r.ledger, coSigners: ['client', 'contractor'], receiptHash: rh, explorerTxUrl: `${EXPLORER}/tx/${r.hash}` };
          await browserSyncBalances();
        }
        renderAll();
        notify('Mutual 2-of-3 settlement confirmed (Client + Contractor) — zero Oracle lock-in proved!');
      } catch (err) {
        notify(formatHorizonError(err, 'Mutual release failed'), true);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    // LIVE NON-CUSTODIAL RECOVERY EXECUTION (Security Lab)
    async function executeRecovery(escrowId) {
      const btn = document.getElementById('btnRecover');
      if (btn) { btn.disabled = true; btn.textContent = 'Broadcasting Recovery XDR...'; }
      try {
        if (RUNTIME_MODE === 'api') {
          const res = await fetch(`/api/escrows/${encodeURIComponent(escrowId)}/recover`, { method: 'POST' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          if (!data.recovered) {
            notify(`Blocked by Stellar validators (${data.errorCode}): ${data.secondsRemaining}s remaining until minTime (${data.minTimeIso}).`, true);
            return;
          }
          const idx = state.escrows.findIndex((x) => x.id === escrowId);
          if (idx >= 0) state.escrows[idx] = data.escrow;
          if (data.wallets) state.wallets = data.wallets;
        } else {
          const e = state.escrows.find((x) => x.id === escrowId);
          const server = new StellarSdk.Horizon.Server(HORIZON_URL);
          try {
            const tx = StellarSdk.TransactionBuilder.fromXDR(e.recovery.xdr, StellarSdk.Networks.TESTNET);
            const r = await server.submitTransaction(tx);
            e.status = 'REFUNDED_TIMELOCK';
            e.recoveryExecution = { recovered: true, txHash: r.hash, ledger: r.ledger, explorerTxUrl: `${EXPLORER}/tx/${r.hash}` };
            await browserSyncBalances();
          } catch (err) {
            const codes = err?.response?.data?.extras?.result_codes || {};
            if (codes.transaction === 'tx_too_early') {
              const rem = Math.max(0, Math.ceil(e.recovery.minTimeUnix - Date.now() / 1000));
              notify(`Blocked by Stellar validators (tx_too_early): ${rem}s remaining until minTime.`, true);
              return;
            }
            throw err;
          }
        }
        renderAll();
        notify('Non-Custodial Recovery succeeded! 100% of locked funds returned to Client with zero Contractor signatures.');
      } catch (err) {
        notify(formatHorizonError(err, 'Recovery failed'), true);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    // CAP-15 FEE-BUMP GASLESS USDC CASHOUT (0.0000000 XLM Contractor transfers USDC!)
    async function runFeeBumpCashout(overrideAmount = null) {
      const btn = document.getElementById('btnFeeBump');
      if (btn) { btn.disabled = true; btn.textContent = 'Submitting CAP-15 Fee-Bump Tx...'; }
      try {
        const amount = Number(overrideAmount ?? document.getElementById('cashoutAmt')?.value ?? 50);
        const destinationPublicKey = document.getElementById('cashoutDest')?.value?.trim() || state.wallets.client.publicKey;
        if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a positive USDC amount');

        if (RUNTIME_MODE === 'api') {
          const res = await fetch('/api/wallets/feebump-cashout', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount, destinationPublicKey })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          state.wallets = data.wallets;
        } else {
          const server = new StellarSdk.Horizon.Server(HORIZON_URL);
          const kKp = StellarSdk.Keypair.fromSecret(secretKeys.contractor);
          const sKp = StellarSdk.Keypair.fromSecret(secretKeys.client);
          const usdc = new StellarSdk.Asset('USDC', state.wallets.usdcIssuer.publicKey);
          const kAcc = await server.loadAccount(kKp.publicKey());

          const innerTx = new StellarSdk.TransactionBuilder(kAcc, {
            fee: String(Number(StellarSdk.BASE_FEE)),
            networkPassphrase: StellarSdk.Networks.TESTNET
          })
            .addOperation(StellarSdk.Operation.payment({ destination: destinationPublicKey, asset: usdc, amount: amount.toFixed(7) }))
            .addMemo(StellarSdk.Memo.text('Orbit:CAP15-FeeBump'))
            .setTimeout(120).build();
          innerTx.sign(kKp);

          const fbTx = StellarSdk.TransactionBuilder.buildFeeBumpTransaction(
            sKp.publicKey(),
            String(Number(StellarSdk.BASE_FEE) * 3),
            innerTx,
            StellarSdk.Networks.TESTNET
          );
          fbTx.sign(sKp);
          const r = await server.submitTransaction(fbTx);
          state.wallets.feeBumpTransfers = [
            {
              txHash: r.hash, ledger: r.ledger, feeSourcePublicKey: sKp.publicKey(),
              destinationPublicKey, amount: amount.toFixed(7), explorerTxUrl: `${EXPLORER}/tx/${r.hash}`
            },
            ...(state.wallets.feeBumpTransfers || [])
          ];
          await browserSyncBalances();
        }
        renderAll();
        notify(`CAP-15 Fee-Bump confirmed! Sent ${amount.toFixed(2)} USDC while Contractor XLM balance stayed at ${Number(state.wallets.contractor.balanceXlm).toFixed(7)} XLM.`);
      } catch (err) {
        notify(formatHorizonError(err, 'Fee-Bump cashout failed'), true);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    async function runGuidedDemo() {
      const btn = document.getElementById('btnAutoDemo');
      btn.disabled = true;
      btn.textContent = 'Running Live Testnet Walkthrough...';
      try {
        switchView('escrow');
        if (!state.wallets.client) {
          notify('Step 1/5: Sponsoring 0-XLM Contractor via CAP-33 & minting 1,000 USDC...');
          await bootstrapWorkspace();
        }
        notify('Step 2/5: Locking 250 USDC in 2-of-3 Multi-Sig Vault (masterWeight=0)...');
        await deployVault();
        const e = activeEscrow();
        if (e && e.status === 'LOCKED_2OF3') {
          notify('Step 3/5: Proving Rogue Contractor Heist (1-of-3) & Premature Refund fail on Stellar Horizon...');
          await runAttack(e.id, 'contractor_heist');
          await runAttack(e.id, 'early_recovery');
          notify('Step 4/5: Auditing live GitHub code patch → Oracle signs 1-of-3 Partial XDR → Contractor co-signs 2-of-3...');
          const ok = await preparePartialSettlement(e.id);
          if (ok) {
            await cosignAndBroadcast(e.id, false);
            notify('Step 5/5: Executing CAP-15 Fee-Bump Gasless USDC Cashout (50 USDC sent with 0.0000000 XLM)...');
            await runFeeBumpCashout(50);
          }
        }
        notify('Guided Live Demo Complete! Full Zero-XLM lifecycle proved: CAP-33 Onboarding → 2-of-3 Co-Sign → CAP-15 Fee-Bump Cashout.');
      } catch (err) {
        notify(err.message || 'Guided demo error', true);
      } finally {
        btn.disabled = false;
        btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"/></svg> Run Guided Live Demo`;
      }
    }

    document.addEventListener('keydown', (ev) => {
      const tag = (ev.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (ev.key === '1') switchView('escrow');
      else if (ev.key === '2') switchView('security');
      else if (ev.key === '3') switchView('ledger');
    });

    function syncRailDrawer() {
      const drawer = document.getElementById('railDrawer');
      if (!drawer) return;
      if (window.innerWidth > 900) drawer.setAttribute('open', '');
      else drawer.removeAttribute('open');
    }

    async function init() {
      syncRailDrawer();
      const mq = window.matchMedia('(max-width: 900px)');
      if (mq.addEventListener) mq.addEventListener('change', syncRailDrawer);

      const params = new URLSearchParams(window.location.search);
      const auditParam = (params.get('audit') || '').trim();
      const auditInput = document.getElementById('auditVaultInput');
      if (auditInput) {
        auditInput.addEventListener('input', () => {
          auditInput.dataset.userEdited = '1';
          const out = document.getElementById('vaultAuditResult');
          if (out) out.innerHTML = '';
        });
      }

      const initialHash = auditParam ? 'ledger' : window.location.hash.replace('#', '');
      if (['escrow', 'security', 'ledger'].includes(initialHash)) {
        currentView = initialHash;
        for (const v of ['escrow', 'security', 'ledger']) {
          document.getElementById('view-' + v).className = 'view' + (v === currentView ? ' active' : '');
          document.getElementById('nav-' + v).className = 'nav-btn' + (v === currentView ? ' active' : '');
        }
      }
      const isStaticHost = /(^|\.)github\.io$/i.test(window.location.hostname);
      if (!isStaticHost) {
        try {
          const r = await fetch('/api/health');
          if (r.ok) {
            const info = await r.json();
            if (info.status === 'ok') {
              RUNTIME_MODE = 'api';
              document.getElementById('runtimeLabel').textContent = 'Node API';
              state = await (await fetch('/api/state')).json();
              if (activeEscrow()) flowStep = 3;
              else if (state.wallets.client) flowStep = 2;
              renderAll();
              if (auditParam) {
                if (auditInput) auditInput.dataset.userEdited = '1';
                runIndependentVaultAudit(auditParam);
              }
              return;
            }
          }
        } catch {}
      }
      RUNTIME_MODE = 'browser';
      document.getElementById('runtimeLabel').textContent = 'Browser Testnet';
      renderAll();
      if (auditParam) {
        if (auditInput) auditInput.dataset.userEdited = '1';
        runIndependentVaultAudit(auditParam);
      }
    }

    init();
