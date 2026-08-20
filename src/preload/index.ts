import { contextBridge, ipcRenderer } from 'electron';
import { IPC, DISPLAY_INFO_ARG_PREFIX } from '../shared/types';
import type {
  ApiKeyName,
  FlickySettings,
  AssistantState,
  DetectedElement,
  MemoryStats,
  ChatEntry,
  TutorialState,
  StreamVisibility,
  StreamWindowBounds,
  DisplayInfo,
} from '../shared/types';

/**
 * Display info handed to overlay windows via `additionalArguments`.
 * Read once at preload time so the renderer never has to wait for IPC
 * to learn its coordinate space.
 */
const initialDisplayInfo: DisplayInfo | null = (() => {
  const arg = process.argv.find((a) => a.startsWith(DISPLAY_INFO_ARG_PREFIX));
  if (!arg) return null;
  try {
    return JSON.parse(arg.slice(DISPLAY_INFO_ARG_PREFIX.length)) as DisplayInfo;
  } catch (err) {
    // Falling back to null silently would reproduce the exact bug this
    // argument exists to fix, so make the failure visible.
    console.warn('[Flicky] Could not parse display info from launch args:', err);
    return null;
  }
})();

const api = {
  // ── Settings ───────────────────────────────────────────────────────
  getSettings: (): Promise<FlickySettings> => ipcRenderer.invoke(IPC.GET_SETTINGS),

  toggleCursor: (enabled: boolean): void => ipcRenderer.send(IPC.TOGGLE_CURSOR, enabled),
  setLaunchAtLogin: (enabled: boolean): void => ipcRenderer.send(IPC.SET_LAUNCH_AT_LOGIN, enabled),
  setStreamVisibility: (v: StreamVisibility): void =>
    ipcRenderer.send(IPC.SET_STREAM_VISIBILITY, v),
  setStreamWindowBounds: (b: StreamWindowBounds): void =>
    ipcRenderer.send(IPC.SET_STREAM_WINDOW_BOUNDS, b),
  setAskShortcut: (accel: string): void => ipcRenderer.send(IPC.SET_ASK_SHORTCUT, accel),
  suspendAskShortcut: (): void => ipcRenderer.send(IPC.SUSPEND_ASK_SHORTCUT),
  resumeAskShortcut: (): void => ipcRenderer.send(IPC.RESUME_ASK_SHORTCUT),
  setStepsShortcut: (accel: string): void => ipcRenderer.send(IPC.SET_STEPS_SHORTCUT, accel),
  suspendStepsShortcut: (): void => ipcRenderer.send(IPC.SUSPEND_STEPS_SHORTCUT),
  resumeStepsShortcut: (): void => ipcRenderer.send(IPC.RESUME_STEPS_SHORTCUT),

  // ── Asking / tutorial ──────────────────────────────────────────────
  sendMessage: (text: string): void => ipcRenderer.send(IPC.SEND_MESSAGE, text),
  nextStep: (): void => ipcRenderer.send(IPC.TUTORIAL_NEXT),
  stopTutorial: (): void => ipcRenderer.send(IPC.TUTORIAL_STOP),
  getTutorialState: (): Promise<TutorialState | null> =>
    ipcRenderer.invoke(IPC.GET_TUTORIAL_STATE),

  // ── Permissions ────────────────────────────────────────────────────
  getPermissions: (): Promise<Record<string, boolean>> => ipcRenderer.invoke(IPC.GET_PERMISSIONS),
  requestPermission: (kind: string): void => ipcRenderer.send(IPC.REQUEST_PERMISSION, kind),

  // ── API Keys ───────────────────────────────────────────────────────
  setApiKey: (name: ApiKeyName, value: string): void => ipcRenderer.send(IPC.SET_API_KEY, name, value),
  deleteApiKey: (name: ApiKeyName): void => ipcRenderer.send(IPC.DELETE_API_KEY, name),
  getApiKeyStatus: (): Promise<Record<ApiKeyName, boolean>> =>
    ipcRenderer.invoke(IPC.GET_API_KEY_STATUS),

  // ── Memory / context ───────────────────────────────────────────────
  getMemoryStats: (): Promise<MemoryStats> => ipcRenderer.invoke(IPC.GET_MEMORY_STATS),
  compactContext: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.COMPACT_CONTEXT),
  clearContext: (): void => ipcRenderer.send(IPC.CLEAR_CONTEXT),

  // ── Chat history ────────────────────────────────────────────────────
  getChatHistory: (): Promise<ChatEntry[]> => ipcRenderer.invoke(IPC.GET_CHAT_HISTORY),
  clearChatHistory: (): void => ipcRenderer.send(IPC.CLEAR_CHAT_HISTORY),

  // ── Lifecycle ──────────────────────────────────────────────────────
  openExternal: (url: string): void => ipcRenderer.send(IPC.OPEN_EXTERNAL, url),
  quit: (): void => ipcRenderer.send(IPC.QUIT_APP),
  replayOnboarding: (): void => ipcRenderer.send(IPC.REPLAY_ONBOARDING),
  completeOnboarding: (): void => ipcRenderer.send(IPC.COMPLETE_ONBOARDING),

  // ── Event listeners (Main → Renderer) ──────────────────────────────
  onAssistantStateChanged: (cb: (state: AssistantState) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, state: AssistantState) => cb(state);
    ipcRenderer.on(IPC.ASSISTANT_STATE_CHANGED, handler);
    return () => ipcRenderer.removeListener(IPC.ASSISTANT_STATE_CHANGED, handler);
  },

  onTutorialState: (cb: (state: TutorialState | null) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, state: TutorialState | null) => cb(state);
    ipcRenderer.on(IPC.TUTORIAL_STATE, handler);
    return () => ipcRenderer.removeListener(IPC.TUTORIAL_STATE, handler);
  },

  onAssistantError: (cb: (message: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, message: string) => cb(message);
    ipcRenderer.on(IPC.ASSISTANT_ERROR, handler);
    return () => ipcRenderer.removeListener(IPC.ASSISTANT_ERROR, handler);
  },

  onElementDetected: (cb: (element: DetectedElement | null) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, el: DetectedElement | null) => cb(el);
    ipcRenderer.on(IPC.ELEMENT_DETECTED, handler);
    return () => ipcRenderer.removeListener(IPC.ELEMENT_DETECTED, handler);
  },

  onCursorPosition: (cb: (pos: { x: number; y: number }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, pos: { x: number; y: number }) => cb(pos);
    ipcRenderer.on(IPC.CURSOR_POSITION, handler);
    return () => ipcRenderer.removeListener(IPC.CURSOR_POSITION, handler);
  },

  onSettingsChanged: (cb: (settings: FlickySettings) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, settings: FlickySettings) => cb(settings);
    ipcRenderer.on(IPC.SETTINGS_CHANGED, handler);
    return () => ipcRenderer.removeListener(IPC.SETTINGS_CHANGED, handler);
  },

  onPermissionStatus: (cb: (perms: Record<string, boolean>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, perms: Record<string, boolean>) => cb(perms);
    ipcRenderer.on(IPC.PERMISSION_STATUS, handler);
    return () => ipcRenderer.removeListener(IPC.PERMISSION_STATUS, handler);
  },

  onMemoryStats: (cb: (stats: MemoryStats) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, stats: MemoryStats) => cb(stats);
    ipcRenderer.on(IPC.MEMORY_STATS, handler);
    return () => ipcRenderer.removeListener(IPC.MEMORY_STATS, handler);
  },

  onChatEntryAdded: (cb: (entry: ChatEntry) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, entry: ChatEntry) => cb(entry);
    ipcRenderer.on(IPC.CHAT_ENTRY_ADDED, handler);
    return () => ipcRenderer.removeListener(IPC.CHAT_ENTRY_ADDED, handler);
  },

  // ── Overlay / display info ────────────────────────────────────────
  /**
   * The overlay's display, available synchronously on first paint.
   * Null in windows that aren't overlays.
   */
  getDisplayInfo: (): DisplayInfo | null => initialDisplayInfo,

  onDisplayInfo: (cb: (info: DisplayInfo) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, info: DisplayInfo) => cb(info);
    ipcRenderer.on('display-info', handler);
    return () => ipcRenderer.removeListener('display-info', handler);
  },
};

export type FlickyAPI = typeof api;

contextBridge.exposeInMainWorld('flicky', api);
