import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const MAX_MODULAR_LOC = 350;

function countLoc(relPath) {
  const full = path.join(ROOT_DIR, relPath);
  return fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
}

function listFiles(baseDir, rel = '') {
  const out = [];
  for (const entry of fs.readdirSync(path.join(baseDir, rel), { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(baseDir, childRel));
    else if (entry.isFile()) out.push(childRel);
  }
  return out.sort();
}

test('Anti-monolith LOC guard: modular Stellar src/ & public/styles/ files are <= 350 LOC', () => {
  assert.equal(
    fs.existsSync(path.join(ROOT_DIR, 'public', 'styles.css')),
    false,
    'Monolithic public/styles.css must remain split under public/styles/'
  );

  const cssFiles = listFiles(path.join(ROOT_DIR, 'public', 'styles'))
    .filter((f) => f.endsWith('.css'))
    .map((f) => `public/styles/${f}`);
  assert.ok(cssFiles.length >= 3, 'Expected >= 3 modular CSS files under public/styles/');

  const modularFiles = [
    'src/stellar.js',
    'src/horizon-audit.js',
    'src/vault-tx.js',
    'src/feebump.js',
    'src/x402.js',
    'src/store.js',
    'public/index.html',
    'public/js/core-helpers.js',
    'public/js/soroban-x402.js',
    'public/js/view-labs.js',
    'public/js/browser-verifier.js',
    'public/js/actions-escrow.js',
    'public/js/actions-settle.js',
    ...cssFiles
  ];

  for (const rel of modularFiles) {
    const loc = countLoc(rel);
    assert.ok(
      loc <= MAX_MODULAR_LOC,
      `${rel} has ${loc} LOC, exceeding anti-monolith budget of ${MAX_MODULAR_LOC} LOC`
    );
  }
});

test('Same-origin demo MP4 satisfies H.264 avc1 + faststart + <=10 MB and public/ <-> docs/ mirror parity', () => {
  const mp4Rel = 'assets/orbitescrow_v33_demo.mp4';
  const pubMp4 = path.join(ROOT_DIR, 'public', mp4Rel);
  const docMp4 = path.join(ROOT_DIR, 'docs', mp4Rel);
  assert.ok(fs.existsSync(pubMp4), `Missing ${pubMp4}`);
  assert.ok(fs.existsSync(docMp4), `Missing ${docMp4}`);

  const buf = fs.readFileSync(pubMp4);
  assert.ok(buf.length <= 10 * 1024 * 1024, 'Demo MP4 exceeds 10 MB web budget');
  assert.ok(buf.includes(Buffer.from('avc1')), 'Demo MP4 must use browser-safe H.264 avc1 codec');
  const moov = buf.indexOf(Buffer.from('moov'));
  const mdat = buf.indexOf(Buffer.from('mdat'));
  assert.ok(moov > 0 && mdat > moov, `Demo MP4 must be faststart (moov=${moov} < mdat=${mdat})`);

  const pubFiles = listFiles(path.join(ROOT_DIR, 'public'));
  const docFiles = listFiles(path.join(ROOT_DIR, 'docs'));
  assert.deepEqual(docFiles, pubFiles, 'docs/ file list must match public/ exactly (zero stale files)');
  for (const rel of pubFiles) {
    const a = fs.readFileSync(path.join(ROOT_DIR, 'public', rel));
    const b = fs.readFileSync(path.join(ROOT_DIR, 'docs', rel));
    assert.ok(a.equals(b), `Mirror drift detected: public/${rel} !== docs/${rel}`);
  }
});

test('HTML uses preload="metadata", ?v=3.3.3 cache-busting, and valid local asset paths', () => {
  const htmlPath = path.join(ROOT_DIR, 'public', 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  assert.doesNotMatch(html, /preload="none"/, '<video> must not use preload="none"');
  assert.match(html, /preload="metadata"/);
  assert.match(html, /\.\/assets\/orbitescrow_v33_demo\.mp4\?v=3\.3\.3/);
  assert.match(html, /releases\/download\/v3\.3\.0\/orbitescrow_v33_demo\.mp4/);
  assert.match(html, /\.\/styles\/base\.css\?v=3\.3\.3/);
  assert.match(html, /\.\/styles\/components\.css\?v=3\.3\.3/);
  assert.match(html, /\.\/styles\/labs\.css\?v=3\.3\.3/);
  assert.match(html, /\.\/js\/soroban-x402\.js\?v=3\.3\.3/);
});

test('DoraHacks BUIDL #54444 stays synced with DEPLOYMENTS.md and real LOC guard scope', () => {
  const buidl = fs.readFileSync(path.join(ROOT_DIR, 'DORAHACKS_BUIDL_54444.md'), 'utf8');
  const deployments = fs.readFileSync(path.join(ROOT_DIR, 'DEPLOYMENTS.md'), 'utf8');
  const contractId = 'CDVZ2UHFBVU7X6DEBHW4FDIURCTDDBCILRW5JDGLGSMQHWHTP6J7QNW4';
  assert.ok(buidl.includes(contractId), 'DORAHACKS_BUIDL_54444.md must cite live Soroban P30 contract ID');
  assert.ok(deployments.includes(contractId), 'DEPLOYMENTS.md must cite live Soroban P30 contract ID');
  assert.ok(buidl.includes('DEPLOYMENTS.md'), 'DORAHACKS_BUIDL_54444.md must link DEPLOYMENTS.md');
  assert.doesNotMatch(
    buidl,
    /7\s+`?js\/\*\.js`?\s+modules,\s+all guarded\s+`?<= 350 LOC`?/,
    'DORAHACKS_BUIDL_54444.md must not overclaim all 7 js/*.js files <= 350 LOC while view-flow.js is >350 LOC'
  );
});
