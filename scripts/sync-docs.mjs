import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcHtml = path.join(root, 'public', 'index.html');
const dstHtml = path.join(root, 'docs', 'index.html');
const checkOnly = process.argv.includes('--check');

const srcContent = fs.readFileSync(srcHtml, 'utf8');
const dstExists = fs.existsSync(dstHtml);
const dstContent = dstExists ? fs.readFileSync(dstHtml, 'utf8') : '';

if (checkOnly) {
  if (!dstExists || srcContent !== dstContent) {
    console.error('[check:docs] FAIL: public/index.html and docs/index.html are out of sync! Run `npm run sync:docs`.');
    process.exit(1);
  }
  console.log(`[check:docs] PASS: public/index.html and docs/index.html are byte-identical (${srcContent.length} bytes).`);
  process.exit(0);
}

fs.mkdirSync(path.dirname(dstHtml), { recursive: true });
fs.writeFileSync(dstHtml, srcContent, 'utf8');
console.log(`[sync:docs] Synced public/index.html -> docs/index.html (${srcContent.length} bytes).`);
