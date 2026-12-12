import { expect, it, vi } from 'vitest';
import type { NimiLocalAppIntegrationClient } from '@nimiplatform/sdk/app';
import { ArchiveSharing } from '../../src-electron/archive-provider.js';

it('reserves sharing while the archive opens and a stop prevents late registration', async () => {
  const sharing = new ArchiveSharing();
  let open!: (archive: { url: string }) => void;
  const archive = new Promise<{ url: string }>((resolve) => {
    open = resolve;
  });
  const client = { registerProvider: vi.fn() };
  const start = () =>
    sharing.start(client as unknown as NimiLocalAppIntegrationClient, archive, 'fixture', new AbortController().signal);
  const opening = start();
  await expect(start()).rejects.toThrow('already active');
  const ending = sharing.stop();
  open({ url: 'http://localhost' });
  await expect(opening).rejects.toThrow();
  await ending;
  expect(client.registerProvider).not.toHaveBeenCalled();
  await expect(
    sharing.start(
      client as unknown as NimiLocalAppIntegrationClient,
      Promise.reject(new Error('archive unavailable')),
      'fixture',
      new AbortController().signal,
    ),
  ).rejects.toThrow('archive unavailable');
});

it('runs only the operations advertised by the active personal archive', async () => {
  const replies = new Map<string, { resultJson: string; errorCode: string }>();
  let finish!: () => void;
  const completed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let stopPolling!: () => void;
  const listening = new Promise<void>((resolve) => {
    stopPolling = resolve;
  });
  const calls = [
    { callId: 'read', consumerRef: 'reader', targetRef: 'library', operation: 'archive.get_document' },
    { callId: 'write', consumerRef: 'reader', targetRef: 'library', operation: 'archive.delete_document' },
    { callId: 'stale', consumerRef: 'reader', targetRef: 'old-library', operation: 'archive.get_document' },
    { callId: 'anonymous', consumerRef: '', targetRef: 'library', operation: 'archive.get_document' },
  ].map((call) => ({ ...call, inputJson: '{"id":1}' }));
  const client = {
    registerProvider: async () => ({ targetRef: 'library' }),
    pollProvider: vi
      .fn()
      .mockResolvedValueOnce({ calls })
      .mockImplementation(async () => {
        await listening;
        return { calls: [] };
      }),
    completeProvider: async (reply: { callId: string; resultJson: string; errorCode: string }) => {
      replies.set(reply.callId, reply);
      if (replies.size === calls.length) finish();
    },
    unregisterProvider: vi.fn(async () => ({})),
  };
  const tools: string[] = [];
  const archive = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, options) => {
    const request = JSON.parse(String(options?.body));
    if (request.method === 'tools/list')
      return Response.json({
        result: { tools: [{ name: 'get_document', title: 'Read', description: 'Read one item', inputSchema: {} }] },
      });
    tools.push(request.params.name);
    return Response.json({ result: { structuredContent: { id: request.params.arguments.id } } });
  });

  const sharing = new ArchiveSharing();
  try {
    await sharing.start(
      client as unknown as NimiLocalAppIntegrationClient,
      Promise.resolve({ url: 'http://localhost' }),
      'fixture',
      new AbortController().signal,
    );
    await completed;
    expect(tools).toEqual(['get_document']);
    expect(replies.get('read')).toMatchObject({ errorCode: '', resultJson: '{"id":1}' });
    for (const id of ['write', 'stale', 'anonymous']) {
      expect(replies.get(id)).toMatchObject({ errorCode: 'ARCHIVE_OPERATION_FAILED', resultJson: '' });
    }
  } finally {
    const ending = sharing.stop();
    stopPolling();
    await ending;
    archive.mockRestore();
  }
});
