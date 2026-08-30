import { useState } from 'react';
import type { ApiKeyName } from '../../../shared/types';

interface ProviderKeyProps {
  name: ApiKeyName;
  isSet: boolean;
  keyPlaceholder: string;
}

/**
 * API key row. Renders inline inside a .section card; does not draw its
 * own background.
 */
export function ProviderKey({ name, isSet, keyPlaceholder }: ProviderKeyProps) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');

  const save = () => {
    const v = value.trim();
    if (!v) return;
    window.flicky.setApiKey(name, v);
    setValue('');
    setEditing(false);
  };
  const remove = () => window.flicky.deleteApiKey(name);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') save();
    else if (e.key === 'Escape') {
      setValue('');
      setEditing(false);
    }
  };

  return (
    <>
      <div className="label">API key</div>
      {isSet && !editing ? (
        <>
          <div className="mask">
            <span className="dots">••••••••••••••••</span>
          </div>
          <div className="actions">
            <button className="btn xs" onClick={() => setEditing(true)}>Replace</button>
            <button className="btn xs subtle" onClick={remove}>Remove</button>
            <span className="pill-saved" style={{ marginLeft: 'auto' }}>Connected</span>
          </div>
        </>
      ) : editing ? (
        <div className="key-input-row">
          <input
            type="password"
            autoFocus
            placeholder={keyPlaceholder}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button className="btn xs primary" onClick={save} disabled={!value.trim()}>Save</button>
          <button className="btn xs subtle" onClick={() => { setEditing(false); setValue(''); }}>Cancel</button>
        </div>
      ) : (
        <>
          <div className="mask empty">not configured</div>
          <div className="actions">
            <button className="btn xs add" onClick={() => setEditing(true)}>+ Add key</button>
            <span className="pill-needed" style={{ marginLeft: 'auto' }}>Needed</span>
          </div>
        </>
      )}
    </>
  );
}
