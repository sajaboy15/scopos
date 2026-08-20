import type { ScreenCapture, DetectedElement, StepTargetHint } from '../../shared/types';

/**
 * Map a step's target hint from screenshot pixel space into the display
 * coordinate space the overlay windows draw in.
 *
 * Returns null when the hint is absent or names a screen we didn't
 * capture — the step is still shown, just without an arrow.
 */
export function resolveTarget(
  hint: StepTargetHint | null,
  screenshots: ScreenCapture[],
): DetectedElement | null {
  if (!hint) return null;

  const screenshot = screenshots[hint.screen_index];
  if (!screenshot) return null;

  const scaleX = screenshot.displayBounds.width / screenshot.imageWidth;
  const scaleY = screenshot.displayBounds.height / screenshot.imageHeight;

  return {
    x: screenshot.displayBounds.x + hint.x * scaleX,
    y: screenshot.displayBounds.y + hint.y * scaleY,
    label: hint.label,
    screenIndex: hint.screen_index,
  };
}
