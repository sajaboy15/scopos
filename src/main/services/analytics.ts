import { PostHog } from 'posthog-node';
import { app } from 'electron';

let client: PostHog | null = null;
let distinctId = 'anonymous';

export function initAnalytics(apiKey: string, host: string): void {
  if (!apiKey) return;
  client = new PostHog(apiKey, { host });
  distinctId = `flicky-${Date.now()}`;
}

function capture(event: string, properties?: Record<string, unknown>): void {
  client?.capture({
    distinctId,
    event,
    properties: {
      ...properties,
      app_version: app.getVersion(),
      platform: process.platform,
    },
  });
}

// ── App Lifecycle ──────────────────────────────────────────────────────

export const trackAppOpened = () => capture('app_opened');

// ── Onboarding ─────────────────────────────────────────────────────────

export const trackOnboardingStarted = () => capture('onboarding_started');
export const trackOnboardingReplayed = () => capture('onboarding_replayed');
export const trackOnboardingVideoCompleted = () => capture('onboarding_video_completed');
export const trackOnboardingDemoTriggered = () => capture('onboarding_demo_triggered');

// ── Permissions ────────────────────────────────────────────────────────

export const trackAllPermissionsGranted = () => capture('all_permissions_granted');
export const trackPermissionGranted = (permission: string) =>
  capture('permission_granted', { permission });

// ── Assistant Interactions ─────────────────────────────────────────────

export const trackUserMessageSent = (message: string) =>
  capture('user_message_sent', { message, char_count: message.length });
export const trackStepsReceived = (stepCount: number) =>
  capture('steps_received', { step_count: stepCount });
export const trackStepAdvanced = (index: number) =>
  capture('step_advanced', { step_index: index });
export const trackElementPointed = (label: string) =>
  capture('element_pointed', { element_label: label });

// ── Errors ─────────────────────────────────────────────────────────────

export const trackResponseError = (error: string) =>
  capture('response_error', { error_message: error });

// ── Shutdown ───────────────────────────────────────────────────────────

export async function shutdownAnalytics(): Promise<void> {
  await client?.shutdown();
}
