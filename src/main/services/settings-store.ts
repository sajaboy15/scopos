import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import { writeFileAtomic } from './fs-util';
import type { StreamVisibility, StreamWindowBounds } from '../../shared/types';

/**
 * Simple JSON-file settings store.
 * Avoids the ESM-only `electron-store` v10 compatibility issues.
 */

export interface StoredSettings {
  isClickyCursorEnabled: boolean;
  launchAtLogin: boolean;
  askShortcut: string;
  stepsShortcut: string;
  streamVisibility: StreamVisibility;
  streamWindowBounds: StreamWindowBounds | null;

  onboardingComplete: boolean;
}

const DEFAULTS: StoredSettings = {
  isClickyCursorEnabled: true,
  launchAtLogin: false,
  askShortcut: 'Alt+Space',
  stepsShortcut: 'Alt+X',
  streamVisibility: 'responses',
  streamWindowBounds: null,

  onboardingComplete: false,
};

function getFilePath(): string {
  return path.join(app.getPath('userData'), 'flicky-settings.json');
}

function read(): StoredSettings {
  try {
    const raw = fs.readFileSync(getFilePath(), 'utf-8');
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

function write(data: StoredSettings): void {
  writeFileAtomic(getFilePath(), JSON.stringify(data, null, 2));
}

export function get<K extends keyof StoredSettings>(key: K): StoredSettings[K] {
  return read()[key];
}

export function set<K extends keyof StoredSettings>(key: K, value: StoredSettings[K]): void {
  const data = read();
  data[key] = value;
  write(data);
}

export function getAll(): StoredSettings {
  return read();
}
