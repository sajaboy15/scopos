import type { ConversationTurn, ScreenCapture, TutorialStep } from '../../shared/types';
import { getApiKey } from './key-store';
import { SYSTEM_PROMPT } from './prompts';

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';

/**
 * Fixed model. Anthropic's current recommendation for agentic + vision
 * work; there is deliberately no picker in the UI.
 */
export const CLAUDE_MODEL = 'claude-opus-5';

/**
 * Thinking depth. Opus 5 thinks by default and is unusually strong at
 * the lower effort levels, so `medium` keeps the assistant responsive
 * without a meaningful quality loss on "what do I click next" questions.
 */
const EFFORT = 'medium';

/**
 * Ceiling on thinking + response tokens combined. Generous because
 * thinking counts against it — too tight and answers truncate mid-step.
 */
const MAX_TOKENS = 16000;

/**
 * Schema the reply is constrained to. Every object needs
 * `additionalProperties: false` and a complete `required` list, so an
 * absent target_hint is expressed as an explicit null rather than a
 * missing key.
 */
const STEPS_SCHEMA = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      description: 'The actions to perform, in order.',
      items: {
        type: 'object',
        properties: {
          step: { type: 'integer', description: '1-based position in the sequence.' },
          instruction: { type: 'string', description: 'One short action, in the user\'s language.' },
          target_hint: {
            description: 'Where the element is on screen, or null if it is not visible yet.',
            anyOf: [
              { type: 'null' },
              {
                type: 'object',
                properties: {
                  x: { type: 'integer' },
                  y: { type: 'integer' },
                  screen_index: { type: 'integer' },
                  label: { type: 'string' },
                },
                required: ['x', 'y', 'screen_index', 'label'],
                additionalProperties: false,
              },
            ],
          },
        },
        required: ['step', 'instruction', 'target_hint'],
        additionalProperties: false,
      },
    },
  },
  required: ['steps'],
  additionalProperties: false,
} as const;

export interface StepsResult {
  steps: TutorialStep[];
  usage?: { inputTokens: number; outputTokens: number };
}

export class ClaudeAPI {
  /**
   * Ask Claude for the steps that answer `prompt` given what's on screen.
   * Returns null when the turn was aborted by a newer one.
   */
  async getSteps(
    prompt: string,
    screenshots: ScreenCapture[],
    history: ConversationTurn[],
    signal?: AbortSignal,
  ): Promise<StepsResult | null> {
    const apiKey = getApiKey('anthropic');
    if (!apiKey) {
      throw new Error('Claude API key not configured. Add it in the panel under Assistant.');
    }

    const mediaContent: Array<Record<string, unknown>> = [];
    for (let i = 0; i < screenshots.length; i++) {
      const sc = screenshots[i];
      mediaContent.push({
        type: 'text',
        text: `[screen${i}] image is ${sc.imageWidth}x${sc.imageHeight} pixels. top-left is (0,0), bottom-right is (${sc.imageWidth},${sc.imageHeight}). use these pixel coordinates for target_hint.${sc.isCursorScreen ? ' (this is the active screen — user cursor is here)' : ''}`,
      });
      mediaContent.push({
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data: sc.dataBase64 },
      });
    }

    const messages: Array<{ role: string; content: unknown }> = [];
    for (const turn of history) {
      messages.push({ role: turn.role, content: turn.content });
    }
    messages.push({
      role: 'user',
      content: [...mediaContent, { type: 'text', text: prompt }],
    });

    try {
      const response = await fetch(ANTHROPIC_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
        },
        body: JSON.stringify({
          model: CLAUDE_MODEL,
          max_tokens: MAX_TOKENS,
          system: SYSTEM_PROMPT,
          messages,
          thinking: { type: 'adaptive' },
          output_config: {
            effort: EFFORT,
            format: { type: 'json_schema', schema: STEPS_SCHEMA },
          },
        }),
        signal,
      });

      if (!response.ok) {
        throw new Error(`Anthropic API error ${response.status}: ${await response.text()}`);
      }

      const data = await response.json();

      if (data.stop_reason === 'refusal') {
        throw new Error('Claude declined to answer this request.');
      }
      if (data.stop_reason === 'max_tokens') {
        throw new Error('The answer was too long to finish. Try asking about one thing at a time.');
      }

      const steps = parseSteps(data);
      if (!steps.length) throw new Error('Claude returned no steps.');

      return {
        steps,
        usage: {
          inputTokens: data.usage?.input_tokens ?? 0,
          outputTokens: data.usage?.output_tokens ?? 0,
        },
      };
    } catch (err) {
      // Aborts are expected when the user starts a new turn — treat them
      // as a graceful "no result", not as an error.
      if (err instanceof Error && (err.name === 'AbortError' || signal?.aborted)) {
        return null;
      }
      throw err;
    }
  }
}

/**
 * Pull the steps out of the response. The schema guarantees the shape,
 * but the text still arrives as a JSON string inside a text block.
 */
function parseSteps(data: unknown): TutorialStep[] {
  const content = (data as { content?: Array<{ type: string; text?: string }> }).content ?? [];
  const text = content.find((b) => b.type === 'text')?.text;
  if (!text) return [];

  const parsed = JSON.parse(text) as { steps?: TutorialStep[] };
  return (parsed.steps ?? []).map((s, i) => ({
    step: s.step ?? i + 1,
    instruction: s.instruction,
    target_hint: s.target_hint ?? null,
  }));
}
