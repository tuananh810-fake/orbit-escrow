    const SOROBAN_RPC_URL = 'https://soroban-testnet.stellar.org';
    const SOROBAN_CONTRACT_ID = 'CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4';
    const SOROBAN_SAMPLE_ESCROW_ID = 'orbit-v33-live-001';
    const X402_SAMPLE_SETTLEMENT_TX = '55dce4ae16cc14ae37f25d381eba9ded7fa9dda93691f4a97c791fdf25d0c6c2';
    const SIMULATION_SOURCE_PK = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

    function bytesToHex(val) {
      if (!val) return null;
      if (typeof val === 'string') return val;
      const arr = val instanceof Uint8Array ? val : Array.isArray(val) ? val : null;
      if (!arr) return null;
      return Array.from(arr, (b) => Number(b).toString(16).padStart(2, '0')).join('');
    }

    function encodeBase64Utf8(str) {
      const bytes = new TextEncoder().encode(str);
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    }

    function copyX402Challenge() {
      const challenge = {
        x402Version: 1,
        scheme: 'stellar-testnet-usdc',
        network: 'stellar:testnet',
        amount: '0.01',
        asset: 'USDC:TESTNET',
        payTo: state.wallets.verifier?.publicKey || SAMPLE_VERIFIED_VAULT,
        resource: '/api/x402/verify',
        sorobanContractId: SOROBAN_CONTRACT_ID
      };
      copyText(JSON.stringify(challenge, null, 2), 'HTTP 402 (x402) challenge JSON');
    }

    async function verifySorobanContractLive(overrideEscrowId = null) {
      const input = document.getElementById('sorobanEscrowInput');
      const out = document.getElementById('sorobanVerifyResult');
      const btn = document.getElementById('btnVerifySoroban');
      const escrowId = String(overrideEscrowId ?? input?.value ?? SOROBAN_SAMPLE_ESCROW_ID).trim() || SOROBAN_SAMPLE_ESCROW_ID;
      if (input && overrideEscrowId) input.value = overrideEscrowId;
      if (btn) { btn.disabled = true; btn.textContent = 'Querying Soroban RPC...'; }
      out.innerHTML = `<div class="hint mono" style="font-size:0.78rem;color:var(--ink-muted);">Simulating total_attestations() &amp; get_attestation("${esc(escrowId)}") on ${SOROBAN_RPC_URL}...</div>`;

      try {
        let data;
        if (RUNTIME_MODE === 'api') {
          const r = await fetch(`/api/soroban/state?escrowId=${encodeURIComponent(escrowId)}`);
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || 'Soroban RPC query failed');
          data = d;
        } else {
          const rpcServer = new StellarSdk.rpc.Server(SOROBAN_RPC_URL);
          const contract = new StellarSdk.Contract(SOROBAN_CONTRACT_ID);
          const dummy = new StellarSdk.Account(SIMULATION_SOURCE_PK, '0');

          const countTx = new StellarSdk.TransactionBuilder(dummy, { fee: '100', networkPassphrase: StellarSdk.Networks.TESTNET })
            .addOperation(contract.call('total_attestations'))
            .setTimeout(30).build();
          const attTx = new StellarSdk.TransactionBuilder(dummy, { fee: '100', networkPassphrase: StellarSdk.Networks.TESTNET })
            .addOperation(contract.call('get_attestation', StellarSdk.nativeToScVal(escrowId, { type: 'string' })))
            .setTimeout(30).build();

          const [countSim, attSim] = await Promise.all([
            rpcServer.simulateTransaction(countTx),
            rpcServer.simulateTransaction(attTx)
          ]);
          if (!countSim?.result?.retval) {
            throw new Error(countSim?.error || 'Soroban RPC simulation failed');
          }
          const totalAttestations = Number(StellarSdk.scValToNative(countSim.result.retval));
          const rawAtt = attSim?.result?.retval ? StellarSdk.scValToNative(attSim.result.retval) : null;
          const amountStroops = rawAtt?.amount_stroops != null ? String(rawAtt.amount_stroops) : null;
          const ledgerTs = rawAtt?.ledger_timestamp != null ? Number(rawAtt.ledger_timestamp) : null;

          data = {
            network: 'Stellar Testnet (Protocol 30)',
            rpcUrl: SOROBAN_RPC_URL,
            contractId: SOROBAN_CONTRACT_ID,
            explorerContractUrl: `${EXPLORER}/contract/${SOROBAN_CONTRACT_ID}`,
            latestLedger: Number(countSim.latestLedger || attSim?.latestLedger || 0),
            escrowId,
            totalAttestations,
            found: Boolean(rawAtt),
            attestation: rawAtt ? {
              vault: String(rawAtt.vault),
              contractor: String(rawAtt.contractor),
              verifier: String(rawAtt.verifier),
              gitSha: String(rawAtt.git_sha),
              score: Number(rawAtt.score),
              amountStroops,
              amountUsdc: (Number(amountStroops) / 1e7).toFixed(7),
              receiptSha256: bytesToHex(rawAtt.receipt_sha256),
              ledgerTimestamp: ledgerTs,
              ledgerTimestampIso: ledgerTs ? new Date(ledgerTs * 1000).toISOString() : null
            } : null
          };
        }

        const att = data.attestation;
        const receiptOk = Boolean(att && /^[0-9a-f]{64}$/.test(att.receiptSha256 || ''));
        const badge = data.found
          ? `<span class="tag tag-ok mono">✓ LIVE SOROBAN P30 · Ledger #${esc(data.latestLedger)}</span>`
          : `<span class="tag tag-warn mono">Contract Live (Ledger #${esc(data.latestLedger)}) · ID Not Found</span>`;
        const card = (label, val, ok) => `
          <div class="audit-check">
            <span>${label}</span>
            <span class="${ok ? 'audit-pass' : 'audit-fail'} mono">${esc(val)}</span>
          </div>`;

        out.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
            ${badge}
            <span class="mono" style="font-size:0.75rem;color:var(--ink-secondary);">
              Direct RPC: soroban-testnet.stellar.org · <a href="${esc(data.explorerContractUrl)}" target="_blank" rel="noreferrer">Contract ↗</a>
            </span>
          </div>
          <div class="soroban-grid">
            ${card('Contract State (Testnet RPC)', '✓ LIVE', true)}
            ${card('total_attestations()', `✓ ${data.totalAttestations} on-chain`, data.totalAttestations > 0)}
            ${card('Attestation Score', att ? `✓ ${att.score} / 100` : '— Not recorded', Boolean(att))}
            ${card('SHA-256 Receipt Anchor', receiptOk ? '✓ 64-hex verified' : '— None', receiptOk)}
          </div>
          ${att ? `
            <div class="kv-list" style="margin-top:10px;margin-bottom:0;">
              <div class="kv-row"><span class="kv-key">escrow_id</span><span class="kv-val mono">${esc(data.escrowId)}</span></div>
              <div class="kv-row"><span class="kv-key">amount_stroops</span><span class="kv-val mono">${Number(att.amountUsdc).toFixed(2)} USDC (${esc(att.amountStroops)} stroops)</span></div>
              <div class="kv-row"><span class="kv-key">git_sha</span><span class="kv-val mono">${esc(att.gitSha)}</span></div>
              <div class="kv-row"><span class="kv-key">vault</span><span class="kv-val mono"><a href="${EXPLORER}/account/${esc(att.vault)}" target="_blank" rel="noreferrer">${shortKey(att.vault)} ↗</a></span></div>
              <div class="kv-row"><span class="kv-key">verifier</span><span class="kv-val mono"><a href="${EXPLORER}/account/${esc(att.verifier)}" target="_blank" rel="noreferrer">${shortKey(att.verifier)} ↗</a></span></div>
              <div class="kv-row">
                <span class="kv-key">receipt_sha256</span>
                <span class="kv-val mono" style="font-size:0.74rem;">
                  ${esc((att.receiptSha256 || '').slice(0, 22))}…
                  <button type="button" class="btn-link" style="margin-left:6px;font-size:0.74rem;" onclick="copyText('${esc(att.receiptSha256 || '')}','Soroban receipt_sha256')">Copy</button>
                </span>
              </div>
              ${att.ledgerTimestampIso ? `<div class="kv-row"><span class="kv-key">ledger_timestamp</span><span class="kv-val mono">${esc(att.ledgerTimestampIso)}</span></div>` : ''}
            </div>
          ` : `
            <div class="hint" style="margin-top:8px;color:var(--ink-secondary);">
              No attestation recorded for <span class="mono">${esc(data.escrowId)}</span>. Try <button type="button" class="btn-link" onclick="verifySorobanContractLive('${SOROBAN_SAMPLE_ESCROW_ID}')">${SOROBAN_SAMPLE_ESCROW_ID}</button>.
            </div>
          `}
        `;
      } catch (err) {
        out.innerHTML = `<div class="hint" style="color:var(--danger);font-size:0.82rem;">Soroban RPC check failed: ${esc(err.message)}</div>`;
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Verify Contract State Live'; }
      }
    }

    async function testX402Live() {
      const out = document.getElementById('x402VerifyResult');
      const btn = document.getElementById('btnProbeX402');
      if (btn) { btn.disabled = true; btn.textContent = 'Probing HTTP 402...'; }
      out.innerHTML = `<div class="hint mono" style="font-size:0.78rem;color:var(--ink-muted);">Generating HTTP 402 PAYMENT-REQUIRED challenge &amp; verifying live Horizon USDC payment proof...</div>`;

      try {
        let httpStatus = 402;
        let headerValue = '';
        let challenge = null;
        let modeNote = '';
        let horizonProof = null;

        if (RUNTIME_MODE === 'api') {
          const r = await fetch('/api/x402/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}'
          });
          httpStatus = r.status;
          headerValue = r.headers.get('payment-required') || '';
          const body = await r.json();
          challenge = body.x402 || (headerValue ? JSON.parse(decodeBase64Utf8(headerValue)) : null);
          modeNote = `Live POST /api/x402/verify returned HTTP ${httpStatus} with PAYMENT-REQUIRED header`;
        } else {
          challenge = {
            x402Version: 1,
            scheme: 'stellar-testnet-usdc',
            network: 'stellar:testnet',
            asset: state.wallets.usdcIssuer ? `USDC:${state.wallets.usdcIssuer.publicKey}` : 'USDC:TESTNET',
            amount: '0.01',
            payTo: state.wallets.verifier?.publicKey || SAMPLE_VERIFIED_VAULT,
            resource: '/api/x402/verify',
            maxTimeoutSeconds: 120
          };
          headerValue = encodeBase64Utf8(JSON.stringify(challenge));
          modeNote = 'Static GitHub Pages mode: spec-compliant x402 Base64 challenge + live Horizon USDC payment proof';
        }

        const sampleTxHash = activeEscrow()?.settlement?.txHash || X402_SAMPLE_SETTLEMENT_TX;
        const [txRes, opsRes] = await Promise.all([
          fetch(`${HORIZON_URL}/transactions/${sampleTxHash}`),
          fetch(`${HORIZON_URL}/transactions/${sampleTxHash}/operations?limit=20`)
        ]);
        if (txRes.ok && opsRes.ok) {
          const txJson = await txRes.json();
          const opsJson = await opsRes.json();
          const payOp = (opsJson?._embedded?.records || []).find((op) => op.type === 'payment' && op.asset_code === 'USDC');
          if (txJson.successful && payOp) {
            horizonProof = {
              txHash: sampleTxHash,
              ledger: txJson.ledger,
              amountUsdc: Number(payOp.amount || 0).toFixed(2),
              to: payOp.to,
              explorerUrl: `${EXPLORER}/tx/${sampleTxHash}`
            };
          }
        }

        out.innerHTML = `
          <div class="x402-box">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <span class="tag tag-ok mono">✓ HTTP ${httpStatus} PAYMENT-REQUIRED</span>
              <span class="hint" style="margin:0;">${esc(modeNote)}</span>
            </div>
            ${horizonProof ? `
              <div class="audit-check" style="margin-bottom:8px;">
                <span>Live Horizon USDC Payment Proof (${esc(horizonProof.amountUsdc)} USDC · Ledger #${esc(horizonProof.ledger)})</span>
                <a class="audit-pass mono" href="${esc(horizonProof.explorerUrl)}" target="_blank" rel="noreferrer">✓ ${shortKey(horizonProof.txHash, 6, 6)} ↗</a>
              </div>
            ` : ''}
            <div class="hint mono" style="font-size:0.74rem;word-break:break-all;">
              <strong>PAYMENT-REQUIRED:</strong> ${esc(headerValue.slice(0, 72))}…
            </div>
            <pre class="mono">${esc(JSON.stringify(challenge, null, 2))}</pre>
          </div>
        `;
      } catch (err) {
        out.innerHTML = `<div class="hint" style="color:var(--danger);font-size:0.82rem;">x402 probe failed: ${esc(err.message)}</div>`;
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Test Live HTTP 402 (x402)'; }
      }
    }
