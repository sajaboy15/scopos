import type { FlickySettings, AssistantState, MemoryStats } from '../../../shared/types';
import { Tour } from './Tour';

interface HomeTabProps {
  assistantState: AssistantState;
  settings: FlickySettings;
  memory: MemoryStats | null;
  onNavigate: (tab: 'chats' | 'assistant' | 'general') => void;
}

function formatTokens(n: number): string {
  if (n < 1000) return `${n}`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

export function HomeTab({ assistantState, settings, memory, onNavigate }: HomeTabProps) {
  const ready = settings.apiKeyStatus.anthropic;
  const pct = memory ? Math.round((memory.tokens / memory.tokenBudget) * 100) : 0;
  const shortcutKeys = settings.askShortcut.split('+').filter(Boolean);

  return (
    <>
      <h1 className="main-h1">
        Welcome back<em>.</em>
      </h1>
      <p className="main-lead">
        {ready
          ? 'Ask what to do next in any work system and Flicky walks you through it, one step at a time.'
          : 'Add your Claude API key to get started.'}
      </p>

      <div className="home-hero">
        <div className="home-wave-wrap">
          {ready ? (
            <div className="home-ptt">
              press{' '}
              {shortcutKeys.map((k, i) => (
                <kbd key={`${k}-${i}`}>{k}</kbd>
              ))}{' '}
              to open Flicky, then type your question
            </div>
          ) : (
            <div className="home-ptt blocked">add the Claude API key to start asking</div>
          )}
          {ready && (
            <button className="btn xs primary" onClick={() => onNavigate('chats')}>
              Ask a question →
            </button>
          )}
        </div>
        <div className="home-status">
          <div className="status-chip">
            <div className={`dot ${assistantState === 'processing' ? 'active' : ready ? '' : 'warn'}`} />
            <div style={{ flex: 1 }}>
              <div className="t">
                {assistantState === 'processing' ? 'Thinking' : ready ? 'Ready' : 'Setup needed'}
              </div>
              <div className="s">{ready ? 'Claude connected' : 'no API key yet'}</div>
            </div>
          </div>
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">Memory</div>
          <div className="stat-value">{formatTokens(memory?.tokens ?? 0)}</div>
          <div className="stat-sub">of {formatTokens(memory?.tokenBudget ?? 250_000)} tokens ({pct}%)</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Messages</div>
          <div className="stat-value">{memory?.messageCount ?? 0}</div>
          <div className="stat-sub">
            {memory?.summarizedCount ? `${memory.summarizedCount} summarized` : 'in this session'}
          </div>
        </div>
      </div>

      <div className="provider-summary">
        <h3>Connected</h3>
        <div className="provider-row">
          <div className="provider-logo">A</div>
          <div className="nm">
            Anthropic <span className="purpose" style={{ marginLeft: 6 }}>· reads your screen, writes the steps</span>
          </div>
          {ready ? (
            <span className="pill-saved">Connected</span>
          ) : (
            <button className="goto" onClick={() => onNavigate('assistant')}>Add key →</button>
          )}
        </div>
      </div>

      <Tour shortcut={settings.askShortcut} onNavigate={onNavigate} />
    </>
  );
}
