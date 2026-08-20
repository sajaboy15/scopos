// ── Assistant State ────────────────────────────────────────────────────

export type AssistantState = 'idle' | 'processing';

// ── Overlay / Displays ─────────────────────────────────────────────────

export interface DisplayInfo {
  id: number;
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

/**
 * Prefix used to hand an overlay window its display info through
 * `webPreferences.additionalArguments`, so the renderer can read it
 * synchronously at startup instead of racing an IPC message.
 */
export const DISPLAY_INFO_ARG_PREFIX = '--flicky-display-info=';

// ── Screen Capture ─────────────────────────────────────────────────────

export interface ScreenCapture {
  dataBase64: string;
  displayId: number;
  imageWidth: number;
  imageHeight: number;
  displayBounds: { x: number; y: number; width: number; height: number };
  isCursorScreen: boolean;
}

// ── Claude API ─────────────────────────────────────────────────────────

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
}

// ── Tutorial Steps ─────────────────────────────────────────────────────

/**
 * Where on screen a step's target sits, in screenshot pixel space.
 * Omitted (null) when the model can't locate the element — the step is
 * still shown as text and the user can advance past it.
 */
export interface StepTargetHint {
  x: number;
  y: number;
  screen_index: number;
  label: string;
}

/** One step of a tutorial, exactly as Claude returns it. */
export interface TutorialStep {
  step: number;
  instruction: string;
  target_hint: StepTargetHint | null;
}

/** The tutorial currently on screen; null when nothing is running. */
export interface TutorialState {
  steps: TutorialStep[];
  /** Zero-based index into `steps`. */
  index: number;
}

// ── Element Pointing ───────────────────────────────────────────────────

export interface DetectedElement {
  x: number;
  y: number;
  label: string;
  screenIndex: number;
}

// ── API Keys ───────────────────────────────────────────────────────────

export type ApiKeyName = 'anthropic';

export interface ApiKeyStatus {
  anthropic: boolean;
}

// ── Chat History ───────────────────────────────────────────────────────

export interface ChatEntry {
  id: string;
  timestamp: number;
  userText: string;
  assistantText: string;
}

// ── Memory / Context ───────────────────────────────────────────────────

export interface MemoryStats {
  /** Approximate total tokens currently held in context. */
  tokens: number;
  /** Soft cap that triggers auto-compaction. */
  tokenBudget: number;
  /** Full messages held verbatim. */
  messageCount: number;
  /** Messages that have been summarized into the rolling summary. */
  summarizedCount: number;
  /** Whether a rolling summary is currently prepended to context. */
  hasSummary: boolean;
  /** Unix ms of last auto/manual compaction, or null. */
  lastCompactedAt: number | null;
}

// ── Settings ───────────────────────────────────────────────────────────

export type StreamVisibility = 'off' | 'responses' | 'always';

export interface StreamWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FlickySettings {
  // General
  isClickyCursorEnabled: boolean;
  launchAtLogin: boolean;
  /** Global shortcut that opens the panel so the user can type a question. */
  askShortcut: string;
  /** Global shortcut that brings the step window to the front on its own. */
  stepsShortcut: string;
  /**
   * Controls the transparent stream window:
   * - 'off'       — never shown
   * - 'responses' — shown only while a tutorial is running
   * - 'always'    — shown continuously once the app starts
   */
  streamVisibility: StreamVisibility;
  /** Last known position + size of the stream window; null = auto-place. */
  streamWindowBounds: StreamWindowBounds | null;

  // Lifecycle
  onboardingComplete: boolean;
  apiKeyStatus: ApiKeyStatus;
  /** false when OS safeStorage is unavailable (keys stored unencrypted). */
  encryptionAvailable: boolean;
}

export const DEFAULT_SETTINGS: FlickySettings = {
  isClickyCursorEnabled: true,
  launchAtLogin: false,
  askShortcut: 'Alt+Space',
  stepsShortcut: 'Alt+X',
  streamVisibility: 'responses',
  streamWindowBounds: null,

  onboardingComplete: false,
  apiKeyStatus: { anthropic: false },
  encryptionAvailable: true,
};

// ── IPC Channels ───────────────────────────────────────────────────────

export const IPC = {
  // Main → Renderer
  ASSISTANT_STATE_CHANGED: 'assistant-state-changed',
  TUTORIAL_STATE: 'tutorial-state',
  ASSISTANT_ERROR: 'assistant-error',
  ELEMENT_DETECTED: 'element-detected',
  CURSOR_POSITION: 'cursor-position',
  SETTINGS_CHANGED: 'settings-changed',
  PERMISSION_STATUS: 'permission-status',
  MEMORY_STATS: 'memory-stats',
  CHAT_ENTRY_ADDED: 'chat-entry-added',

  // Renderer → Main
  SEND_MESSAGE: 'send-message',
  TUTORIAL_NEXT: 'tutorial-next',
  TUTORIAL_STOP: 'tutorial-stop',
  GET_TUTORIAL_STATE: 'get-tutorial-state',
  TOGGLE_CURSOR: 'toggle-cursor',
  SET_LAUNCH_AT_LOGIN: 'set-launch-at-login',
  SET_ASK_SHORTCUT: 'set-ask-shortcut',
  SET_STEPS_SHORTCUT: 'set-steps-shortcut',
  SET_STREAM_VISIBILITY: 'set-stream-visibility',
  SET_STREAM_WINDOW_BOUNDS: 'set-stream-window-bounds',
  SUSPEND_ASK_SHORTCUT: 'suspend-ask-shortcut',
  RESUME_ASK_SHORTCUT: 'resume-ask-shortcut',
  SUSPEND_STEPS_SHORTCUT: 'suspend-steps-shortcut',
  RESUME_STEPS_SHORTCUT: 'resume-steps-shortcut',
  GET_SETTINGS: 'get-settings',
  GET_PERMISSIONS: 'get-permissions',
  REQUEST_PERMISSION: 'request-permission',
  OPEN_EXTERNAL: 'open-external',
  QUIT_APP: 'quit-app',
  REPLAY_ONBOARDING: 'replay-onboarding',
  COMPLETE_ONBOARDING: 'complete-onboarding',
  CLEAR_CONTEXT: 'clear-context',
  COMPACT_CONTEXT: 'compact-context',
  GET_MEMORY_STATS: 'get-memory-stats',
  GET_CHAT_HISTORY: 'get-chat-history',
  CLEAR_CHAT_HISTORY: 'clear-chat-history',

  // API Key Management
  SET_API_KEY: 'set-api-key',
  DELETE_API_KEY: 'delete-api-key',
  GET_API_KEY_STATUS: 'get-api-key-status',
} as const;
