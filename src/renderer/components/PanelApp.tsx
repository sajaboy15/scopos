import { useState, useEffect } from 'react';
import type { AssistantState, FlickySettings, MemoryStats } from '../../shared/types';
import { HomeTab } from './panel/HomeTab';
import { ChatsTab } from './panel/ChatsTab';
import { AssistantTab } from './panel/AssistantTab';
import { GeneralTab } from './panel/GeneralTab';
import { PermissionsBanner } from './panel/PermissionsBanner';
import { CursorIcon } from './CursorIcon';

type Tab = 'home' | 'chats' | 'assistant' | 'general';

export function PanelApp() {
  const [assistantState, setAssistantState] = useState<AssistantState>('idle');
  const [settings, setSettings] = useState<FlickySettings | null>(null);
  const [memory, setMemory] = useState<MemoryStats | null>(null);
  const [tab, setTab] = useState<Tab>('home');

  useEffect(() => {
    window.flicky.getSettings().then(setSettings);
    window.flicky.getMemoryStats().then(setMemory);

    const unsubs = [
      window.flicky.onAssistantStateChanged(setAssistantState),
      window.flicky.onSettingsChanged(setSettings),
      window.flicky.onMemoryStats(setMemory),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  if (!settings) return null;

  const { apiKeyStatus } = settings;

  const navItem = (
    id: Tab,
    label: string,
    opts: { needs?: boolean } = {},
  ) => (
    <button
      className={`nav-item ${tab === id ? 'on' : ''}`}
      onClick={() => setTab(id)}
    >
      <span className={`dot ${opts.needs ? 'warn' : ''}`} />
      <span className="label">{label}</span>
    </button>
  );

  return (
    <div className="panel-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="sidebar-logo">
            <CursorIcon size={34} />
          </div>
          <div className="sidebar-title">Scopos</div>
        </div>

        <nav className="nav">
          {navItem('home', 'Home')}
          {navItem('chats', 'Ask')}

          <div className="nav-label">Setup</div>
          {navItem('assistant', 'Assistant', { needs: !apiKeyStatus.anthropic })}

          <div className="nav-label">System</div>
          {navItem('general', 'General')}
        </nav>

        <div className="sidebar-foot">
          <button className="nav-item quit" onClick={() => window.flicky.quit()}>
            <span className="label">Quit</span>
          </button>
          <div className="sidebar-version">v{settings.appVersion}</div>
        </div>
      </aside>

      <main className="main">
        <PermissionsBanner />
        {!settings.encryptionAvailable && (
          <div className="perm-banner">
            <div className="perm-banner-head">
              <span className="perm-banner-title">API key is not encrypted</span>
              <span className="perm-banner-sub">
                OS secure storage is unavailable on this system. The key is not encrypted and is
                readable by anything that can read the file.
              </span>
            </div>
          </div>
        )}
        {tab === 'home' && (
          <HomeTab
            assistantState={assistantState}
            settings={settings}
            memory={memory}
            onNavigate={(t) => setTab(t)}
          />
        )}
        {tab === 'chats' && <ChatsTab assistantState={assistantState} />}
        {tab === 'assistant' && <AssistantTab settings={settings} />}
        {tab === 'general' && <GeneralTab settings={settings} memory={memory} />}
      </main>
    </div>
  );
}
