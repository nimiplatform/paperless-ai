import { describe, expect, it, vi } from 'vitest';
import type { NimiAIConfigSnapshot } from '@nimiplatform/sdk/ai';
import { NimiLlmClient, type ArchiveSession } from '../../src/server/ai/nimi.js';
import { MockLlm } from '../helpers/mockLlm.js';
import { testArchiveSession } from '../helpers/nimiSession.js';

describe('archive text generation', () => {
  it('keeps the selected record, revision and reported model together', async () => {
    const session = testArchiveSession(new MockLlm());
    const execute = vi.spyOn(session.services.ai.scenario, 'execute');
    const snapshot = await session.services.aiConfig.get({ configRef: 'main' });
    const client = new NimiLlmClient(session, 8192, 10000, snapshot, 'main');
    const result = await client.complete([{ role: 'user', content: 'Give the document a title' }]);
    expect(result.model).toBe(
      snapshot.effectiveSelections[0].resource?.oneofKind === 'local'
        ? snapshot.effectiveSelections[0].resource.local.label
        : undefined,
    );
    expect(execute.mock.calls[0][0]).toMatchObject({ configuration: { configRef: 'main', expectedRevision: '1' } });
  });

  it('discards a completion delivered after its archive session was invalidated', async () => {
    const controller = new AbortController();
    const mock = new MockLlm();
    const session: ArchiveSession = { ...testArchiveSession(mock), signal: controller.signal };
    const snapshot: NimiAIConfigSnapshot = await session.services.aiConfig.get();
    const client = new NimiLlmClient(session, 4096, 10000, snapshot);
    mock.reply(() => {
      controller.abort(new Error('Archive session ended'));
      return 'late document title';
    });
    await expect(client.complete([{ role: 'user', content: 'Title?' }])).rejects.toThrow('Archive session ended');
  });
});
