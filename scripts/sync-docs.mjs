import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const publicDir = path.join(root, 'public');
const docsDir = path.join(root, 'docs');
const checkOnly = process.argv.includes('--check');

function listFiles(baseDir, rel = '') {
  const dir = path.join(baseDir, rel);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...listFiles(baseDir, childRel));
    } else if (entry.isFile()) {
      out.push(childRel);
    }
  }
  return out.sort();
}

const files = listFiles(publicDir);
const docsFiles = listFiles(docsDir);
const publicSet = new Set(files);
const staleDocs = docsFiles.filter((rel) => !publicSet.has(rel) && !rel.startsWith('assets/orbit-escrow-'));

let totalBytes = 0;
let mismatches = [];

for (const rel of files) {
  const src = path.join(publicDir, rel);
  const dst = path.join(docsDir, rel);
  const srcBuf = fs.readFileSync(src);
  totalBytes += srcBuf.length;

  if (checkOnly) {
    if (!fs.existsSync(dst) || !srcBuf.equals(fs.readFileSync(dst))) {
      mismatches.push(rel);
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, srcBuf);
  }
}

if (checkOnly) {
  if (mismatches.length > 0 || staleDocs.length > 0) {
    if (mismatches.length > 0) {
      console.error(`[check:docs] FAIL: Out-of-sync files between public/ and docs/: ${mismatches.join(', ')}.`);
    }
    if (staleDocs.length > 0) {
      console.error(`[check:docs] FAIL: Stale extra files in docs/: ${staleDocs.join(', ')}.`);
    }
    console.error('Run `npm run sync:docs`.');
    process.exit(1);
  }
  console.log(`[check:docs] PASS: All ${files.length} files in public/ and docs/ are byte-identical (${totalBytes} bytes).`);
  process.exit(0);
}

for (const rel of staleDocs) {
  fs.rmSync(path.join(docsDir, rel), { force: true });
}
console.log(`[sync:docs] Synced ${files.length} files from public/ -> docs/ (${totalBytes} bytes; removed ${staleDocs.length} stale).`);
