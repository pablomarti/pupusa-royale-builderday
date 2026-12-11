// Generate public/audio/player.js from src/lib/audio/index.ts using Node's built-in
// type stripping, so the standalone preview runs the exact same source as the game.
//
//   node src/lib/audio/export-browser.mjs          # write public/audio/player.js
//   node src/lib/audio/export-browser.mjs --check  # exit 1 if player.js is stale

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
export const SOURCE_PATH = join(here, 'index.ts');
export const OUTPUT_PATH = join(root, 'public', 'audio', 'player.js');

const HEADER =
  '// GENERATED FILE - do not edit. Source: src/lib/audio/index.ts\n' +
  '// Regenerate with: node src/lib/audio/export-browser.mjs\n';

export function generate() {
  const source = readFileSync(SOURCE_PATH, 'utf8');
  if (/^\s*import\s/m.test(source)) throw new Error('index.ts must stay import-free for the browser build');
  const stripped = stripTypeScriptTypes(source, { mode: 'strip' });
  // Strip mode blanks types in place; trim the resulting trailing whitespace.
  const body = stripped
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
  return HEADER + body.trimEnd() + '\n';
}

export function isCurrent() {
  return existsSync(OUTPUT_PATH) && readFileSync(OUTPUT_PATH, 'utf8') === generate();
}

function main(argv) {
  const rel = relative(root, OUTPUT_PATH);
  if (argv.includes('--check')) {
    if (isCurrent()) {
      console.log(`OK ${rel} matches index.ts`);
      return 0;
    }
    console.log(`STALE ${rel}: run node src/lib/audio/export-browser.mjs`);
    return 1;
  }
  const output = generate();
  writeFileSync(OUTPUT_PATH, output);
  console.log(`wrote ${rel} (${Buffer.byteLength(output)} bytes)`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
