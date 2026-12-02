// fingerprint.mjs — check that a secret arrived intact without anyone seeing it, the agent included.
//
//   Get-Clipboard | node tools/fingerprint.mjs --prefix sk-      (source: your password manager)
//   node tools/fingerprint.mjs --key API_KEY .env                (source: a dotenv file)
//   <platform> variables --kv | node tools/fingerprint.mjs --key API_KEY    (destination)
//
// Prints `length=… sha256=<first 8 hex>` and, with --prefix, whether the value starts with it. Never prints the
// value or any part of it. Same secret → same line, whatever shell or file it came through: a BOM, CRLF and the
// trailing newline a pipe adds are removed, and dotenv quotes are stripped. Exits 1 if the value is empty (a
// clipboard that was already empty is how a production variable ended up blank), missing, or has the wrong prefix.
//
// 8 hex characters are 32 bits: fine for random API keys, not for a short human password, which could be
// brute-forced from them. For those, compare the length only.

import { readFileSync } from 'fs';
import { createHash } from 'crypto';

function fail(msg) { process.stderr.write(`fingerprint: ${msg}\n`); process.exit(1); }

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); if (i < 0) return null; const v = args.splice(i, 2)[1]; if (!v) fail(`${name} needs a value`); return v; };
const key = opt('--key'), prefix = opt('--prefix');
if (args.length > 1 || args[0]?.startsWith('-')) fail('usage: node fingerprint.mjs [--key NAME] [--prefix PREFIX] [file]');

let text = readFileSync(args[0] ?? 0, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
let value;
if (key) {
  const re = new RegExp(`^\\s*(?:export\\s+|\\$env:)?${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=(.*)$`);
  const hits = text.split('\n').map(l => l.match(re)).filter(Boolean);
  if (!hits.length) fail(`${key} not found`);
  if (hits.length > 1) process.stderr.write(`fingerprint: ${key} appears ${hits.length} times; using the last one\n`);
  // dotenv rules: KEY="v" # note → v · KEY=v # note → v · a # glued to the value is part of it
  const raw = hits.at(-1)[1].trim();
  const quoted = raw.match(/^(["'])(.*)\1(\s+#.*)?$/);
  if (quoted) value = quoted[2];
  else if (/^["']/.test(raw)) fail(`${key} opens a quote it doesn't close (multi-line values aren't supported with --key)`);
  else value = raw.replace(/\s+#.*$/, '');
} else {
  value = text.replace(/\n+$/, '');
}

if (!value.trim()) fail(key ? `${key} is EMPTY` : 'input is EMPTY');
const out = [`length=${value.length}`, `sha256=${createHash('sha256').update(value).digest('hex').slice(0, 8)}`];
if (prefix) out.push(`prefix=${value.startsWith(prefix) ? 'ok' : 'MISMATCH'}`);
if (value !== value.trim()) out.push('warning=leading-or-trailing-spaces');
console.log(out.join(' '));
if (prefix && !value.startsWith(prefix)) process.exit(1);
