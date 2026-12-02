import { expect, it, vi } from 'vitest';
import type { NimiLocalAppIntegrationClient } from '@nimiplatform/sdk/app';
import { ArchiveSharing } from '../../src-electron/archive-provider.js';

it('reserves sharing while the archive opens and a stop prevents late registration', async () => {
  const sharing = new ArchiveSharing();
  let open!: (archive: { url: string }) => void;
  const archive = new Promise<{ url: string }>((resolve) => { open = resolve; });
  const client = { registerProvider: vi.fn() };
  const start = () => sharing.start(client as unknown as NimiLocalAppIntegrationClient, archive, 'fixture', new AbortController().signal);
  const opening = start();
  await expect(start()).rejects.toThrow('already active');
  const ending = sharing.stop();
  open({ url: 'http://localhost' });
  await expect(opening).rejects.toThrow();
  await ending;
  expect(client.registerProvider).not.toHaveBeenCalled();
  await expect(sharing.start(client as unknown as NimiLocalAppIntegrationClient, Promise.reject(new Error('archive unavailable')), 'fixture', new AbortController().signal))
    .rejects.toThrow('archive unavailable');
});
