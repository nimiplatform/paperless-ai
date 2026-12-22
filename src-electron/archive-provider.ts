import { z } from 'zod';
import type { NimiLocalAppIntegrationClient } from '@nimiplatform/sdk/app';

export const archiveIntegration = 'io.github.nimiplatform.paperless-ai.archive.v1';
const allowed = new Map([
  ['search_documents', 'read'],
  ['get_document', 'read'],
  ['list_labels', 'read'],
  ['list_libraries', 'read'],
  ['ask_documents', 'read'],
  ['find_similar_passages', 'read'],
  ['update_document', 'write'],
  ['upload_document', 'write'],
  ['delete_document', 'write'],
]);

export class ArchiveSharing {
  private controller?: AbortController;
  private ended = Promise.resolve();

  async start(client: NimiLocalAppIntegrationClient, archive: Promise<{ url: string }>, key: string, lifetime: AbortSignal) {
    if (this.controller) throw new Error('Web access is already active');
    this.controller = new AbortController();
    const signal = AbortSignal.any([this.controller.signal, lifetime]);
    const started = archive.then(({ url }) => {
      signal.throwIfAborted();
      return offerArchive(client, url, key, signal);
    });
    this.ended = started
      .then((provider) => provider.ended)
      .catch(() => undefined)
      .finally(() => {
        this.controller = undefined;
      });
    await started;
    signal.throwIfAborted();
  }

  stop() {
    this.controller?.abort();
    return this.ended;
  }
}

async function offerArchive(client: NimiLocalAppIntegrationClient, url: string, archiveToken: string, lifetime: AbortSignal) {
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, lifetime]);
  async function request(method: string, params: object) {
    const response = await fetch(new URL('/mcp', url), {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: {
        Authorization: 'Bearer ' + archiveToken,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    if (!response.ok) throw new Error('Archive access was refused (' + response.status + ')');
    const envelope = z
      .object({
        error: z.unknown().optional(),
        result: z
          .object({
            isError: z.boolean().optional(),
            structuredContent: z.record(z.string(), z.unknown()).optional(),
            tools: z
              .array(
                z.object({
                  name: z.string(),
                  title: z.string(),
                  description: z.string(),
                  inputSchema: z.record(z.string(), z.unknown()),
                }),
              )
              .optional(),
          })
          .optional(),
      })
      .parse(await response.json());
    if (!envelope.result || envelope.error || envelope.result.isError)
      throw new Error('The archive rejected the requested operation');
    return envelope.result;
  }
  const catalog = await request('tools/list', {});
  if (!catalog.tools) throw new Error('Paperless did not return its tool catalog');
  const operations = catalog.tools
    .filter((tool: { name: string }) => allowed.has(tool.name))
    .map((tool: { name: string; title: string; description: string; inputSchema: object }) => ({
      name: 'archive.' + tool.name,
      displayName: tool.title,
      description: tool.description,
      inputSchemaJson: JSON.stringify(tool.inputSchema),
      outputSchemaJson: '{"type":"object"}',
      effect: allowed.get(tool.name)!,
      supportsCancel: false as const,
      retryPolicy: 'none' as const,
    }));
  if (!operations.length) throw new Error('This personal Paperless key has no archive operations');
  signal.throwIfAborted();
  const target = await client.registerProvider({
    integrationId: archiveIntegration,
    displayName: 'Paperless-AI archive',
    operations,
    skill: 'Search and work with the personal archive on this PC using the permissions of its selected Paperless key.',
  });
  const pending = new Set<Promise<void>>();
  async function serve() {
    try {
      while (!signal.aborted) {
        const batch = await client.pollProvider({ waitMs: 25000 });
        for (const call of batch.calls) {
          signal.throwIfAborted();
          const work = (async () => {
            let resultJson = '',
              errorCode = '';
            try {
              if (
                call.targetRef !== target.targetRef ||
                !call.consumerRef ||
                !operations.some((op) => op.name === call.operation)
              ) {
                throw new Error('Archive operation unavailable');
              }
              const name = call.operation.slice('archive.'.length);
              const result = await request('tools/call', { name, arguments: JSON.parse(call.inputJson) });
              if (!result.structuredContent) throw new Error('Archive result missing');
              resultJson = JSON.stringify(result.structuredContent);
            } catch {
              errorCode = 'ARCHIVE_OPERATION_FAILED';
            }
            if (!signal.aborted) await client.completeProvider({ callId: call.callId, resultJson, errorCode });
          })();
          pending.add(work);
          void work.finally(() => pending.delete(work)).catch(() => undefined);
        }
      }
    } finally {
      controller.abort();
      await Promise.allSettled(pending);
      await client.unregisterProvider({ targetRef: target.targetRef });
    }
  }
  const ended = serve();
  return { stop: () => controller.abort(), ended };
}
