import { MockLlm, mockEmbedding, type ChatRequestInfo } from './mockLlm.js';
import { AiError } from '../../src/server/ai/types.js';
import type { ArchiveSession } from '../../src/server/ai/nimi.js';
import type { NimiAppAIConfigSelection } from '@nimiplatform/sdk/ai';
import type { NimiLocalAppScenarioExecuteOptions, NimiLocalAppTextTurnInput, NimiLocalAppTextTurnSpecInput } from '@nimiplatform/sdk/app';

// Drive archive business tests at the same session boundary as the desktop Host.
export function testArchiveSession(llm: MockLlm): ArchiveSession {
  async function answer(input: NimiLocalAppTextTurnSpecInput, selection: NimiAppAIConfigSelection | undefined, stream: boolean) {
    if (selection?.slotId !== 'main') throw new Error('Archive text was submitted outside main');
    const messages = input.messages.map((m) => ({ role: m.role, content: m.text }));
    const body = {
      messages,
      inputMessages: input.messages,
      stream,
      max_tokens: input.maxTokens,
      temperature: input.temperature,
      model: 'Fixture text',
      responseFormat: input.responseFormat,
    };
    const info: ChatRequestInfo = {
      api: 'openai',
      body,
      stream,
      messages,
      system: messages.find((m) => m.role === 'system')?.content ?? '',
      user: messages.filter((m) => m.role === 'user').at(-1)?.content ?? '',
    };
    llm.requests.push({ method: 'POST', path: 'nimi/text.generate', url: 'nimi/text.generate', headers: {}, body });
    const reply = await llm.handler(info);
    const r = typeof reply === 'string' ? { content: reply } : reply;
    if (r.status && r.status >= 400)
      throw new AiError(
        String((r.error as { error?: { message?: string } })?.error?.message || 'Model request failed: ' + r.status),
        r.status >= 500 || r.status === 429,
        { status: r.status, rateLimited: r.status === 429, retryAfterMs: r.headers?.['Retry-After'] === '0' ? 0 : undefined },
      );
    return r;
  }
  const usage = (r: { usage?: { prompt_tokens: number; completion_tokens: number } }) => {
    const promptTokens = r.usage?.prompt_tokens ?? 100,
      completionTokens = r.usage?.completion_tokens ?? 20;
    return { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens };
  };
  const services = {
    aiConfig: {
      get: async (query?: { slotId?: string }) => {
        if (query?.slotId !== 'main') throw new Error('Archive text must read the main configuration');
        return {
          record: { slotId: 'main', revision: '1' },
          revision: '1',
          effectiveSelections: [
            {
              capabilityContract: 'text.generate',
              state: 'ready',
              resource: {
                oneofKind: 'local',
                local: {
                  label: 'Fixture text',
                  loadoutRef: 'fixture-text',
                },
              },
              capabilityProfile: {
                wireDialect: 'openai',
                inputRoles: [],
                silentIgnoreFields: [],
                detail: {
                  oneofKind: 'text',
                  text: {
                    supportsStreaming: true,
                    acceptedAttachmentMimes: ['image/png'],
                    structuredOutput: {
                      strictJsonSchemaSync: !llm.opts.rejectJsonSchema,
                      strictJsonSchemaStream: false,
                      jsonObjectSync: true,
                      jsonObjectStream: true,
                    },
                  },
                },
              },
            },
          ],
        };
      },
    },
    ai: {
      artifacts: {
        uploadStream: async ({ body }: { body: Uint8Array }) => {
          if (!body.length) throw new Error('Empty fixture');
          return { artifactId: 'test-page-image' };
        },
      },
      scenario: {
        execute: async (
          input: NimiLocalAppTextTurnSpecInput & { type: string; inputs: string[] },
          options?: NimiLocalAppScenarioExecuteOptions,
        ) => {
          if (input.type === 'text-embed') {
            if (llm.opts.embeddingErrorStatus) throw new Error('Embedding model not available');
            llm.requests.push({
              method: 'POST',
              path: 'nimi/text.embed',
              url: 'nimi/text.embed',
              headers: {},
              body: { input: input.inputs, purpose: (input as { purpose?: string }).purpose },
            });
            return {
              output: {
                type: 'text-embed',
                spaceId: llm.spaceId,
                vectors: input.inputs.map((t) => mockEmbedding(t, llm.opts.synonyms)),
              },
            };
          }
          const r = await answer(input, options?.selection, false);
          return {
            output: {
              type: 'text-generate',
              items: Array.isArray(r.rawContent) ? r.rawContent : [{ type: 'text', text: r.content ?? '' }],
              finishReason: r.finishReason ?? 'stop',
              usage: usage(r),
            },
          };
        },
      },
      text: {
        streamTurn: async (input: NimiLocalAppTextTurnInput) => {
          const r = await answer(input, input.selection, true);
          return {
            cancel: async () => {},
            async *[Symbol.asyncIterator]() {
              for (const text of r.chunks ?? [r.content ?? '']) yield { type: 'delta', text };
              yield { type: 'completed', finishReason: r.finishReason ?? 'stop', usage: usage(r) };
            },
          };
        },
      },
    },
  };
  return { signal: new AbortController().signal, services: services as unknown as ArchiveSession['services'] };
}
