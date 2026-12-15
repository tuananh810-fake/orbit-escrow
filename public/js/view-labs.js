    function renderSecurity() {
      const box = document.getElementById('securityBody');
      const e = activeEscrow();
      const coSigners = e?.settlement?.coSigners || [];
      const proofsByType = {};
      for (const p of (e?.redTeamProofs || [])) proofsByType[p.attackType] = p;

      const cColor = coSigners.includes('client') ? '#047857' : '#374151';
      const kColor = coSigners.includes('contractor') ? '#047857' : '#374151';
      const vColor = coSigners.includes('verifier') ? '#047857' : '#374151';

      box.innerHTML = `
        <div class="diagram-frame">
          <svg viewBox="0 0 720 156" style="width:100%;height:auto;display:block;" role="img" aria-label="2-of-3 Stellar Multi-Sig Quorum Architecture">
            <rect x="12" y="14" width="180" height="36" rx="8" fill="#ffffff" stroke="${cColor}" stroke-width="${coSigners.includes('client') ? 2 : 1.2}"/>
            <text x="102" y="36" text-anchor="middle" font-family="Inter,sans-serif" font-size="12" font-weight="600" fill="${cColor}">Client · Weight 1</text>

            <rect x="12" y="60" width="180" height="36" rx="8" fill="#ffffff" stroke="${kColor}" stroke-width="${coSigners.includes('contractor') ? 2 : 1.2}"/>
            <text x="102" y="82" text-anchor="middle" font-family="Inter,sans-serif" font-size="12" font-weight="600" fill="${kColor}">Contractor · Weight 1</text>

            <rect x="12" y="106" width="180" height="36" rx="8" fill="#ffffff" stroke="${vColor}" stroke-width="${coSigners.includes('verifier') ? 2 : 1.2}"/>
            <text x="102" y="128" text-anchor="middle" font-family="Inter,sans-serif" font-size="12" font-weight="600" fill="${vColor}">AI Oracle · Weight 1</text>

            <line x1="192" y1="32" x2="290" y2="78" stroke="${coSigners.includes('client') ? '#047857' : '#cbd5e1'}" stroke-width="1.6"/>
            <line x1="192" y1="78" x2="290" y2="78" stroke="${coSigners.includes('contractor') ? '#047857' : '#cbd5e1'}" stroke-width="1.6"/>
            <line x1="192" y1="124" x2="290" y2="78" stroke="${coSigners.includes('verifier') ? '#047857' : '#cbd5e1'}" stroke-width="1.6"/>

            <rect x="290" y="38" width="196" height="80" rx="10" fill="#ffffff" stroke="#111827" stroke-width="1.5"/>
            <text x="388" y="68" text-anchor="middle" font-family="Inter,sans-serif" font-size="13" font-weight="700" fill="#111827">Threshold: 2 of 3</text>
            <text x="388" y="88" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="11" fill="#b91c1c">Master Key: 0 [BURNED]</text>
            <text x="388" y="106" text-anchor="middle" font-family="Inter,sans-serif" font-size="10.5" fill="#6b7280">Enforced by Stellar Validators</text>

            <line x1="486" y1="78" x2="540" y2="78" stroke="#1d4ed8" stroke-width="1.8"/>
            <polygon points="540,73 550,78 540,83" fill="#1d4ed8"/>

            <rect x="550" y="46" width="156" height="64" rx="10" fill="#eff6ff" stroke="#bfdbfe" stroke-width="1.4"/>
            <text x="628" y="73" text-anchor="middle" font-family="Inter,sans-serif" font-size="12" font-weight="700" fill="#1e3a8a">Stellar Vault</text>
            <text x="628" y="92" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="10.5" fill="#1d4ed8">${e ? `${Number(e.amount).toFixed(0)} ${esc(e.assetCode)} · ${e.status === 'LOCKED_2OF3' ? 'LOCKED' : e.status === 'REFUNDED_TIMELOCK' ? 'REFUNDED' : 'SETTLED'}` : 'Ready to Deploy'}</text>
          </svg>
        </div>

        ${!e ? `
          <p class="lead">Deploy a 2-of-3 Multi-Sig Vault in <strong>Escrow Flow</strong> (or click <em>Run Guided Live Demo</em>) to execute live Red-Team attacks against Stellar Horizon Testnet.</p>
          <button type="button" class="btn btn-primary" onclick="switchView('escrow')">Go to Escrow Flow</button>
        ` : `
          <h2>Live Stellar Horizon Attack Simulations (${esc(e.id)})</h2>
          <p class="lead" style="margin-bottom:8px;">
            Each button constructs a real unauthorized Stellar transaction and submits it to <span class="mono">horizon-testnet.stellar.org</span>.
            ${e.status !== 'LOCKED_2OF3' ? ' (Vault is already finalized; proofs recorded while locked are shown below.)' : ''}
          </p>

          <div style="border-top:1px solid var(--line);">
            ${[
              { key: 'contractor_heist', title: '1. Rogue Contractor Heist (1-of-3)', desc: 'Contractor signs vault payout alone without AI Oracle approval. Must fail with tx_bad_auth.' },
              { key: 'client_rugpull', title: '2. Rogue Client Rug-Pull (1-of-3)', desc: 'Client tries to pull funds back unilaterally while contractor works. Must fail with tx_bad_auth.' },
              { key: 'early_recovery', title: '3. Premature Time-Lock Recovery (< minTime)', desc: 'Client submits pre-signed 2-of-3 recovery XDR before deadline expires. Must fail with tx_too_early.' }
            ].map((item) => {
              const p = proofsByType[item.key];
              const code = p?.resultCodes?.transaction || '';
              return `
                <div class="attack-row">
                  <div>
                    <div class="attack-title">${item.title}</div>
                    <div class="attack-desc">${item.desc}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:10px;white-space:nowrap;">
                    ${p ? `<span class="tag tag-ok mono">✓ Blocked · ${esc(code)}</span>` : ''}
                    ${e.status === 'LOCKED_2OF3' ? `<button type="button" class="btn btn-ghost btn-sm" aria-label="${p ? 'Re-test' : 'Run live test'}: ${item.title}" onclick="runAttack('${esc(e.id)}','${item.key}',this)">${p ? 'Re-test' : 'Run Live Test'}</button>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <h2 style="margin-top:30px;">Non-Custodial Time-Locked Recovery XDR</h2>
          <p class="lead" style="margin-bottom:10px;">
            Pre-signed by Client + AI Oracle with <span class="mono">minTime = ${esc(e.recovery.minTimeIso)}</span>. Deploy with <span class="mono">Recovery Lock = 10s</span> in Step 2 to watch live non-custodial refund succeed right here after expiry!
          </p>
          <div class="actions" style="margin-top:0;">
            ${e.status === 'LOCKED_2OF3' ? `<button type="button" class="btn btn-dark btn-sm" id="btnRecover" onclick="executeRecovery('${esc(e.id)}')">Execute Non-Custodial Recovery Now</button>` : ''}
            <a class="btn btn-ghost btn-sm" href="${esc(e.recovery.labDecodeUrl)}" target="_blank" rel="noreferrer">Decode XDR in Stellar Laboratory ↗</a>
            <button type="button" class="btn btn-ghost btn-sm" onclick="copyText('${esc(e.recovery.xdr)}','Recovery XDR')">Copy Base64 XDR</button>
          </div>
          ${e.recoveryExecution?.txHash ? `
            <div class="hint" style="color:var(--ok);margin-top:10px;font-weight:500;">
              ✓ Recovered on Ledger #${esc(e.recoveryExecution.ledger)}: <a href="${esc(e.recoveryExecution.explorerTxUrl)}" target="_blank" rel="noreferrer" class="mono">${shortKey(e.recoveryExecution.txHash)} ↗</a>
            </div>
          ` : ''}
        `}
      `;
    }

    function renderLedger() {
      const wrap = document.getElementById('ledgerTableWrap');
      const rows = [];
      if (state.wallets.usdcBootstrapTxHash) {
        rows.push({
          action: 'CAP-33 Sponsor 0-XLM Contractor + Mint 1,000 USDC',
          ledger: state.wallets.usdcBootstrapLedger ? `#${state.wallets.usdcBootstrapLedger}` : 'Confirmed',
          detail: `Contractor XLM: ${Number(state.wallets.contractor?.balanceXlm || 0).toFixed(7)}`,
          url: state.wallets.usdcBootstrapExplorerUrl
        });
      }
      for (const e of state.escrows) {
        rows.push({
          action: `Deploy 2-of-3 Vault (${Number(e.amount).toFixed(2)} ${e.assetCode})`,
          ledger: `#${e.createLedger}`,
          detail: `masterWeight=0 · Vault ${shortKey(e.vaultPublicKey)}`,
          url: e.createExplorerUrl
        });
        if (e.settlement?.txHash) {
          rows.push({
            action: `Atomic 2-of-3 Settlement (${(e.settlement.coSigners || []).join(' + ')})`,
            ledger: `#${e.settlement.ledger}`,
            detail: e.settlement.gitCommitSha ? `git_sha=${e.settlement.gitCommitSha.slice(0, 7)} · manageData anchored` : 'manageData receipt anchored',
            url: e.settlement.explorerTxUrl
          });
        }
        if (e.recoveryExecution?.txHash) {
          rows.push({
            action: `Non-Custodial Time-Lock Recovery (${e.id})`,
            ledger: `#${e.recoveryExecution.ledger}`,
            detail: 'REFUNDED_TIMELOCK · 0 Contractor sigs',
            url: e.recoveryExecution.explorerTxUrl
          });
        }
      }
      for (const fb of (state.wallets.feeBumpTransfers || [])) {
        rows.push({
          action: `CAP-15 Fee-Bump Gasless Cashout (${Number(fb.amount).toFixed(2)} USDC)`,
          ledger: `#${fb.ledger}`,
          detail: `0.0000000 XLM paid by Contractor · Fee Sponsor ${shortKey(fb.feeSourcePublicKey, 5, 4)}`,
          url: fb.explorerTxUrl
        });
      }

      const auditInput = document.getElementById('auditVaultInput');
      const eAct = activeEscrow();
      if (auditInput && eAct?.vaultPublicKey && !auditInput.dataset.userEdited && auditInput.value !== eAct.vaultPublicKey) {
        auditInput.value = eAct.vaultPublicKey;
        const out = document.getElementById('vaultAuditResult');
        if (out && out.innerHTML.trim()) {
          out.innerHTML = `<div class="hint mono" style="font-size:0.78rem;color:var(--ink-muted);">Active vault ${shortKey(eAct.vaultPublicKey)} loaded — click Verify on Horizon to inspect on-chain.</div>`;
        }
      }

      if (!rows.length) {
        wrap.innerHTML = `<p class="lead">No Stellar Testnet transactions yet. Start in <strong>Escrow Flow</strong>, click <strong>Run Guided Live Demo</strong>, or test our live settled vault in the <strong>Independent On-Chain Vault Auditor</strong> above.</p>`;
        return;
      }

      wrap.innerHTML = `
        <div class="table-scroll">
        <table>
          <thead><tr><th>Operation</th><th>Ledger</th><th>On-Chain Proof</th><th>Explorer</th></tr></thead>
          <tbody>
            ${rows.map((r) => `
              <tr>
                <td style="font-weight:500;">${esc(r.action)}</td>
                <td class="mono">${esc(r.ledger)}</td>
                <td class="mono" style="color:var(--ink-secondary);font-size:0.78rem;">${esc(r.detail)}</td>
                <td><a href="${esc(r.url)}" target="_blank" rel="noreferrer">View ↗</a></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        </div>
      `;
    }

    function renderAll() {
      renderRail();
      if (currentView === 'escrow') renderFlow();
      if (currentView === 'security') renderSecurity();
      if (currentView === 'ledger') renderLedger();
    }

    function updateFeeHint() {
      const el = document.getElementById('feeHint');
      if (!el) return;
      const asset = document.getElementById('escAsset').value;
      const amt = Math.max(0, Number(document.getElementById('escAmount').value) || 0);
      const usd = asset === 'USDC' ? amt : amt * 0.12;
      const legacy = (usd * 0.1 + (usd > 0 ? 30 : 0)).toFixed(2);
      el.textContent = `Saves $${legacy} vs. Upwork (10%) + SWIFT ($30) · Burned fee ~0.00018 XLM (~$0.00002) · Vault reserve: ${VAULT_RESERVE_XLM} XLM (-21.4% lockup).`;
    }

