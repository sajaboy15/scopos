import { useEffect, useRef, useState } from 'react';
import type { AssistantState, ChatEntry, TutorialState } from '../../../shared/types';

interface ChatsTabProps {
  assistantState: AssistantState;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today · ${time}`;

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();
  if (isYesterday) return `Yesterday · ${time}`;

  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ` · ${time}`;
}

export function ChatsTab({ assistantState }: ChatsTabProps) {
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [tutorial, setTutorial] = useState<TutorialState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    window.flicky
      .getChatHistory()
      .then(setEntries)
      .catch((err) => console.error('[Flicky] load chat history failed:', err));
    window.flicky.getTutorialState().then(setTutorial).catch(() => { /* non-fatal */ });

    const unsubs = [
      window.flicky.onChatEntryAdded((entry) => {
        setEntries((prev) => [...prev, entry]);
        setPending(null);
      }),
      window.flicky.onTutorialState(setTutorial),
      window.flicky.onAssistantError((message) => {
        setError(message);
        setPending(null);
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  // auto-scroll to bottom on new content
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [entries, pending, tutorial]);

  // The global shortcut opens this window to ask something — put the
  // caret where the user is about to type.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const send = () => {
    const text = draft.trim();
    if (!text || assistantState === 'processing') return;
    setError(null);
    setPending(text);
    setDraft('');
    window.flicky.sendMessage(text);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const clearAll = () => {
    if (!confirm('Clear all history? This cannot be undone.')) return;
    window.flicky.clearChatHistory();
    setEntries([]);
  };

  const hasAny = entries.length > 0 || pending;

  return (
    <>
      <div className="chats-head">
        <div>
          <h1 className="main-h1">
            Ask<em>.</em>
          </h1>
          <p className="main-lead" style={{ marginBottom: 0 }}>
            Ask what to do next. Everything is stored locally on your machine.
          </p>
        </div>
        <button className="btn xs" onClick={clearAll} disabled={!entries.length}>
          Clear history
        </button>
      </div>

      <div className="chat-log" ref={scrollRef}>
        {!hasAny && (
          <div className="chat-empty">
            <div className="chat-empty-icon">F</div>
            <div className="chat-empty-t">Nothing asked yet</div>
            <div className="chat-empty-s">
              Open the system you&apos;re learning, then ask what to do — Scopos reads the screen and
              walks you through it.
            </div>
          </div>
        )}

        {entries.map((e) => (
          <ChatPair key={e.id} user={e.userText} assistant={e.assistantText} ts={e.timestamp} />
        ))}

        {pending && (
          <ChatPair user={pending} assistant="" ts={Date.now()} live />
        )}
      </div>

      {tutorial && (
        <div className="composer-note">
          Walkthrough running — step {tutorial.index + 1} of {tutorial.steps.length} is on screen.
          Asking again starts over.
        </div>
      )}
      {error && <div className="composer-error">{error}</div>}

      <div className="composer">
        <textarea
          ref={inputRef}
          rows={2}
          placeholder="What do you need to do? (Enter to send, Shift+Enter for a new line)"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          className="btn primary"
          onClick={send}
          disabled={!draft.trim() || assistantState === 'processing'}
        >
          {assistantState === 'processing' ? 'Thinking…' : 'Ask'}
        </button>
      </div>
    </>
  );
}

function ChatPair({
  user,
  assistant,
  ts,
  live,
}: {
  user: string;
  assistant: string;
  ts: number;
  live?: boolean;
}) {
  return (
    <div className={`chat-pair ${live ? 'live' : ''}`}>
      <div className="chat-time">{formatTime(ts)}{live ? ' · asking' : ''}</div>
      {user && (
        <div className="chat-turn user">
          <div className="chat-avatar user">You</div>
          <div className="chat-text">{user}</div>
        </div>
      )}
      {assistant && (
        <div className="chat-turn assistant">
          <div className="chat-avatar assistant">F</div>
          <div className="chat-text">{assistant}</div>
        </div>
      )}
      {live && (
        <div className="chat-turn assistant">
          <div className="chat-avatar assistant">F</div>
          <div className="chat-text"><span className="caret" /></div>
        </div>
      )}
    </div>
  );
}
