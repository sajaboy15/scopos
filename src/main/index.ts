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
    onElementDetected: (el) => {
      sendToOverlays(IPC.ELEMENT_DETECTED, el);
      // A fresh pointing target is exactly when the arrow has to be
      // visible — re-assert it on top in case the step window (or
      // anything else in our topmost group) was raised more recently.
      if (el) raiseOverlaysAboveEverything();
    },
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
  tray.setToolTip('Scopos');

  tray.on('click', () => togglePanel());
  tray.on('double-click', () => togglePanel());

  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show Panel', click: () => togglePanel() },
      { type: 'separator' },
      { label: 'Quit Scopos', click: () => app.quit() },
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
      // Belt-and-braces: the window is non-activating (see windows.ts)
      // so it shouldn't be able to receive a native close request in the
      // first place, but if something still reaches this, only Alt+X is
      // allowed to hide the window — swallow it rather than closing.
      if (!isAppQuitting) e.preventDefault();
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
    } else {
      togglePanel();
    }
    // The step window is alwaysOnTop but non-activating (showInactive), so
    // its z-order can still fall behind whatever the user was just working
    // in (browser tabs, another app). Raise it every time the shortcut
    // fires so it comes forward together with the panel instead of
    // silently staying buried.
    if (streamWindow && !streamWindow.isDestroyed() && streamWindow.isVisible()) {
      streamWindow.moveTop();
      raiseOverlaysAboveEverything();
    }
  };

  // Generic register/unregister helper shared by the panel and the step
  // window's own shortcut — each keeps its own current-accelerator slot
  // and handler, but the register/rollback logic is identical.
  function makeShortcutRegistrar(handler: () => void) {
    let current = '';
    function register(accelerator: string): boolean {
      const previous = current;
      try {
        if (previous) globalShortcut.unregister(previous);
        const ok = globalShortcut.register(accelerator, handler);
        if (ok) {
          current = accelerator;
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
          globalShortcut.register(previous, handler);
          current = previous;
        } catch (err) {
          console.error('[Flicky] shortcut rollback failed:', err);
          current = '';
        }
      }
      return false;
    }
    function unregister(): void {
      if (current) {
        try { globalShortcut.unregister(current); } catch { /* no-op */ }
      }
    }
    return { register, unregister };
  }

  const askShortcutReg = makeShortcutRegistrar(askHandler);
  registerAskShortcut(companion.getSettings().askShortcut);
  companion.setShortcutReRegister(registerAskShortcut);
  function registerAskShortcut(accelerator: string): boolean {
    return askShortcutReg.register(accelerator);
  }

  ipcMain.on(IPC.SUSPEND_ASK_SHORTCUT, () => askShortcutReg.unregister());
  ipcMain.on(IPC.RESUME_ASK_SHORTCUT, () => registerAskShortcut(companion.getSettings().askShortcut));

  // Steps shortcut: an independent toggle for the step window alone, so
  // it can be brought forward (or put away) without touching the panel —
  // the two windows occupy separate spaces and shouldn't be tied to one key.
  const stepsHandler = () => {
    if (!streamWindow || streamWindow.isDestroyed()) return;
    // Respect an explicit "never show" setting rather than overriding it.
    if (companion.getSettings().streamVisibility === 'off') return;
    // Toggle on visibility alone, not focus — the user clicking into the
    // app they're being walked through (to actually perform the step)
    // takes focus away from this window without hiding it, and Alt+X
    // pressed after that should still close it rather than re-show it.
    if (streamWindow.isVisible()) {
      streamWindow.hide();
    } else {
      showSteps();
    }
  };
  const stepsShortcutReg = makeShortcutRegistrar(stepsHandler);
  registerStepsShortcut(companion.getSettings().stepsShortcut);
  companion.setStepsShortcutReRegister(registerStepsShortcut);
  function registerStepsShortcut(accelerator: string): boolean {
    return stepsShortcutReg.register(accelerator);
  }

  ipcMain.on(IPC.SUSPEND_STEPS_SHORTCUT, () => stepsShortcutReg.unregister());
  ipcMain.on(IPC.RESUME_STEPS_SHORTCUT, () => registerStepsShortcut(companion.getSettings().stepsShortcut));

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
  ipcMain.on(IPC.SET_STEPS_SHORTCUT, (_e, accel: string) => companion.setStepsShortcut(accel));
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
 * Re-assert the pointer overlay as the topmost of our own always-on-top
 * windows. On Windows, the `level` argument to setAlwaysOnTop is a
 * macOS-only concept — every always-on-top window there is just flatly
 * "topmost", and which one actually renders on top of the others is
 * decided purely by whichever was raised (moveTop) most recently. So
 * every time the step window gets raised, the overlay has to be raised
 * again right after it, or the arrow — and whatever it's pointing at —
 * can end up hidden underneath the step window.
 */
function raiseOverlaysAboveEverything(): void {
  for (const win of overlayWindows) {
    if (!win.isDestroyed()) win.moveTop();
  }
}

/**
 * Show the step window and pin it to the front. Used everywhere the
 * window needs to appear so it always ends up above whatever else is on
 * screen, not just visible.
 *
 * Always non-activating (the window is `focusable: false` — see
 * windows.ts) — there's no "show and focus" variant, since focusing it
 * is exactly what we don't want.
 */
function showSteps(): void {
  if (!streamWindow || streamWindow.isDestroyed()) return;
  streamWindow.showInactive();
  streamWindow.moveTop();
  raiseOverlaysAboveEverything();
}

/**
 * Apply the current visibility setting. 'responses' mode is refined
 * further by updateStreamForActivity, which shows the window once a
 * tutorial starts. Note there is no hide branch here beyond 'off' —
 * once shown, only Alt+X (stepsHandler) is allowed to hide this window.
 */
function applyStreamVisibility(v: StreamVisibility): void {
  if (!streamWindow || streamWindow.isDestroyed()) return;
  if (v === 'always') {
    showSteps();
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
  // Reveals the window when there's something to show; deliberately
  // never hides it when activity ends — that's Alt+X's job alone, not
  // an automatic reaction to the assistant going idle.
  if (v === 'always' || isAssistantActive) {
    showSteps();
  }
}

function persistStreamBounds(): void {
  if (!streamWindow || streamWindow.isDestroyed()) return;
  const [x, y] = streamWindow.getPosition();
  const [width, height] = streamWindow.getSize();
  companion.setStreamWindowBounds({ x, y, width, height });
}
