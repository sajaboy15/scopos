/**
 * Bakes a fallback Anthropic key into the packaged app.
 *
 * Reads ANTHROPIC_BUNDLED_KEY from the environment at build time and writes
 * it to build-resources/bundled-key.json, which electron-builder copies into
 * the installer as an extra resource. The file is gitignored — the key never
 * enters the repository.
 *
 * Without the env var set, this writes an empty payload and the app behaves
 * as before: the user supplies their own key in the panel.
 *
 * The base64 wrapper is obfuscation, not security. Anyone with the installer
 * can recover the key, so only ever bundle a key that is scoped to a
 * workspace with a hard spend limit.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'build-resources');
const outFile = join(outDir, 'bundled-key.json');

const key = process.env.ANTHROPIC_BUNDLED_KEY ?? '';

mkdirSync(outDir, { recursive: true });
writeFileSync(
  outFile,
  JSON.stringify({ anthropic: key ? Buffer.from(key, 'utf-8').toString('base64') : '' }, null, 2),
);

console.log(key ? '[bundled-key] key embedded for this build' : '[bundled-key] no key — users supply their own');
