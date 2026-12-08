import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiAIConfigSnapshot, NimiAppAIConfigSelection } from '@nimiplatform/sdk/ai';
import { AiError } from './types.js';
import type { NimiLocalAppTextTurnSpecInput } from '@nimiplatform/sdk/app';
import type { ChatMessage, CompletionOptions, LlmClient, Usage, StreamChunk } from './types.js';

export interface ArchiveSession {
  services: NimiElectronAppBusinessServices;
  signal: AbortSignal;
}

function tokenUsage(usage?: Partial<Usage>): Usage {
  const promptTokens = usage?.promptTokens ?? 0;
  const completionTokens = usage?.completionTokens ?? 0;
  return { promptTokens, completionTokens, totalTokens: usage?.totalTokens ?? promptTokens + completionTokens };
}

export class NimiLlmClient implements LlmClient {
  readonly provider = 'nimi';
  readonly model: string;
  readonly contextWindow: number;
  private readonly selection;
  constructor(
    private readonly session: ArchiveSession,
    limit: number,
    private readonly timeoutMs: number,
    private readonly snapshot: NimiAIConfigSnapshot,
    private readonly slotId = 'main',
  ) {
    this.selection = snapshot.effectiveSelections.find((s) => s.capabilityContract === 'text.generate');
    const resource = this.selection?.resource;
    this.model =
      resource?.oneofKind === 'local'
        ? resource.local.label
        : resource?.oneofKind === 'cloud'
          ? resource.cloud.target.label
          : resource?.oneofKind === 'external'
            ? resource.external.target.displayName
            : '';
    this.contextWindow = Math.min(limit, this.selection?.capabilityProfile?.contextWindowTokens ?? limit);
  }

  private configSelection(): NimiAppAIConfigSelection {
    if (this.snapshot.record) {
      return {
        slotId: this.snapshot.record.slotId,
        expectedRevision: this.snapshot.record.revision,
        ...(this.selection?.resource?.oneofKind === 'local' && this.selection.localLoadoutRevision
          ? {
              expectedLocalLoadoutRef: this.selection.resource.local.loadoutRef,
              expectedLocalLoadoutRevision: this.selection.localLoadoutRevision,
            }
          : {}),
      };
    }
    return { slotId: this.slotId };
  }

  private turnSpec(messages: ChatMessage[], opts: CompletionOptions, streaming: boolean): NimiLocalAppTextTurnSpecInput {
    let responseFormat: NimiLocalAppTextTurnSpecInput['responseFormat'];
    if (opts.jsonSchema || opts.json) {
      const support =
        this.selection?.capabilityProfile?.detail?.oneofKind === 'text'
          ? this.selection.capabilityProfile.detail.text.structuredOutput
          : undefined;
      if (opts.jsonSchema && (streaming ? support?.strictJsonSchemaStream : support?.strictJsonSchemaSync)) {
        responseFormat = {
          type: 'json-schema',
          name: opts.jsonSchema.name,
          strict: true,
          schema: opts.jsonSchema.schema as NonNullable<NimiLocalAppTextTurnSpecInput['responseFormat']>['schema'],
        };
      } else if (streaming ? support?.jsonObjectStream : support?.jsonObjectSync) {
        responseFormat = { type: 'json-object' };
      }
      // Paperless' prompt specifies the JSON shape; its analyzer validates the returned object.
    }
    return {
      messages: messages.map(({ role, content }) => ({ role, text: content })),
      ...(opts.maxTokens === undefined ? {} : { maxTokens: opts.maxTokens }),
      ...(opts.temperature === undefined ? {} : { temperature: opts.temperature }),
      ...(responseFormat ? { responseFormat } : {}),
    };
  }

  private signal(opts: CompletionOptions) {
    return AbortSignal.any([
      this.session.signal,
      AbortSignal.timeout(opts.timeoutMs ?? this.timeoutMs),
      ...(opts.signal ? [opts.signal] : []),
    ]);
  }

  async complete(messages: ChatMessage[], opts: CompletionOptions = {}) {
    const signal = this.signal(opts);
    signal.throwIfAborted();
    const started = Date.now();
    const { output } = await this.session.services.ai.scenario
      .execute(
        { type: 'text-generate', ...this.turnSpec(messages, opts, false) },
        { signal, selection: this.configSelection() },
      )
      .catch((error: unknown) => {
        if (
          error &&
          typeof error === 'object' &&
          'reasonCode' in error &&
          ['ai-provider-rate-limited', 'rate-limited'].includes(String(error.reasonCode).toLowerCase().replaceAll('_', '-'))
        ) {
          throw new AiError('Nimi text generation is rate limited', true, { rateLimited: true });
        }
        throw error;
      });
    signal.throwIfAborted();
    if (output.type !== 'text-generate' || !['stop', 'length'].includes(output.finishReason))
      throw new Error('Archive analysis did not complete');
    return {
      text: output.items
        .filter((item) => item.type === 'text')
        .map((item) => item.text)
        .join(''),
      usage: tokenUsage(output.usage),
      model: this.model,
      truncated: output.finishReason === 'length',
      durationMs: Date.now() - started,
    };
  }

  async *stream(messages: ChatMessage[], opts: CompletionOptions = {}): AsyncGenerator<StreamChunk> {
    const signal = this.signal(opts);
    signal.throwIfAborted();
    const stream = await this.session.services.ai.text.streamTurn({
      ...this.turnSpec(messages, opts, true),
      selection: this.configSelection(),
    });
    const cancel = () => {
      void stream.cancel().catch(() => undefined);
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      signal.throwIfAborted();
      for await (const event of stream) {
        signal.throwIfAborted();
        if (event.type === 'delta') yield { type: 'delta', text: event.text };
        if (event.type === 'failed') throw new Error(event.reasonCode + ' · ' + event.actionHint);
        if (event.type === 'completed') {
          if (event.finishReason !== 'stop') throw new Error('Archive answer ended with ' + event.finishReason);
          yield { type: 'usage', usage: tokenUsage(event.usage) };
          return;
        }
      }
      throw new Error('Archive answer ended before completion');
    } finally {
      signal.removeEventListener('abort', cancel);
      await stream.cancel();
    }
  }

  async listModels(signal?: AbortSignal) {
    const snapshot = await this.session.services.aiConfig.get({ includeRecords: true });
    this.session.signal.throwIfAborted();
    signal?.throwIfAborted();
    return (snapshot.records ?? []).map((record) => record.slotId);
  }

  async ping(signal?: AbortSignal) {
    const snapshot = await this.session.services.aiConfig.get({ slotId: this.slotId });
    this.session.signal.throwIfAborted();
    signal?.throwIfAborted();
    if (!snapshot.effectiveSelections.some((s) => s.capabilityContract === 'text.generate' && s.state === 'ready'))
      throw new Error('Choose a text generation model in Nimi');
  }
}
