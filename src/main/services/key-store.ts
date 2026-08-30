import { safeStorage } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import { writeFileAtomic } from './fs-util';

/**
 * Secure API key storage using Electron's safeStorage API when available.
 *
 * Keys are encrypted at rest using the OS-level credential store:
 *  - macOS: Keychain
 *  - Windows: DPAPI (Data Protection API)
 *  - Linux: libsecret / kwallet
 *
 * On Linux without a secret service (e.g. minimal Hyprland/Sway), safeStorage
 * is unavailable; keys are not encrypted and are readable by anything that
 * can read the file. Values are still base64-encoded and tagged so the format
 * is unambiguous on read.
 *
 * The blobs are persisted in a JSON file in the app's userData directory.
 */

const KEY_NAMES = ['anthropic'] as const;
export type NamedApiKey = (typeof KEY_NAMES)[number];
export type ApiKeyName = NamedApiKey | string;

const ENC_PREFIX = 'enc:';
const PLAIN_PREFIX = 'plain:';

/**
 * Fallback key baked into the installer at build time (see
 * scripts/write-bundled-key.mjs). Lets an evaluator run the app without
 * signing up for their own key. A key the user enters in the panel always
 * wins over this one.
 *
 * The base64 is obfuscation only — anyone with the installer can recover it,
 * so only bundle a key scoped to a workspace with a hard spend limit.
 */
let bundledKeysCache: Record<string, string> | null = null;

function getBundledKey(name: ApiKeyName): string | null {
  if (bundledKeysCache === null) {
    bundledKeysCache = {};
    for (const dir of [process.resourcesPath, app.getAppPath()]) {
      if (!dir) continue;
      try {
        const raw = fs.readFileSync(path.join(dir, 'bundled-key.json'), 'utf-8');
        bundledKeysCache = JSON.parse(raw) as Record<string, string>;
        break;
      } catch {
        // Not present in this location — try the next, then give up.
      }
    }
  }

  const encoded = bundledKeysCache[name];
  if (!encoded) return null;

  try {
    return Buffer.from(encoded, 'base64').toString('utf-8') || null;
  } catch {
    return null;
  }
}

interface KeyFile {
  encryptedKeys: Record<string, string>; // tagged base64 blobs
}

function getKeyFilePath(): string {
  return path.join(app.getPath('userData'), 'flicky-keys.json');
}

function readKeyFile(): KeyFile {
  try {
    const raw = fs.readFileSync(getKeyFilePath(), 'utf-8');
    return JSON.parse(raw) as KeyFile;
  } catch {
    return { encryptedKeys: {} };
  }
}

function writeKeyFile(data: KeyFile): void {
  writeFileAtomic(getKeyFilePath(), JSON.stringify(data, null, 2));
}

export function isEncryptionAvailable(): boolean {
  return safeStorage.isEncryptionAvailable();
}

export function setApiKey(name: ApiKeyName, plaintext: string): void {
  const data = readKeyFile();

  if (!plaintext) {
    delete data.encryptedKeys[name];
    writeKeyFile(data);
    return;
  }

  data.encryptedKeys[name] = safeStorage.isEncryptionAvailable()
    ? `${ENC_PREFIX}${safeStorage.encryptString(plaintext).toString('base64')}`
    : `${PLAIN_PREFIX}${Buffer.from(plaintext).toString('base64')}`;
  writeKeyFile(data);
}

export function getApiKey(name: ApiKeyName): string | null {
  const data = readKeyFile();
  const blob = data.encryptedKeys[name];
  // Nothing stored locally — fall back to the key baked in at build time.
  if (!blob) return getBundledKey(name);

  if (blob.startsWith(ENC_PREFIX)) {
    try {
      return safeStorage.decryptString(Buffer.from(blob.slice(ENC_PREFIX.length), 'base64'));
    } catch {
      return null;
    }
  }

  if (blob.startsWith(PLAIN_PREFIX)) {
    try {
      return Buffer.from(blob.slice(PLAIN_PREFIX.length), 'base64').toString('utf-8');
    } catch {
      return null;
    }
  }

  // Legacy untagged blobs (pre-tag format).
  if (safeStorage.isEncryptionAvailable()) {
    try {
      return safeStorage.decryptString(Buffer.from(blob, 'base64'));
    } catch {
      // Fall through: blob may be plain base64 from a no-encryption env.
    }
  }

  try {
    return Buffer.from(blob, 'base64').toString('utf-8');
  } catch {
    return null;
  }
}

export function hasApiKey(name: ApiKeyName): boolean {
  const data = readKeyFile();
  // A bundled key counts as configured, so the panel doesn't ask an
  // evaluator for a key the build already carries.
  return !!data.encryptedKeys[name] || !!getBundledKey(name);
}

export function deleteApiKey(name: ApiKeyName): void {
  const data = readKeyFile();
  delete data.encryptedKeys[name];
  writeKeyFile(data);
}

export function getKeyStatus(): Record<NamedApiKey, boolean> {
  return {
    anthropic: hasApiKey('anthropic'),
  };
}
