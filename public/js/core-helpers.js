    const HORIZON_URL = 'https://horizon-testnet.stellar.org';
    const FRIENDBOT_URL = 'https://friendbot.stellar.org';
    const EXPLORER = 'https://stellar.expert/explorer/testnet';
    const DEFAULT_COMMIT_URL = 'https://github.com/tuananh810-fake/orbit-escrow/commit/d271e67';
    const SAMPLE_VERIFIED_VAULT = 'GC4OA4NAAXTBIS4FUKW7MFIRUJJFPKAIVRYEUIXXEL3T5TLKO3FJWZPU';
    const VAULT_RESERVE_XLM = 5.5;
    const IGNORED_PATCH_FILE = /(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.min\.js$|\.min\.css$|vendor\/)/i;
    const STOP_WORDS = new Set([
      'the','and','for','with','that','this','from','into','your','will',
      'must','should','have','been','are','was','were','can','not','but',
      'all','any','one','two','use','using','via','per','add','new'
    ]);

    let RUNTIME_MODE = 'browser';
    let currentView = 'escrow';
    let flowStep = 1;
    let selectedEscrowId = null;
    let freighterAddress = null;
    let state = {
      wallets: {
        client: null,
        contractor: null,
        verifier: null,
        usdcIssuer: null,
        usdcBootstrapTxHash: null,
        usdcBootstrapLedger: null,
        usdcBootstrapExplorerUrl: null,
        feeBumpTransfers: []
      },
      escrows: []
    };
    let secretKeys = {}; // Used only in static GitHub Pages browser-native sandbox mode

    function esc(s) {
      return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function shortKey(k, head = 8, tail = 6) {
      return k ? `${k.slice(0, head)}…${k.slice(-tail)}` : '—';
    }

    function notify(msg, isErr = false) {
      const el = document.getElementById('notice');
      el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="btn-link" style="color:inherit;font-size:0.78rem;" onclick="this.parentElement.className='notice'">Dismiss</button>`;
      el.className = 'notice show ' + (isErr ? 'err' : 'ok');
    }

    async function copyText(val, label) {
      try {
        await navigator.clipboard.writeText(val);
        notify(`Copied ${label} to clipboard.`);
      } catch {
        notify(`${label}: ${val}`);
      }
    }

    function formatHorizonError(err, fallback = 'Stellar Horizon request failed') {
      const codes = err?.response?.data?.extras?.result_codes;
      if (codes) {
        const ops = Array.isArray(codes.operations) ? ` [${codes.operations.join(', ')}]` : '';
        return `Stellar Horizon rejected (${codes.transaction || 'tx_failed'}${ops})`;
      }
      return err?.message || fallback;
    }

    function copyMcpConfig() {
      copyText(document.getElementById('mcpSnippet').textContent, 'MCP server config');
    }

    function copyX402Challenge() {
      const challenge = {
        x402Version: 1,
        scheme: 'stellar-testnet-usdc',
        network: 'stellar-testnet',
        amount: '0.01',
        asset: 'USDC',
        endpoint: 'POST /api/x402/verify',
        sorobanContractId: 'CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4'
      };
      copyText(JSON.stringify(challenge, null, 2), 'HTTP 402 (x402) challenge JSON');
    }

    function switchView(view) {
      currentView = view;
      if (window.location.hash !== '#' + view) {
        history.replaceState(null, '', '#' + view);
      }
      for (const v of ['escrow', 'security', 'ledger']) {
        document.getElementById('view-' + v).className = 'view' + (v === view ? ' active' : '');
        document.getElementById('nav-' + v).className = 'nav-btn' + (v === view ? ' active' : '');
      }
      renderAll();
    }

    function activeEscrow() {
      if (!state.escrows.length) return null;
      if (selectedEscrowId) {
        const found = state.escrows.find((x) => x.id === selectedEscrowId);
        if (found) return found;
      }
      selectedEscrowId = state.escrows[0].id;
      return state.escrows[0];
    }

    function selectEscrow(id) {
      selectedEscrowId = id;
      const e = activeEscrow();
      if (e && flowStep === 1) flowStep = 3;
      renderAll();
    }

    // ==================== OPTIONAL FREIGHTER WALLET (ZERO-CUSTODY SIGNER) ====================
    async function connectFreighter() {
      const api = window.freighterApi;
      if (!api) {
        notify('Freighter Wallet extension not detected. Sandbox Signer stays active (install Freighter at freighter.app to sign XDRs with your own keys).', true);
        return;
      }
      try {
        let addr = null;
        if (typeof api.requestAccess === 'function') {
          const res = await api.requestAccess();
          addr = typeof res === 'string' ? res : (res?.address || null);
        }
        if (!addr && typeof api.getAddress === 'function') {
          const res = await api.getAddress();
          addr = typeof res === 'string' ? res : (res?.address || null);
        }
        if (!addr && typeof api.getPublicKey === 'function') {
          addr = await api.getPublicKey();
        }
        if (!addr) throw new Error('Freighter access was declined');
        freighterAddress = addr;
        renderAll();
        notify(`Connected Freighter Wallet ${shortKey(addr, 6, 4)} for real Zero-Custody XDR co-signing.`);
      } catch (err) {
        notify(err?.message || 'Could not connect Freighter Wallet', true);
      }
    }

    function disconnectFreighter() {
      freighterAddress = null;
      renderAll();
      notify('Switched back to Sandbox Signer mode.');
    }

    async function signXdrWithFreighter(xdr) {
      const api = window.freighterApi;
      if (!api) throw new Error('Freighter extension not available');
      const res = await api.signTransaction(xdr, {
        networkPassphrase: StellarSdk.Networks.TESTNET,
        address: freighterAddress || undefined
      });
      if (typeof res === 'string') return res;
      if (res?.signedTxXdr) return res.signedTxXdr;
      if (res?.error) throw new Error(res.error);
      throw new Error('Freighter did not return a signed XDR');
    }

    function copyPrReceipt(escrowId) {
      const e = state.escrows.find((x) => x.id === escrowId);
      if (!e || !e.settlement) return;
      const gh = e.verification?.githubEvidence;
      const receipt = e.settlement.receiptHash || e.verification?.receiptHash || '';
      const auditLink = `${window.location.origin}${window.location.pathname}?audit=${encodeURIComponent(e.vaultPublicKey)}#ledger`;
      const md = [
        `### OrbitEscrow On-Chain Settlement Receipt (\`${e.id}\`)`,
        `- **Status:** \`${e.status}\` · **${Number(e.amount).toFixed(2)} ${e.assetCode}** settled atomically via 2-of-3 Stellar Multi-Sig (\`${(e.settlement.coSigners || []).join(' + ')}\`)`,
        `- **Stellar Vault (masterWeight=0):** [\`${e.vaultPublicKey}\`](${e.vaultExplorerUrl})`,
        `- **Settlement Tx (Ledger #${e.settlement.ledger}):** [\`${e.settlement.txHash}\`](${e.settlement.explorerTxUrl})`,
        gh?.sha ? `- **Verified Commit (\`orbit:git_sha\`):** \`${gh.sha}\` (${gh.filesChanged} files, +${gh.additions}/-${gh.deletions})` : null,
        `- **SHA-256 Audit Receipt (\`orbit:receipt\`):** \`${receipt}\``,
        `- **Independent Zero-Trust Verification:** [Verify directly on Stellar Horizon](${auditLink})`
      ].filter(Boolean).join('\n');
      copyText(md, 'GitHub PR Markdown Receipt');
    }

    function copyAuditPermalink() {
      const pk = (document.getElementById('auditVaultInput')?.value || '').trim();
      if (!/^G[A-Z2-7]{55}$/.test(pk)) {
        notify('Enter a valid 56-character Stellar G... public key first.', true);
        return;
      }
      const url = `${window.location.origin}${window.location.pathname}?audit=${encodeURIComponent(pk)}#ledger`;
      copyText(url, 'Zero-Trust Vault Audit Link');
    }

    function decodeBase64Utf8(b64) {
      try {
        const bin = atob(b64);
        const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        return new TextDecoder().decode(bytes);
      } catch {
        return b64;
      }
    }

    async function runIndependentVaultAudit(overridePk = null) {
      const input = document.getElementById('auditVaultInput');
      const out = document.getElementById('vaultAuditResult');
      const btn = document.getElementById('btnAuditVault');
      const pk = String(overridePk || input?.value || '').trim();
      if (input && overridePk) input.value = overridePk;
      if (!/^G[A-Z2-7]{55}$/.test(pk)) {
        notify('Invalid Stellar public key: expected 56-character Ed25519 G... address.', true);
        return;
      }
      if (btn) { btn.disabled = true; btn.textContent = 'Querying Horizon...'; }
      out.innerHTML = `<div class="hint mono" style="font-size:0.78rem;color:var(--ink-muted);">Reading account ${shortKey(pk)} directly from ${HORIZON_URL}...</div>`;
      try {
        let audit;
        if (RUNTIME_MODE === 'api') {
          const r = await fetch(`/api/vaults/${encodeURIComponent(pk)}/verify-onchain`);
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || 'Horizon audit failed');
          audit = d;
        } else {
          const r = await fetch(`${HORIZON_URL}/accounts/${encodeURIComponent(pk)}`);
          if (!r.ok) throw new Error(`Horizon returned HTTP ${r.status} (account not found on Testnet)`);
          const acc = await r.json();
          const dataEntries = {};
          for (const [k, v] of Object.entries(acc.data || {})) {
            dataEntries[k] = decodeBase64Utf8(v);
          }
          const signers = (acc.signers || []).map((s) => ({ key: s.key, weight: s.weight, type: s.type }));
          const masterSigner = signers.find((s) => s.key === pk);
          const activeSigners = signers.filter((s) => s.key !== pk && s.weight > 0);
          const masterBurned = Number(masterSigner?.weight ?? -1) === 0;
          const thresholdTwo =
            Number(acc.thresholds?.low_threshold) === 2 &&
            Number(acc.thresholds?.med_threshold) === 2 &&
            Number(acc.thresholds?.high_threshold) === 2;
          const threeSigners = activeSigners.length === 3 && activeSigners.every((s) => Number(s.weight) === 1);
          const nativeBal = (acc.balances || []).find((b) => b.asset_type === 'native');
          const usdcBal = (acc.balances || []).find((b) => b.asset_code === 'USDC');
          audit = {
            vaultPublicKey: pk,
            explorerAccountUrl: `${EXPLORER}/account/${pk}`,
            verifiedTrustlessQuorum: masterBurned && thresholdTwo && threeSigners,
            checks: {
              masterKeyBurned: masterBurned,
              thresholdsAre2Of3: thresholdTwo,
              threeIndependentWeight1Signers: threeSigners,
              hasEscrowIdAnchor: Boolean(dataEntries['orbit:escrow_id']),
              hasReceiptAnchor: /^[0-9a-f]{64}$/.test(dataEntries['orbit:receipt'] || ''),
              hasGitShaAnchor: /^[0-9a-f]{7,40}$/.test(dataEntries['orbit:git_sha'] || '')
            },
            balances: {
              xlm: nativeBal ? nativeBal.balance : '0.0000000',
              usdc: usdcBal ? usdcBal.balance : '0.0000000'
            },
            dataEntries
          };
        }

        const c = audit.checks || {};
        const d = audit.dataEntries || {};
        const badge = audit.verifiedTrustlessQuorum
          ? `<span class="tag tag-ok">✓ VERIFIED TRUSTLESS 2-OF-3 VAULT</span>`
          : `<span class="tag tag-danger">✗ NOT A 2-OF-3 ZERO-CUSTODY VAULT</span>`;
        const row = (label, ok) => `
          <div class="audit-check">
            <span>${label}</span>
            <span class="${ok ? 'audit-pass' : 'audit-fail'} mono">${ok ? '✓ PASS' : '✗ FAIL'}</span>
          </div>`;
        out.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
            ${badge}
            <span class="mono" style="font-size:0.76rem;color:var(--ink-secondary);">
              ${Number(audit.balances?.usdc || 0).toFixed(2)} USDC · ${Number(audit.balances?.xlm || 0).toFixed(2)} XLM ·
              <a href="${esc(audit.explorerAccountUrl)}" target="_blank" rel="noreferrer">Stellar Expert ↗</a>
            </span>
          </div>
          <div class="auditor-grid">
            ${row('Master Key Burned (weight=0)', c.masterKeyBurned)}
            ${row('Thresholds Enforced (2 / 2 / 2)', c.thresholdsAre2Of3)}
            ${row('3 Independent Signers (weight=1)', c.threeIndependentWeight1Signers)}
            ${row('On-Chain Escrow ID Anchor', c.hasEscrowIdAnchor)}
            ${row('SHA-256 Receipt (orbit:receipt)', c.hasReceiptAnchor)}
            ${row('Git Commit Anchor (orbit:git_sha)', c.hasGitShaAnchor)}
          </div>
          ${Object.keys(d).length ? `
            <div class="kv-list" style="margin-top:10px;margin-bottom:0;">
              ${d['orbit:escrow_id'] ? `<div class="kv-row"><span class="kv-key">orbit:escrow_id</span><span class="kv-val mono">${esc(d['orbit:escrow_id'])}</span></div>` : ''}
              ${d['orbit:status'] ? `<div class="kv-row"><span class="kv-key">orbit:status</span><span class="kv-val mono">${esc(d['orbit:status'])}</span></div>` : ''}
              ${d['orbit:git_sha'] ? `<div class="kv-row"><span class="kv-key">orbit:git_sha</span><span class="kv-val mono">${esc(d['orbit:git_sha'])}</span></div>` : ''}
              ${d['orbit:receipt'] ? `<div class="kv-row"><span class="kv-key">orbit:receipt</span><span class="kv-val mono" style="font-size:0.74rem;">${esc(d['orbit:receipt'])}</span></div>` : ''}
            </div>
          ` : ''}
        `;
      } catch (err) {
        out.innerHTML = `<div class="hint" style="color:var(--danger);font-size:0.82rem;">Audit failed: ${esc(err.message)}</div>`;
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Verify on Horizon'; }
      }
    }

    function downloadProofBundle(escrowId) {
      const e = state.escrows.find((x) => x.id === escrowId);
      if (!e) return;
      const bundle = {
        protocol: 'OrbitEscrow v3.3 (CAP-33 + CAP-15 Fee-Bump + Soroban Protocol 30 + HTTP 402 x402 + 2-of-3 Partial-XDR + Zero-Trust Horizon Auditor)',
        network: 'Stellar Testnet',
        sorobanContractId: 'CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4',
        exportedAt: new Date().toISOString(),
        participants: {
          clientPublicKey: state.wallets.client?.publicKey,
          contractorPublicKey: e.contractorPublicKey || state.wallets.contractor?.publicKey,
          contractorXlmBalance: state.wallets.contractor?.balanceXlm,
          contractorCap33SponsoredEntries: state.wallets.contractor?.numSponsored,
          aiVerifierPublicKey: state.wallets.verifier?.publicKey
        },
        vault: {
          escrowId: e.id,
          vaultPublicKey: e.vaultPublicKey,
          vaultExplorerUrl: e.vaultExplorerUrl,
          assetCode: e.assetCode,
          amount: e.amount,
          status: e.status,
          lockTxHash: e.createTxHash,
          lockLedger: e.createLedger,
          lockExplorerUrl: e.createExplorerUrl
        },
        securityProofs: e.redTeamProofs || [],
        nonCustodialRecovery: e.recovery,
        recoveryExecution: e.recoveryExecution || null,
        deliverableAudit: e.verification,
        partialSettlement: e.partialSettlement || null,
        settlement: e.settlement,
        feeBumpCashouts: state.wallets.feeBumpTransfers || []
      };
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `orbit-escrow-proof-${e.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify(`Downloaded cryptographic proof bundle orbit-escrow-proof-${e.id}.json.`);
    }

    function setFlowStep(step) {
      flowStep = step;
      renderFlow();
    }

