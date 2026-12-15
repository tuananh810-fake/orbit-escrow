    function renderRail() {
      const box = document.getElementById('railBalances');
      const switcher = document.getElementById('railSwitcherWrap');
      const fBox = document.getElementById('freighterBox');
      const w = state.wallets;
      const e = activeEscrow();

      // Freighter widget
      if (freighterAddress) {
        fBox.innerHTML = `
          <div>
            <span class="acct-name" style="font-size:0.75rem;color:var(--ok);">● Freighter Live</span>
            <span class="acct-sub mono">${shortKey(freighterAddress, 6, 4)}</span>
          </div>
          <button type="button" class="btn-link" style="font-size:0.72rem;color:var(--ink-muted);" onclick="disconnectFreighter()">Disconnect</button>
        `;
      } else {
        fBox.innerHTML = `
          <span style="color:var(--ink-secondary);">Sandbox Signer</span>
          <button type="button" class="btn-link" style="font-size:0.74rem;" onclick="connectFreighter()">Connect</button>
        `;
      }

      // Escrow Switcher (visible whenever >= 2 escrows exist so user can inspect any vault)
      if (state.escrows.length > 1) {
        switcher.innerHTML = `
          <div class="rail-section">
            <div class="rail-head">
              <span>Active Vault (${state.escrows.length})</span>
            </div>
            <select class="rail-select mono" aria-label="Select escrow vault" onchange="selectEscrow(this.value)">
              ${state.escrows.map((item) => {
                const st = item.status === 'LOCKED_2OF3' ? 'LOCKED' : item.status === 'REFUNDED_TIMELOCK' ? 'REFUNDED' : 'SETTLED';
                return `
                <option value="${esc(item.id)}" ${item.id === e?.id ? 'selected' : ''}>
                  ${esc(item.id.slice(0, 10))} · ${Number(item.amount).toFixed(0)} ${esc(item.assetCode)} · ${st}
                </option>
              `;
              }).join('')}
            </select>
          </div>
        `;
      } else {
        switcher.innerHTML = '';
      }

      // Update sidebar badges
      const doneStep =
        e?.status?.startsWith('SETTLED') ? 'Settled'
        : e?.status === 'REFUNDED_TIMELOCK' ? 'Refunded'
        : e ? 'Step 3/3'
        : w.client ? 'Step 2/3' : 'Step 1/3';
      document.getElementById('badgeEscrow').textContent = doneStep;
      const proofsCount = (e?.redTeamProofs || []).length;
      document.getElementById('badgeProofs').textContent = `${Math.min(proofsCount, 3)}/3`;
      const txCount =
        (w.usdcBootstrapTxHash ? 1 : 0) +
        (w.feeBumpTransfers || []).length +
        state.escrows.reduce((n, x) => n + (x.createTxHash ? 1 : 0) + (x.settlement?.txHash ? 1 : 0) + (x.recoveryExecution?.txHash ? 1 : 0), 0);
      document.getElementById('badgeTxs').textContent = `${txCount} tx${txCount === 1 ? '' : 's'}`;

      if (!w.client) {
        box.innerHTML = `<div style="font-size:0.79rem;color:var(--ink-muted);padding:4px 6px;">Not bootstrapped yet. Start Step 1 or run the Guided Live Demo.</div>`;
        return;
      }

      box.innerHTML = `
        <div class="acct-row">
          <div>
            <span class="acct-name">Client</span>
            <span class="acct-sub mono"><a href="${esc(w.client.explorerAccountUrl)}" target="_blank" rel="noreferrer">${shortKey(w.client.publicKey, 5, 4)} ↗</a></span>
          </div>
          <div class="acct-val mono">${Number(w.client.balanceUsdc || 0).toFixed(2)} USDC<span class="acct-sub">${Number(w.client.balanceXlm || 0).toFixed(1)} XLM</span></div>
        </div>
        <div class="acct-row">
          <div>
            <span class="acct-name">Contractor</span>
            <span class="acct-sub mono"><a href="${esc(w.contractor.explorerAccountUrl)}" target="_blank" rel="noreferrer">${shortKey(w.contractor.publicKey, 5, 4)} ↗</a></span>
          </div>
          <div class="acct-val mono">
            ${Number(w.contractor.balanceUsdc || 0).toFixed(2)} USDC
            <div><span class="zero-tag">${Number(w.contractor.balanceXlm || 0) === 0 ? '0 XLM · CAP-33' : Number(w.contractor.balanceXlm).toFixed(1) + ' XLM'}</span></div>
          </div>
        </div>
        <div class="acct-row">
          <div>
            <span class="acct-name">AI Oracle</span>
            <span class="acct-sub mono"><a href="${esc(w.verifier.explorerAccountUrl)}" target="_blank" rel="noreferrer">${shortKey(w.verifier.publicKey, 5, 4)} ↗</a></span>
          </div>
          <div class="acct-val"><span class="tag tag-neutral" style="font-size:0.68rem;">Signer #3</span></div>
        </div>
      `;
    }

    function renderFlow() {
      const w = state.wallets;
      const e = activeEscrow();

      const s1Done = Boolean(w.client);
      const s2Done = Boolean(e);
      const s3Done = Boolean(e?.status?.startsWith('SETTLED') || e?.status === 'REFUNDED_TIMELOCK');

      [
        { n: 1, done: s1Done },
        { n: 2, done: s2Done },
        { n: 3, done: s3Done }
      ].forEach(({ n, done }) => {
        const tab = document.getElementById('tab-' + n);
        const num = document.getElementById('num-' + n);
        tab.className = 'step-tab' + (flowStep === n ? ' current' : done ? ' done' : '');
        tab.setAttribute('aria-selected', flowStep === n ? 'true' : 'false');
        num.textContent = done && flowStep !== n ? '✓' : String(n);
      });

      const body = document.getElementById('flowBody');

      // STEP 1: SPONSOR & MINT
      if (flowStep === 1) {
        if (w.client) {
          body.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:8px;">
              <h2>Workspace Ready — Zero-XLM Contractor Sponsored</h2>
              <span class="tag tag-ok">CAP-33 Active</span>
            </div>
            <p class="lead">
              Client sponsored the Contractor's Stellar account and USDC trustline atomically via <span class="mono">beginSponsoringFutureReserves</span>. The Contractor holds <strong>0.0000000 XLM</strong> yet can receive and cash out USDC gaslessly via CAP-15 Fee-Bump.
            </p>
            <div class="kv-list">
              <div class="kv-row">
                <span class="kv-key">Client Balance</span>
                <span class="kv-val mono">${Number(w.client.balanceUsdc).toFixed(2)} USDC · ${Number(w.client.balanceXlm).toFixed(2)} XLM</span>
              </div>
              <div class="kv-row">
                <span class="kv-key">Contractor Balance (Sponsored)</span>
                <span class="kv-val mono">${Number(w.contractor.balanceUsdc).toFixed(2)} USDC · <strong>${Number(w.contractor.balanceXlm).toFixed(7)} XLM</strong> (${w.contractor.numSponsored || 3} sponsored entries)</span>
              </div>
              <div class="kv-row">
                <span class="kv-key">CAP-33 Sponsor + USDC Mint Tx</span>
                <span class="kv-val mono"><a href="${esc(w.usdcBootstrapExplorerUrl)}" target="_blank" rel="noreferrer">${shortKey(w.usdcBootstrapTxHash)} ↗</a></span>
              </div>
            </div>
            <div class="actions">
              <button type="button" class="btn btn-primary" onclick="setFlowStep(2)">Continue to Step 2: Lock Vault &rarr;</button>
              <button type="button" class="btn btn-ghost" id="btnBootstrap" onclick="bootstrapWorkspace()">Re-bootstrap Fresh Accounts</button>
            </div>
          `;
        } else {
          body.innerHTML = `
            <h2>Sponsor a Zero-XLM Freelancer &amp; Mint Testnet USDC</h2>
            <p class="lead">
              Brand-new freelancers shouldn't need to buy XLM to receive stablecoins. OrbitEscrow combines <strong>CAP-33 Sponsored Reserves</strong> (0-XLM account + USDC trustline) with <strong>CAP-15 Fee-Bump</strong> (0-XLM USDC cashout) for a 100% gasless Stellar UX.
            </p>
            <div class="kv-list">
              <div class="kv-row"><span class="kv-key">Onboarding Primitive</span><span class="kv-val mono">CAP-33 beginSponsoringFutureReserves + createAccount(0)</span></div>
              <div class="kv-row"><span class="kv-key">Cashout Primitive</span><span class="kv-val mono">CAP-15 buildFeeBumpTransaction (0.0000000 XLM)</span></div>
              <div class="kv-row"><span class="kv-key">Testnet Liquidity</span><span class="kv-val mono">1,000.00 USDC minted to Client</span></div>
            </div>
            <div class="actions">
              <button type="button" class="btn btn-primary" id="btnBootstrap" onclick="bootstrapWorkspace()">Bootstrap Workspace &amp; Sponsor 0-XLM Contractor</button>
            </div>
          `;
        }
        return;
      }

      // STEP 2: LOCK 2-OF-3 VAULT
      if (flowStep === 2) {
        if (!w.client) {
          body.innerHTML = `
            <h2>Bootstrap Accounts First</h2>
            <p class="lead">Complete Step 1 to fund the Client and sponsor the 0-XLM Contractor on Stellar Testnet.</p>
            <button type="button" class="btn btn-primary" onclick="setFlowStep(1)">Go to Step 1</button>
          `;
          return;
        }
        body.innerHTML = `
          <h2>Deploy Isolated 2-of-3 Multi-Sig Escrow Vault</h2>
          <p class="lead">
            Locks funds inside a dedicated Stellar Vault whose master key is permanently burned (<span class="mono">masterWeight=0</span>). Any spend requires 2 of 3 signers (Client, Contractor, AI Verifier), plus a pre-signed time-locked Recovery XDR protects against abandonment.
          </p>
          <div class="field">
            <label for="escTitle">Milestone Title</label>
            <input id="escTitle" value="Build 2-of-3 Multi-Sig USDC Vault & Red-Team Proofs" />
          </div>
          <div class="field">
            <label for="escReqs">Acceptance Criteria</label>
            <textarea id="escReqs">Implement 2-of-3 Multi-Sig USDC Vault with masterWeight=0, Red-Team tx_bad_auth tests, and browser-native GitHub Pages demo.</textarea>
          </div>
          <div class="grid-3">
            <div class="field">
              <label for="escAsset">Asset</label>
              <select id="escAsset" onchange="updateFeeHint()">
                <option value="USDC" selected>USDC (Stellar)</option>
                <option value="XLM">XLM (Native)</option>
              </select>
            </div>
            <div class="field">
              <label for="escAmount">Amount</label>
              <input id="escAmount" type="number" min="1" max="900" value="250" oninput="updateFeeHint()" />
            </div>
            <div class="field">
              <label for="escDelay">Recovery Lock (sec)</label>
              <input id="escDelay" type="number" min="10" max="86400" value="3600" />
            </div>
          </div>
          <div class="hint" id="feeHint" style="color:var(--ok);font-weight:500;margin-top:-6px;margin-bottom:16px;">
            Saves $55.00 vs. Upwork (10%) + SWIFT ($30) · Burned fee ~0.00018 XLM (~$0.00002) · Vault reserve: ${VAULT_RESERVE_XLM} XLM (-21.4% lockup).
          </div>
          ${freighterAddress ? `
            <div class="field" style="display:flex;align-items:center;gap:8px;">
              <input id="useFreighterSigner" type="checkbox" style="width:auto;" />
              <label for="useFreighterSigner" style="margin:0;font-weight:500;">Assign my Freighter address (<span class="mono">${shortKey(freighterAddress, 6, 4)}</span>) as Contractor Signer #2</label>
            </div>
          ` : ''}
          <div class="actions">
            <button type="button" class="btn btn-primary" id="btnDeployVault" onclick="deployVault()">Lock Funds in 2-of-3 Vault</button>
            ${e ? `<button type="button" class="btn btn-ghost" onclick="setFlowStep(3)">Inspect Selected Vault &rarr;</button>` : ''}
          </div>
        `;
        return;
      }

      // STEP 3: CO-SIGN & CASHOUT
      if (!e) {
        body.innerHTML = `
          <h2>No Vault Deployed Yet</h2>
          <p class="lead">Deploy a 2-of-3 Multi-Sig Escrow Vault in Step 2 before auditing a deliverable.</p>
          <button type="button" class="btn btn-primary" onclick="setFlowStep(2)">Go to Step 2</button>
        `;
        return;
      }

      if (e.status === 'LOCKED_2OF3') {
        const ps = e.partialSettlement;
        const ver = e.verification;
        const gh = ver?.githubEvidence;
        const freighterMatchesContractor =
          freighterAddress && freighterAddress === (e.contractorPublicKey || state.wallets.contractor?.publicKey);

        body.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:8px;">
            <h2>Audit GitHub Patch &amp; Zero-Custody Co-Sign</h2>
            <span class="tag tag-warn">Locked · ${Number(e.amount).toFixed(2)} ${esc(e.assetCode)}</span>
          </div>
          <p class="lead">
            Step 1: AI Oracle fetches the real GitHub <span class="mono">file.patch</span> code diff and signs a <strong>1-of-3 Partially-Signed XDR</strong> (cannot spend alone!). Step 2: Contractor co-signs independently via Freighter Wallet or local key to satisfy 2-of-3 quorum.
          </p>

          <div class="kv-list">
            <div class="kv-row">
              <span class="kv-key">Milestone (${esc(e.id)})</span>
              <span class="kv-val">${esc(e.title)}</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">2-of-3 Multi-Sig Vault (Master = 0)</span>
              <span class="kv-val mono">
                <a href="${esc(e.vaultExplorerUrl)}" target="_blank" rel="noreferrer">${shortKey(e.vaultPublicKey)} ↗</a>
                <button type="button" class="btn-link" style="margin-left:8px;font-size:0.75rem;" onclick="copyText('${esc(e.vaultPublicKey)}','Vault address')">Copy</button>
              </span>
            </div>
            <div class="kv-row">
              <span class="kv-key">Lock Tx (Ledger #${esc(e.createLedger)})</span>
              <span class="kv-val mono"><a href="${esc(e.createExplorerUrl)}" target="_blank" rel="noreferrer">${shortKey(e.createTxHash)} ↗</a></span>
            </div>
          </div>

          <div class="field">
            <label for="evidUrl">Public GitHub Commit / PR URL (live code patch fetched via GitHub API)</label>
            <input id="evidUrl" value="${esc(ver?.evidenceUrl || DEFAULT_COMMIT_URL)}" />
          </div>
          <div class="field">
            <label for="delivText">Deliverable Summary</label>
            <textarea id="delivText">${esc(ver?.deliverable || 'Implemented 2-of-3 Multi-Sig USDC Vault with masterWeight=0, live Red-Team tx_bad_auth and tx_too_early proofs, and browser-native GitHub Pages demo.')}</textarea>
          </div>

          <details style="margin-bottom:16px;">
            <summary>Optional: Use your own Gemini 2.5 Flash API key (BYOK)</summary>
            <form onsubmit="return false;">
              <label for="geminiKey">Gemini API Key (leave blank for deterministic GitHub patch rubric)</label>
              <input id="geminiKey" type="password" autocomplete="off" placeholder="AIza..." />
            </form>
          </details>

          <div class="actions" style="margin-top:12px;">
            <button type="button" class="btn btn-primary" id="btnPrepare" onclick="preparePartialSettlement('${esc(e.id)}')">1. Oracle Audits Patch &amp; Signs 1-of-3 XDR</button>
            <button type="button" class="btn btn-ghost" id="btnMutual" onclick="mutualRelease('${esc(e.id)}')">Mutual Release (Client + Contractor)</button>
            <button type="button" class="btn-link" style="margin-left:auto;" onclick="switchView('security')">Test Red-Team &rarr;</button>
          </div>

          ${ps ? `
            <div class="panel-subtle" id="partialXdrPanel">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
                <h3 style="margin:0;">Step 2: 1-of-3 Partially-Signed XDR Ready for Contractor Co-Sign</h3>
                <span class="tag tag-ok mono">1 / 2 Signatures · Oracle ✓</span>
              </div>
              <p class="hint" style="margin:0 0 12px;font-size:0.82rem;color:var(--ink-secondary);">
                Audit passed (<strong>${ver?.score || 0}/100</strong> · <span class="mono">${esc(ver?.mode || 'github-patch-rubric')}</span>).
                ${gh?.verified ? `Inspected real diff on commit <span class="mono">${esc(gh.sha.slice(0, 7))}</span> (${gh.filesChanged} files, +${gh.additions}/-${gh.deletions}).` : ''}
                Server holds only the Oracle signature — Contractor must add signature #2 to broadcast.
              </p>

              ${gh?.patchSnippet ? `
                <details style="margin-bottom:12px;">
                  <summary>Inspect live GitHub code diff (<span class="mono">file.patch</span> · ${gh.codeFilesWithPatch || 1} source files)</summary>
                  <pre class="mono">${esc(gh.patchSnippet.slice(0, 1400))}</pre>
                </details>
              ` : ''}

              <div class="actions" style="margin-top:12px;">
                ${freighterAddress ? `
                  <button type="button" class="btn btn-dark" id="btnFreighterSign" onclick="cosignAndBroadcast('${esc(e.id)}', true)">
                    2. Co-Sign with Freighter Wallet &amp; Broadcast
                  </button>
                ` : ''}
                ${!freighterMatchesContractor ? `
                  <button type="button" class="btn ${freighterAddress ? 'btn-ghost' : 'btn-dark'}" id="btnLocalCosign" onclick="cosignAndBroadcast('${esc(e.id)}', false)">
                    2. Co-Sign as Contractor (0-XLM Key) &amp; Broadcast
                  </button>
                ` : ''}
                <a class="btn btn-ghost btn-sm" href="${esc(ps.labDecodeUrl)}" target="_blank" rel="noreferrer">Decode 1-of-3 XDR ↗</a>
                <button type="button" class="btn btn-ghost btn-sm" onclick="copyText('${esc(ps.partialXdr)}','1-of-3 Partial XDR')">Copy XDR</button>
              </div>
            </div>
          ` : ''}
        `;
      } else if (e.status === 'REFUNDED_TIMELOCK') {
        const rx = e.recoveryExecution;
        body.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:8px;">
            <h2>Non-Custodial Time-Lock Recovery Executed</h2>
            <span class="tag tag-ok">✓ ${Number(e.amount).toFixed(2)} ${esc(e.assetCode)} Refunded</span>
          </div>
          <p class="lead">
            The pre-signed 2-of-3 Recovery XDR succeeded directly on Stellar validators after <span class="mono">minTime</span> expired — returning 100% of funds to Client without Contractor involvement.
          </p>
          <div class="kv-list">
            <div class="kv-row">
              <span class="kv-key">Recovery Transaction (Ledger #${esc(rx?.ledger)})</span>
              <span class="kv-val mono"><a href="${esc(rx?.explorerTxUrl)}" target="_blank" rel="noreferrer">${shortKey(rx?.txHash)} ↗</a></span>
            </div>
            <div class="kv-row">
              <span class="kv-key">Vault On-Chain Status</span>
              <span class="kv-val mono">manageData[orbit:status] = REFUNDED_TIMELOCK</span>
            </div>
          </div>
          <div class="actions">
            <button type="button" class="btn btn-primary" onclick="setFlowStep(2)">+ Deploy Another Milestone</button>
            <button type="button" class="btn btn-ghost" onclick="downloadProofBundle('${esc(e.id)}')">Download Proof JSON</button>
          </div>
        `;
      } else {
        const ver = e.verification;
        const gh = ver?.githubEvidence;
        const set = e.settlement;
        const contractorUsdc = Number(state.wallets.contractor?.balanceUsdc || 0);
        const lastFeeBump = (state.wallets.feeBumpTransfers || [])[0] || null;

        body.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:8px;">
            <h2>Settlement Finalized On-Chain</h2>
            <span class="tag tag-ok">✓ ${Number(e.amount).toFixed(2)} ${esc(e.assetCode)} Settled</span>
          </div>
          <p class="lead">
            The 2-of-3 quorum (<span class="mono">${esc((set?.coSigners || []).join(' + '))}</span>) co-signed a single atomic Stellar transaction anchoring the cryptographic receipt and paying the Contractor with <strong>0.0000000 XLM</strong> gas paid by the Contractor.
          </p>

          <div class="kv-list">
            <div class="kv-row">
              <span class="kv-key">Settlement Transaction (Ledger #${esc(set?.ledger)})</span>
              <span class="kv-val mono"><a href="${esc(set?.explorerTxUrl)}" target="_blank" rel="noreferrer">${shortKey(set?.txHash)} ↗</a></span>
            </div>
            <div class="kv-row">
              <span class="kv-key">Audited Vault Account (Master = 0)</span>
              <span class="kv-val mono"><a href="${esc(e.vaultExplorerUrl)}" target="_blank" rel="noreferrer">${shortKey(e.vaultPublicKey)} ↗</a></span>
            </div>
            <div class="kv-row">
              <span class="kv-key">Contractor Final Balances</span>
              <span class="kv-val mono">${contractorUsdc.toFixed(2)} USDC · <strong>${Number(state.wallets.contractor?.balanceXlm || 0).toFixed(7)} XLM</strong></span>
            </div>
            ${gh?.verified ? `
              <div class="kv-row">
                <span class="kv-key">Verified GitHub Patch (manageData[orbit:git_sha])</span>
                <span class="kv-val mono"><a href="${esc(gh.htmlUrl)}" target="_blank" rel="noreferrer">${esc(gh.sha.slice(0, 7))} ↗</a> · ${gh.filesChanged} files (+${gh.additions}/-${gh.deletions})</span>
              </div>
            ` : ''}
            ${ver ? `
              <div class="kv-row">
                <span class="kv-key">Audit Verdict (${esc(ver.mode)})</span>
                <span class="kv-val"><strong>${ver.score} / 100 APPROVED</strong></span>
              </div>
            ` : ''}
            <div class="kv-row">
              <span class="kv-key">SHA-256 Receipt (manageData[orbit:receipt])</span>
              <span class="kv-val mono" style="font-size:0.76rem;">
                ${esc((set?.receiptHash || ver?.receiptHash || '').slice(0, 22))}…
                <button type="button" class="btn-link" style="margin-left:8px;font-size:0.75rem;" onclick="copyText('${esc(set?.receiptHash || ver?.receiptHash || '')}','SHA-256 Receipt')">Copy</button>
              </span>
            </div>
          </div>

          ${e.assetCode === 'USDC' ? `
            <div class="panel-subtle">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:6px;">
                <h3 style="margin:0;">CAP-15 Fee-Bump Gasless USDC Cashout (0 XLM)</h3>
                <span class="tag tag-ok mono">0.0000000 XLM Gas</span>
              </div>
              <p class="hint" style="margin:0 0 12px;font-size:0.82rem;color:var(--ink-secondary);">
                Prove the 0-XLM Contractor can actually <strong>spend/withdraw</strong> settled USDC without ever buying XLM: Contractor signs the inner USDC payment, Sponsor wraps it with <span class="mono">buildFeeBumpTransaction</span>.
              </p>
              <div class="grid-2">
                <div class="field" style="margin-bottom:8px;">
                  <label for="cashoutAmt">Amount (USDC)</label>
                  <input id="cashoutAmt" type="number" min="1" max="${Math.max(1, Math.floor(contractorUsdc))}" value="${Math.min(50, Math.max(1, Math.floor(contractorUsdc)))}" />
                </div>
                <div class="field" style="margin-bottom:8px;">
                  <label for="cashoutDest">Destination Stellar Address (with USDC trustline)</label>
                  <input id="cashoutDest" class="mono" style="font-size:0.8rem;" value="${esc(state.wallets.client?.publicKey || '')}" />
                </div>
              </div>
              <div class="actions" style="margin-top:8px;">
                <button type="button" class="btn btn-dark btn-sm" id="btnFeeBump" onclick="runFeeBumpCashout()" ${contractorUsdc <= 0 ? 'disabled' : ''}>
                  Send USDC with 0 XLM (CAP-15 Fee-Bump)
                </button>
                ${lastFeeBump ? `
                  <span class="mono" style="font-size:0.78rem;color:var(--ok);">
                    ✓ Last Fee-Bump: <a href="${esc(lastFeeBump.explorerTxUrl)}" target="_blank" rel="noreferrer">${shortKey(lastFeeBump.txHash)} ↗</a> (${Number(lastFeeBump.amount).toFixed(2)} USDC)
                  </span>
                ` : ''}
              </div>
            </div>
          ` : ''}

          <div class="actions">
            <button type="button" class="btn btn-primary" onclick="setFlowStep(2)">+ Deploy Another Milestone</button>
            <button type="button" class="btn btn-ghost" onclick="copyPrReceipt('${esc(e.id)}')">Copy GitHub PR Receipt</button>
            <button type="button" class="btn btn-ghost" onclick="switchView('security')">Inspect Security Proofs (${(e.redTeamProofs || []).length})</button>
            <button type="button" class="btn btn-ghost" onclick="downloadProofBundle('${esc(e.id)}')">Download Proof JSON</button>
          </div>
        `;
      }
    }

