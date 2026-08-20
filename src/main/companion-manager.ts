import { app, systemPreferences, shell, desktopCapturer } from 'electron';
import { ClaudeAPI } from './services/claude-api';
import { captureAllDisplays } from './services/screen-capture';
import { resolveTarget } from './services/element-detector';
import { ContextManager } from './services/context-manager';
import * as settingsStore from './services/settings-store';
import * as keyStore from './services/key-store';
import * as chatHistory from './services/chat-history-store';
import * as analytics from './services/analytics';
import type {
  AssistantState,
  FlickySettings,
  DetectedElement,
  ScreenCapture,
  ApiKeyName,
  MemoryStats,
  ChatEntry,
  TutorialState,
  StreamVisibility,
  StreamWindowBounds,
} from '../shared/types';

export interface CompanionCallbacks {
  onAssistantStateChanged: (state: AssistantState) => void;
  onTutorialStateChanged: (state: TutorialState | null) => void;
  onError: (message: string) => void;
  onElementDetected: (element: DetectedElement | null) => void;
  onSettingsChanged: (settings: FlickySettings) => void;
  onMemoryStatsChanged: (stats: MemoryStats) => void;
  onChatEntryAdded: (entry: ChatEntry) => void;
  /**
   * Called right before the screen is captured. The panel and step
   * windows sit on top of the very UI the user is asking about, so they
   * have to be off screen before the shot is taken.
   */
  onBeforeCapture: () => Promise<void>;
  onCursorVisibilityChanged: (enabled: boolean) => void;
  onStreamVisibilityChanged: (v: StreamVisibility) => void;
}

export class CompanionManager {
  private callbacks: CompanionCallbacks;

  private claude: ClaudeAPI;
  private context: ContextManager;

  private lastScreenshots: ScreenCapture[] = [];
  private reRegisterShortcut: ((accel: string) => boolean) | null = null;
  private reRegisterStepsShortcut: ((accel: string) => boolean) | null = null;

  /** The tutorial currently on screen, or null when nothing is running. */
  private tutorial: TutorialState | null = null;

  /**
   * Monotonic turn counter. A new question bumps this; any still-running
   * callbacks from the previous turn check if their captured id still
   * matches before they're allowed to mutate shared state.
   */
  private turnId = 0;
  private currentAbort: AbortController | null = null;

  constructor(callbacks: CompanionCallbacks) {
    this.callbacks = callbacks;
    this.claude = new ClaudeAPI();
    this.context = new ContextManager();

    analytics.initAnalytics('', 'https://us.i.posthog.com');
    analytics.trackAppOpened();
  }

  // ── Settings ─────────────────────────────────────────────────────────

  getSettings(): FlickySettings {
    const stored = settingsStore.getAll();
    return {
      ...stored,
      apiKeyStatus: keyStore.getKeyStatus(),
      encryptionAvailable: keyStore.isEncryptionAvailable(),
    };
  }

  toggleCursor(enabled: boolean): void {
    settingsStore.set('isClickyCursorEnabled', enabled);
    this.callbacks.onCursorVisibilityChanged(enabled);
    this.emitSettings();
  }

  setStreamVisibility(v: StreamVisibility): void {
    settingsStore.set('streamVisibility', v);
    this.callbacks.onStreamVisibilityChanged(v);
    this.emitSettings();
  }

  setStreamWindowBounds(b: StreamWindowBounds): void {
    settingsStore.set('streamWindowBounds', b);
    this.emitSettings();
  }

  setShortcutReRegister(fn: (accel: string) => boolean): void {
    this.reRegisterShortcut = fn;
  }

  setStepsShortcutReRegister(fn: (accel: string) => boolean): void {
    this.reRegisterStepsShortcut = fn;
  }

  setAskShortcut(accelerator: string): void {
    const previous = settingsStore.get('askShortcut');
    if (!this.reRegisterShortcut) {
      settingsStore.set('askShortcut', accelerator);
      this.emitSettings();
      return;
    }
    const ok = this.reRegisterShortcut(accelerator);
    if (ok) {
      settingsStore.set('askShortcut', accelerator);
    } else {
      console.warn('[Flicky] Failed to register shortcut', accelerator, '— reverting to', previous);
      this.reRegisterShortcut(previous);
    }
    this.emitSettings();
  }

  setStepsShortcut(accelerator: string): void {
    const previous = settingsStore.get('stepsShortcut');
    if (!this.reRegisterStepsShortcut) {
      settingsStore.set('stepsShortcut', accelerator);
      this.emitSettings();
      return;
    }
    const ok = this.reRegisterStepsShortcut(accelerator);
    if (ok) {
      settingsStore.set('stepsShortcut', accelerator);
    } else {
      console.warn('[Flicky] Failed to register shortcut', accelerator, '— reverting to', previous);
      this.reRegisterStepsShortcut(previous);
    }
    this.emitSettings();
  }

  setLaunchAtLogin(enabled: boolean): void {
    settingsStore.set('launchAtLogin', enabled);
    try {
      app.setLoginItemSettings({ openAtLogin: enabled });
    } catch (err) {
      console.error('[Flicky] setLoginItemSettings failed:', err);
    }
    this.emitSettings();
  }

  completeOnboarding(): void {
    settingsStore.set('onboardingComplete', true);
    this.emitSettings();
  }

  replayOnboarding(): void {
    settingsStore.set('onboardingComplete', false);
    analytics.trackOnboardingReplayed();
    this.emitSettings();
  }

  // ── Context / Memory ─────────────────────────────────────────────────

  clearContext(): void {
    this.context.clear();
    this.emitMemoryStats();
  }

  async compactContext(): Promise<{ ok: boolean; error?: string }> {
    if (!this.context.canCompact()) {
      return { ok: false, error: 'Need at least two exchanges before compacting.' };
    }
    try {
      await this.context.compact(true);
      this.emitMemoryStats();
      return { ok: true };
    } catch (err) {
      this.emitMemoryStats();
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  getMemoryStats(): MemoryStats {
    return this.context.getStats();
  }

  // ── Chat history ─────────────────────────────────────────────────────

  getChatHistory(): ChatEntry[] {
    return chatHistory.getAll();
  }

  clearChatHistory(): void {
    chatHistory.clear();
  }

  // ── API Keys ─────────────────────────────────────────────────────────

  setApiKey(name: ApiKeyName, value: string): void {
    keyStore.setApiKey(name, value);
    this.emitSettings();
  }

  deleteApiKey(name: ApiKeyName): void {
    keyStore.deleteApiKey(name);
    this.emitSettings();
  }

  getApiKeyStatus(): Record<ApiKeyName, boolean> {
    return keyStore.getKeyStatus();
  }

  // ── Permissions ──────────────────────────────────────────────────────

  async getPermissions(): Promise<Record<string, boolean>> {
    const perms: Record<string, boolean> = { screen: false };
    if (process.platform === 'darwin') {
      perms.screen = systemPreferences.getMediaAccessStatus('screen') === 'granted';
    } else {
      perms.screen = true;
    }
    return perms;
  }

  async requestPermission(kind: string): Promise<void> {
    if (process.platform !== 'darwin') return;
    if (kind !== 'screen') return;

    const status = systemPreferences.getMediaAccessStatus('screen');
    if (status === 'not-determined') {
      // No askForMediaAccess equivalent for screen — but actually
      // *attempting* a capture provokes the system prompt the first time.
      try {
        await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: 1, height: 1 },
        });
      } catch (err) {
        console.error('[Flicky] screen permission probe failed:', err);
      }
    } else if (status === 'denied' || status === 'restricted') {
      shell.openExternal(
        'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
      );
    }
  }

  // ── Ask Pipeline ─────────────────────────────────────────────────────

  /**
   * Capture the screen, ask Claude for the steps, and start showing them.
   * A new question supersedes whatever was running before.
   */
  async sendMessage(text: string): Promise<void> {
    const question = text.trim();
    if (!question) return;

    // Bump the turn and abort any in-flight work from the previous one.
    this.turnId += 1;
    const myTurnId = this.turnId;
    if (this.currentAbort) {
      this.currentAbort.abort();
      this.currentAbort = null;
    }
    const abort = new AbortController();
    this.currentAbort = abort;
    const isCurrent = () => this.turnId === myTurnId;

    // Clear the previous tutorial before capturing, so the overlay's own
    // cursor and step bubble aren't part of the screenshot we send.
    this.setTutorial(null);
    this.callbacks.onElementDetected(null);

    analytics.trackUserMessageSent(question);
    this.setAssistantState('processing');

    try {
      await this.callbacks.onBeforeCapture();
      this.lastScreenshots = await captureAllDisplays();
    } catch (err) {
      console.error('Screen capture failed:', err);
      this.lastScreenshots = [];
    }
    if (!isCurrent()) return;

    try {
      const result = await this.claude.getSteps(
        question,
        this.lastScreenshots,
        this.context.getMessagesForSend(),
        abort.signal,
      );
      // Null means this turn was superseded mid-flight.
      if (!result || !isCurrent()) return;

      analytics.trackStepsReceived(result.steps.length);

      const transcript = result.steps.map((s) => `${s.step}. ${s.instruction}`).join('\n');

      await this.context.recordExchange(question, transcript, {
        inputTokens: result.usage?.inputTokens,
        outputTokens: result.usage?.outputTokens,
      });
      if (!isCurrent()) return;
      this.emitMemoryStats();

      const entry = chatHistory.append({ userText: question, assistantText: transcript });
      this.callbacks.onChatEntryAdded(entry);

      this.setTutorial({ steps: result.steps, index: 0 });
    } catch (err) {
      if (!isCurrent()) return;
      const message = err instanceof Error ? err.message : String(err);
      console.error('Claude request failed:', err);
      analytics.trackResponseError(message);
      this.callbacks.onError(message);
    } finally {
      if (isCurrent()) {
        this.setAssistantState('idle');
        if (this.currentAbort === abort) this.currentAbort = null;
      }
    }
  }

  /** Advance to the next step, or finish if this was the last one. */
  nextStep(): void {
    if (!this.tutorial) return;
    const next = this.tutorial.index + 1;
    if (next >= this.tutorial.steps.length) {
      this.stopTutorial();
      return;
    }
    analytics.trackStepAdvanced(next);
    this.setTutorial({ steps: this.tutorial.steps, index: next });
  }

  stopTutorial(): void {
    this.setTutorial(null);
  }

  getTutorialState(): TutorialState | null {
    return this.tutorial;
  }

  // ── Internal ─────────────────────────────────────────────────────────

  /**
   * Single place that publishes tutorial changes: it pushes the step text
   * to the stream window and the arrow target to the overlays, so the two
   * can never drift apart.
   */
  private setTutorial(state: TutorialState | null): void {
    this.tutorial = state;
    this.callbacks.onTutorialStateChanged(state);

    if (!state) {
      this.callbacks.onElementDetected(null);
      return;
    }

    const step = state.steps[state.index];
    const element = resolveTarget(step?.target_hint ?? null, this.lastScreenshots);
    // A step without a locatable target still shows its text; the arrow
    // simply stays put rather than pointing somewhere wrong.
    this.callbacks.onElementDetected(element);
    if (element) analytics.trackElementPointed(element.label);
  }

  private setAssistantState(state: AssistantState): void {
    this.callbacks.onAssistantStateChanged(state);
  }

  private emitSettings(): void {
    this.callbacks.onSettingsChanged(this.getSettings());
  }

  private emitMemoryStats(): void {
    this.callbacks.onMemoryStatsChanged(this.context.getStats());
  }
}
