import { app, BrowserWindow, Tray, Menu, globalShortcut, screen, ipcMain, shell, nativeImage } from 'electron';
import path from 'path';
import { CompanionManager } from './companion-manager';
import { createPanelWindow, createOverlayWindow, createStreamWindow } from './windows';
import { IPC, type StreamVisibility, type StreamWindowBounds } from '../shared/types';
import * as chatHistory from './services/chat-history-store';
import { initGpuGuard, confirmGpuHealthy } from './services/gpu-guard';

// Prevent multiple instances
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

// Must run before the app is ready: the switches it may set only apply
// pre-ready, and the GPU failure it counts happens during startup, so
// the listener has to exist before then. Gated on the instance lock so
// a duplicate launch that's about to quit never touches the counter.
if (gotLock) {
  initGpuGuard();
}

let tray: Tray | null = null;
let panelWindow: BrowserWindow | null = null;
let overlayWindows: BrowserWindow[] = [];
let streamWindow: BrowserWindow | null = null;
let companion: CompanionManager;
let isAppQuitting = false;
/** Whether a tutorial is on screen or one is being fetched. */
let isAssistantActive = false;

app.on('before-quit', () => { isAppQuitting = true; });

// ── Helpers ────────────────────────────────────────────────────────────

function createTrayIcon(): Electron.NativeImage {
  // Resolve the icon relative to the built JS. In dev that's
  // dist/main/main/ → ../../../assets; in a packaged app the same
  // path resolves inside the asar bundle since assets/** is shipped.
  const assetRoot = path.join(__dirname, '../../../assets');
  const size32 = path.join(assetRoot, 'icons', '32x32.png');
  const size16 = path.join(assetRoot, 'icons', '16x16.png');

  const primary = process.platform === 'darwin' ? size32 : size16;

  try {
    const img = nativeImage.createFromPath(primary);
    if (img.isEmpty()) throw new Error('empty tray icon image');

    // On macOS attach a 2x representation so the tray icon stays
    // crisp on Retina. On Windows/Linux resize to 16 for the tray.
    if (process.platform === 'darwin') {
      const hi = nativeImage.createFromPath(size32);
      if (!hi.isEmpty()) {
        img.addRepresentation({ scaleFactor: 2, buffer: hi.toPNG() });
      }
      return img.resize({ width: 16, height: 16 });
    }
    return img.resize({ width: 16, height: 16 });
  } catch (err) {
    console.error('[Flicky] tray icon load failed, using fallback:', err);
    // Generated fallback — cornflower-blue filled circle so the tray
    // entry is still clickable even if the PNGs are missing.
    const size = 32;
    const canvas = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const cx = size / 2, cy = size / 2, r = size / 2 - 2;
        const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
        const i = (y * size + x) * 4;
        if (dist <= r) {
          canvas[i] = 100;
          canvas[i + 1] = 149;
          canvas[i + 2] = 237;
          canvas[i + 3] = 255;
        }
      }
    }
    return nativeImage.createFromBuffer(canvas, { width: size, height: size });
  }
}

function sendToPanel(channel: string, ...args: unknown[]): void {
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.webContents.send(channel, ...args);
  }
}

function sendToOverlays(channel: string, ...args: unknown[]): void {
  for (const win of overlayWindows) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, ...args);
    }
  }
}

function sendToStream(channel: string, ...args: unknown[]): void {
  if (streamWindow && !streamWindow.isDestroyed()) {
    streamWindow.webContents.send(channel, ...args);
  }
}

function sendToAll(channel: string, ...args: unknown[]): void {
  sendToPanel(channel, ...args);
  sendToOverlays(channel, ...args);
  sendToStream(channel, ...args);
}

// ── App Lifecycle ──────────────────────────────────────────────────────

app.whenReady().then(() => {
  confirmGpuHealthy();

  // Initialize companion manager
  companion = new CompanionManager({
    onAssistantStateChanged: (state) => {
      if (state === 'processing') isAssistantActive = true;
      sendToAll(IPC.ASSISTANT_STATE_CHANGED, state);
      updateStreamForActivity();
    },
    onTutorialStateChanged: (state) => {
      isAssistantActive = state !== null;
      sendToPanel(IPC.TUTORIAL_STATE, state);
      sendToStream(IPC.TUTORIAL_STATE, state);
      updateStreamForActivity();
    },
    onError: (message) => {
      sendToPanel(IPC.ASSISTANT_ERROR, message);
      sendToStream(IPC.ASSISTANT_ERROR, message);
      // The panel was hidden for the screenshot, so bring it back —
      // otherwise the failure is invisible and the user just waits.
      if (panelWindow && !panelWindow.isDestroyed()) {
        panelWindow.show();
        panelWindow.focus();
      }
    },
    onElementDetected: (el) => sendToOverlays(IPC.ELEMENT_DETECTED, el),
    onSettingsChanged: (s) => sendToPanel(IPC.SETTINGS_CHANGED, s),
    onMemoryStatsChanged: (stats) => sendToPanel(IPC.MEMORY_STATS, stats),
    onChatEntryAdded: (entry) => sendToPanel(IPC.CHAT_ENTRY_ADDED, entry),
    onBeforeCapture: async () => {
      let hidAnything = false;
      for (const win of [panelWindow, streamWindow]) {
        if (win && !win.isDestroyed() && win.isVisible()) {
          win.hide();
          hidAnything = true;
        }
      }
      // Hiding is async at the compositor level — without this the
      // window is still in the frame we grab a moment later.
      if (hidAnything) await new Promise((r) => setTimeout(r, 180));
    },
    onCursorVisibilityChanged: (enabled) => applyOverlayVisibility(enabled),
    onStreamVisibilityChanged: (v) => applyStreamVisibility(v),
  });

  // Create tray
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Flicky');

  tray.on('click', () => togglePanel());
  tray.on('double-click', () => togglePanel());

  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show Panel', click: () => togglePanel() },
      { type: 'separator' },
      { label: 'Quit Flicky', click: () => app.quit() },
    ]),
  );

  // Create overlay windows for each display
  rebuildOverlays();
  screen.on('display-added', rebuildOverlays);
  screen.on('display-removed', rebuildOverlays);

  // Create the transparent stream window (hidden until the user opts in).
  {
    const settings = companion.getSettings();
    streamWindow = createStreamWindow(settings.streamWindowBounds);
    streamWindow.on('close', (e) => {
      // Don't let the user actually close the stream — just hide it and
      // flip the setting off so the toggle in General reflects reality.
      if (!isAppQuitting) {
        e.preventDefault();
        streamWindow?.hide();
        companion.setStreamVisibility('off');
      }
    });
    streamWindow.on('moved', persistStreamBounds);
    streamWindow.on('resized', persistStreamBounds);
    applyStreamVisibility(settings.streamVisibility);
  }

  // Sync the OS login-item state with our stored preference. Handles
  // the case where the user disables the login item externally (e.g.
  // via System Settings) — next launch reconciles the two.
  try {
    app.setLoginItemSettings({ openAtLogin: companion.getSettings().launchAtLogin });
  } catch (err) {
    console.error('[Flicky] initial setLoginItemSettings failed:', err);
  }

  // Global shortcut: bring up the panel so the user can type a question.
  let currentShortcut = '';

  const askHandler = () => {
    if (panelWindow && !panelWindow.isDestroyed() && panelWindow.isVisible()) {
      panelWindow.focus();
      return;
    }
    togglePanel();
  };

  function registerAskShortcut(accelerator: string): boolean {
    const previous = currentShortcut;
    try {
      if (previous) globalShortcut.unregister(previous);
      const ok = globalShortcut.register(accelerator, askHandler);
      if (ok) {
        currentShortcut = accelerator;
        return true;
      }
    } catch (err) {
      console.error('[Flicky] shortcut register failed:', err);
    }
    // Failure path: always try to restore the last-known-good binding so
    // the user isn't left without any shortcut at all, even when the
    // failing register call used the same accelerator as before.
    if (previous) {
      try {
        globalShortcut.register(previous, askHandler);
        currentShortcut = previous;
      } catch (err) {
        console.error('[Flicky] shortcut rollback failed:', err);
        currentShortcut = '';
      }
    }
    return false;
  }

  registerAskShortcut(companion.getSettings().askShortcut);
  companion.setShortcutReRegister(registerAskShortcut);

  ipcMain.on(IPC.SUSPEND_ASK_SHORTCUT, () => {
    if (currentShortcut) {
      try { globalShortcut.unregister(currentShortcut); } catch { /* no-op */ }
    }
  });
  ipcMain.on(IPC.RESUME_ASK_SHORTCUT, () => {
    registerAskShortcut(companion.getSettings().askShortcut);
  });

  // ── IPC Handlers ───────────────────────────────────────────────────

  ipcMain.handle(IPC.GET_SETTINGS, () => companion.getSettings());
  ipcMain.handle(IPC.GET_PERMISSIONS, () => companion.getPermissions());

  ipcMain.on(IPC.SEND_MESSAGE, (_e, text: string) => { void companion.sendMessage(text); });
  ipcMain.on(IPC.TUTORIAL_NEXT, () => companion.nextStep());
  ipcMain.on(IPC.TUTORIAL_STOP, () => companion.stopTutorial());
  ipcMain.handle(IPC.GET_TUTORIAL_STATE, () => companion.getTutorialState());

  ipcMain.on(IPC.TOGGLE_CURSOR, (_e, enabled) => companion.toggleCursor(enabled));
  ipcMain.on(IPC.SET_LAUNCH_AT_LOGIN, (_e, enabled) => companion.setLaunchAtLogin(enabled));
  ipcMain.on(IPC.SET_ASK_SHORTCUT, (_e, accel: string) => companion.setAskShortcut(accel));
  ipcMain.on(IPC.SET_STREAM_VISIBILITY, (_e, v: StreamVisibility) => companion.setStreamVisibility(v));
  ipcMain.on(IPC.SET_STREAM_WINDOW_BOUNDS, (_e, b: StreamWindowBounds) => companion.setStreamWindowBounds(b));
  ipcMain.on(IPC.REQUEST_PERMISSION, (_e, kind) => companion.requestPermission(kind));
  ipcMain.on(IPC.OPEN_EXTERNAL, (_e, url) => shell.openExternal(url));
  ipcMain.on(IPC.QUIT_APP, () => app.quit());
  ipcMain.on(IPC.REPLAY_ONBOARDING, () => companion.replayOnboarding());
  ipcMain.on(IPC.COMPLETE_ONBOARDING, () => companion.completeOnboarding());
  ipcMain.on(IPC.CLEAR_CONTEXT, () => companion.clearContext());
  ipcMain.handle(IPC.COMPACT_CONTEXT, () => companion.compactContext());
  ipcMain.handle(IPC.GET_MEMORY_STATS, () => companion.getMemoryStats());
  ipcMain.handle(IPC.GET_CHAT_HISTORY, () => companion.getChatHistory());
  ipcMain.on(IPC.CLEAR_CHAT_HISTORY, () => companion.clearChatHistory());

  // API Key Management
  ipcMain.on(IPC.SET_API_KEY, (_e, name, value) => companion.setApiKey(name, value));
  ipcMain.on(IPC.DELETE_API_KEY, (_e, name) => companion.deleteApiKey(name));
  ipcMain.handle(IPC.GET_API_KEY_STATUS, () => companion.getApiKeyStatus());

  // Track cursor position for overlay rendering
  setInterval(() => {
    const pos = screen.getCursorScreenPoint();
    sendToOverlays(IPC.CURSOR_POSITION, pos);
  }, 16); // ~60fps

  // Poll permissions
  setInterval(async () => {
    const perms = await companion.getPermissions();
    sendToPanel(IPC.PERMISSION_STATUS, perms);
  }, 1500);

  // Open the main window on first launch.
  togglePanel();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  // Drain any pending chat-history writes before exit.
  chatHistory.flushSync();
});

// macOS: don't quit when all windows are closed (tray app)
app.on('window-all-closed', () => {
  // Don't quit — this is a tray app
});

// ── Window Management ──────────────────────────────────────────────────

function togglePanel(): void {
  if (panelWindow && !panelWindow.isDestroyed()) {
    if (panelWindow.isVisible() && panelWindow.isFocused()) {
      panelWindow.hide();
      return;
    }
    panelWindow.show();
    panelWindow.focus();
    return;
  }

  panelWindow = createPanelWindow();
  panelWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error('[Flicky] Panel FAILED to load:', code, desc, url);
  });
  panelWindow.on('close', (e) => {
    // Don't destroy on close — hide so reopening is instant and keeps state.
    if (!isAppQuitting) {
      e.preventDefault();
      panelWindow?.hide();
    }
  });

  panelWindow.show();
  panelWindow.focus();
}

function rebuildOverlays(): void {
  // Destroy existing overlays
  for (const win of overlayWindows) {
    if (!win.isDestroyed()) win.destroy();
  }

  overlayWindows = screen.getAllDisplays().map((display) => createOverlayWindow(display));
  // Respect the persisted "Show cursor" setting — if the user has it
  // turned off, the overlays are created but hidden so we can still
  // route element-detected events into their renderers without a
  // visible window on screen.
  applyOverlayVisibility(companion.getSettings().isClickyCursorEnabled);
}

function applyOverlayVisibility(enabled: boolean): void {
  for (const win of overlayWindows) {
    if (win.isDestroyed()) continue;
    if (enabled) {
      win.showInactive();
    } else {
      win.hide();
    }
  }
}

/**
 * Show or hide the stream window based on the current visibility
 * setting. 'responses' mode is refined further by updateStreamForActivity
 * which flicks it on while a tutorial is being fetched or shown.
 */
function applyStreamVisibility(v: StreamVisibility): void {
  if (!streamWindow || streamWindow.isDestroyed()) return;
  if (v === 'always') {
    streamWindow.showInactive();
  } else if (v === 'off') {
    streamWindow.hide();
  } else {
    // 'responses' — reconcile with whatever the assistant is currently
    // doing so switching *into* this mode immediately reflects reality.
    updateStreamForActivity();
  }
}

function updateStreamForActivity(): void {
  if (!streamWindow || streamWindow.isDestroyed()) return;
  const v = companion.getSettings().streamVisibility;
  if (v === 'off') return;
  // 'always' still needs re-showing here: the pre-capture hook hides the
  // window for the screenshot, and this is what brings it back.
  if (v === 'always' || isAssistantActive) {
    streamWindow.showInactive();
  } else {
    streamWindow.hide();
  }
}

function persistStreamBounds(): void {
  if (!streamWindow || streamWindow.isDestroyed()) return;
  const [x, y] = streamWindow.getPosition();
  const [width, height] = streamWindow.getSize();
  companion.setStreamWindowBounds({ x, y, width, height });
}
