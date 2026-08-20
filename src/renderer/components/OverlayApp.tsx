import { useState, useEffect, useRef, useCallback } from 'react';
import type { AssistantState, DetectedElement, DisplayInfo } from '../../shared/types';

// Offset the companion cursor ~1/5 inch (≈19px at 96dpi) down-right
// of the real mouse so the tip doesn't sit directly on top of it.
const FOLLOW_OFFSET_X = 14;
const FOLLOW_OFFSET_Y = 8;

type CursorMode = 'following' | 'navigating' | 'holding' | 'returning';

export function OverlayApp() {
  const [assistantState, setAssistantState] = useState<AssistantState>('idle');
  const [cursorPos, setCursorPos] = useState({ x: 0, y: 0 });
  const [targetLabel, setTargetLabel] = useState('');
  const [cursorMode, setCursorMode] = useState<CursorMode>('following');
  const [companionPos, setCompanionPos] = useState({ x: 0, y: 0 });
  const [isCursorOnThisDisplay, setIsCursorOnThisDisplay] = useState(false);
  // Seeded synchronously from the window's launch arguments so the first
  // cursor-position message already has a coordinate space to map into.
  const displayRef = useRef<DisplayInfo | null>(window.flicky.getDisplayInfo());
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const returnAnimRef = useRef<number | null>(null);
  const cursorPosRef = useRef({ x: 0, y: 0 });
  const companionPosRef = useRef({ x: 0, y: 0 });

  const setCursorModeSync = useCallback((mode: CursorMode) => {
    setCursorMode(mode);
  }, []);

  const setCompanionPosSync = useCallback((pos: { x: number; y: number }) => {
    companionPosRef.current = pos;
    setCompanionPos(pos);
  }, []);

  const startReturnAnimation = useCallback(() => {
    setCursorModeSync('returning');

    const animate = () => {
      const raw = cursorPosRef.current;
      const target = { x: raw.x + FOLLOW_OFFSET_X, y: raw.y + FOLLOW_OFFSET_Y };
      const current = companionPosRef.current;
      const dx = target.x - current.x;
      const dy = target.y - current.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 2) {
        setCompanionPosSync(target);
        setCursorModeSync('following');
        returnAnimRef.current = null;
        return;
      }

      const next = { x: current.x + dx * 0.08, y: current.y + dy * 0.08 };
      setCompanionPosSync(next);
      returnAnimRef.current = requestAnimationFrame(animate);
    };

    returnAnimRef.current = requestAnimationFrame(animate);
  }, [setCursorModeSync, setCompanionPosSync]);

  useEffect(() => {
    if (cursorMode === 'following') {
      setCompanionPosSync({
        x: cursorPos.x + FOLLOW_OFFSET_X,
        y: cursorPos.y + FOLLOW_OFFSET_Y,
      });
    }
    cursorPosRef.current = cursorPos;
  }, [cursorPos, cursorMode, setCompanionPosSync]);

  useEffect(() => {
    const unsubDisplayInfo = window.flicky.onDisplayInfo((info) => {
      displayRef.current = info;
    });

    const unsubs = [
      window.flicky.onAssistantStateChanged(setAssistantState),
      window.flicky.onCursorPosition((pos) => {
        const bounds = displayRef.current?.bounds;
        if (bounds) {
          const onThis =
            pos.x >= bounds.x && pos.x < bounds.x + bounds.width &&
            pos.y >= bounds.y && pos.y < bounds.y + bounds.height;
          setIsCursorOnThisDisplay(onThis);
          setCursorPos({ x: pos.x - bounds.x, y: pos.y - bounds.y });
        } else {
          setIsCursorOnThisDisplay(true);
          setCursorPos(pos);
        }
      }),
      window.flicky.onElementDetected((el: DetectedElement | null) => {
        if (el) {
          if (returnAnimRef.current) {
            cancelAnimationFrame(returnAnimRef.current);
            returnAnimRef.current = null;
          }
          if (holdTimerRef.current) {
            clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }

          setTargetLabel(el.label);

          const bounds = displayRef.current?.bounds;
          const localTarget = {
            x: el.x - (bounds?.x ?? 0),
            y: el.y - (bounds?.y ?? 0),
          };
          setCompanionPosSync(localTarget);
          setCursorModeSync('navigating');

          setTimeout(() => setCursorModeSync('holding'), 650);
        } else {
          // No target for this step (or the tutorial ended) — drift back
          // to the user's cursor instead of parking on a stale spot.
          setTargetLabel('');
          holdTimerRef.current = setTimeout(() => {
            holdTimerRef.current = null;
            startReturnAnimation();
          }, 1000);
        }
      }),
    ];

    return () => {
      unsubDisplayInfo();
      unsubs.forEach((u) => u());
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      if (returnAnimRef.current) cancelAnimationFrame(returnAnimRef.current);
    };
  }, [setCursorModeSync, setCompanionPosSync, startReturnAnimation]);

  const isNavigating = cursorMode === 'navigating';
  const isHolding = cursorMode === 'holding';
  const showOnThisDisplay = isCursorOnThisDisplay || isNavigating || isHolding;

  const cursorTransition = isNavigating
    ? 'left 0.6s cubic-bezier(0.34, 1.56, 0.64, 1), top 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)'
    : cursorMode === 'following'
      ? 'left 0.05s linear, top 0.05s linear'
      : 'none';

  return (
    <div className="overlay-container">
      {showOnThisDisplay && (
        <>
          <div
            className={`cursor-triangle ${isNavigating || isHolding ? 'navigating' : ''}`}
            style={{
              left: companionPos.x,
              top: companionPos.y,
              transition: cursorTransition,
            }}
          >
            <svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="fl-front" x1="10%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#e0f2fe" />
                  <stop offset="50%" stopColor="#7dd3fc" />
                  <stop offset="100%" stopColor="#2563eb" />
                </linearGradient>
              </defs>

              {/* Single glossy triangle — tip at upper-left, body trails down-right */}
              <polygon
                points="4,4 34,14 14,32"
                fill="url(#fl-front)"
                stroke="url(#fl-front)"
                strokeWidth="3"
                strokeLinejoin="round"
              />

              {/* Upper edge gloss highlight */}
              <polyline
                points="4,4 34,14"
                fill="none"
                stroke="rgba(255,255,255,0.65)"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              <polyline
                points="4,4 14,32"
                fill="none"
                stroke="rgba(255,255,255,0.4)"
                strokeWidth="1"
                strokeLinecap="round"
              />
            </svg>
          </div>

          {assistantState === 'processing' && (
            <div
              className="processing-spinner"
              style={{ left: companionPos.x + 44, top: companionPos.y + 6 }}
            />
          )}

          {(isNavigating || isHolding) && targetLabel && (
            <div
              className="pointing-bubble"
              style={{
                left: companionPos.x + 44,
                top: companionPos.y - 8,
              }}
            >
              {targetLabel}
            </div>
          )}
        </>
      )}
    </div>
  );
}
