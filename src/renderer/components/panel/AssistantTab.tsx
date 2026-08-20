import type { FlickySettings } from '../../../shared/types';
import { ProviderKey } from './ProviderKey';

interface AssistantTabProps {
  settings: FlickySettings;
}

export function AssistantTab({ settings }: AssistantTabProps) {
  return (
    <>
      <h1 className="main-h1">
        Assistant<em>.</em>
      </h1>
      <p className="main-lead">
        Flicky reads your screen through Claude. One key is all it needs.
      </p>

      <div className="section">
        <div className="section-title">Claude</div>
        <ProviderKey
          name="anthropic"
          providerLabel="Anthropic"
          providerLogo="A"
          isSet={settings.apiKeyStatus.anthropic}
          keyPlaceholder="sk-ant-..."
          hideProviderHeader
        />
        <p className="section-hint">
          Stored locally with platform encryption. It only ever leaves your machine in calls to
          Anthropic.
        </p>
      </div>
    </>
  );
}
