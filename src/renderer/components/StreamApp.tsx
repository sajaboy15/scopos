import { useEffect, useState } from 'react';
import type { AssistantState, TutorialState } from '../../shared/types';

/**
 * The transparent floating window that walks the user through one step
 * at a time. It shows a single instruction plus a "next" control; the
 * blue overlay cursor points at that step's element in parallel.
 *
 * Advancing is always an explicit user action — nothing here is on a
 * timer. The window chrome (size / position / drag) is handled by the
 * main process; this component only draws what's inside.
 */
export function StreamApp() {
  const [tutorial, setTutorial] = useState<TutorialState | null>(null);
  const [assistantState, setAssistantState] = useState<AssistantState>('idle');
  const [error, setError] = useState<string | null>(null);

  // The stream window can be opened mid-tutorial, so pull the current
  // step on mount rather than waiting for the next state change.
  useEffect(() => {
    let cancelled = false;
    window.flicky
      .getTutorialState()
      .then((s) => { if (!cancelled) setTutorial(s); })
      .catch(() => { /* non-fatal */ });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const unsubs = [
      window.flicky.onAssistantStateChanged((s) => {
        setAssistantState(s);
        if (s === 'processing') setError(null);
      }),
      window.flicky.onTutorialState((s) => {
        setTutorial(s);
        setError(null);
      }),
      window.flicky.onAssistantError(setError),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const step = tutorial ? tutorial.steps[tutorial.index] : null;
  const total = tutorial?.steps.length ?? 0;
  const isLast = tutorial ? tutorial.index === total - 1 : false;

  // Keyboard parity with the button — same explicit action, less mousing.
  useEffect(() => {
    if (!step) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === 'ArrowRight') window.flicky.nextStep();
      else if (e.key === 'Escape') window.flicky.stopTutorial();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  return (
    <div className="stream-root">
      <div className="stream-head">
        <span className="title">
          {step ? `Step ${tutorial!.index + 1} of ${total}` : 'Flicky'}
        </span>
        {step && (
          <button
            className="btn"
            title="Stop this walkthrough (Esc)"
            onClick={() => window.flicky.stopTutorial()}
          >
            stop
          </button>
        )}
      </div>

      <div className="stream-body">
        {error ? (
          <div className="stream-error">{error}</div>
        ) : step ? (
          <>
            <div className="stream-step">{step.instruction}</div>
            {!step.target_hint && (
              <div className="stream-nohint">
                Not visible on screen yet — follow the text for this one.
              </div>
            )}
          </>
        ) : assistantState === 'processing' ? (
          <div className="stream-empty">Looking at your screen…</div>
        ) : (
          <div className="stream-empty">
            Ask a question in the Flicky panel and the steps will appear here.
          </div>
        )}
      </div>

      {step && (
        <div className="stream-foot">
          <div className="stream-dots">
            {tutorial!.steps.map((s, i) => (
              <span key={s.step} className={`dot ${i === tutorial!.index ? 'on' : ''}`} />
            ))}
          </div>
          <button className="btn primary" onClick={() => window.flicky.nextStep()}>
            {isLast ? 'Done' : 'Next'}
          </button>
        </div>
      )}
    </div>
  );
}
