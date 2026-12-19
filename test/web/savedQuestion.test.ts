import { afterEach, expect, it, vi } from 'vitest';
import { reconcileArchiveReadingState, restoreQuestion } from '../../src/web/shell/archive-pages.js';

afterEach(() => { vi.useRealTimers(); });

it('discards saved archive facts without sources the current key can verify', async () => {
  const read = vi.fn();
  await expect(restoreQuestion({
    answer: 'Three documents',
    targetRef: 'archive',
    sources: [],
    expiresAt: Date.now() + 60_000,
  }, read)).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it('withholds a saved answer if the last source check reaches its deadline', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const expiresAt = Date.now() + 1;
  const record = {
    answer: 'Example',
    targetRef: 'archive',
    sources: [{ id: 1, title: 'First' }, { id: 2, title: 'Second' }],
    expiresAt,
  };
  const read = vi.fn(async (_id: number) => ({}));

  const pending = restoreQuestion(record, read);
  vi.setSystemTime(expiresAt);
  await expect(pending).resolves.toBeNull();
  expect(read.mock.calls).toEqual([[1], [2]]);
  read.mockClear();
  await expect(restoreQuestion(record, read)).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it('restores only after all sources remain readable within the deadline', async () => {
  const record = {
    answer: 'Example',
    targetRef: 'archive',
    sources: [{ id: 1, title: 'Example' }],
    expiresAt: Date.now() + 60_000,
  };
  await expect(restoreQuestion(record, async () => { throw new Error('access revoked'); }))
    .rejects.toThrow('access revoked');
  await expect(restoreQuestion(record, async () => ({}))).resolves.toEqual(record);
});

it('preserves reading state across reconnect when the same archive keeps its permissions', () => {
  const current = {
    selected: 'archive-1',
    hits: { query: 'tax', documents: [{ id: 1, title: 'Tax 2026' }], next_cursor: null },
    reply: { answer: 'Due in April.', sources: [{ id: 1, title: 'Tax 2026' }], retained: false },
    document: { id: 1, title: 'Tax 2026', text: 'Full tax document text.' },
  };
  const next = reconcileArchiveReadingState(current, [
    {
      targetRef: 'archive-1',
      permittedOperations: ['archive.search_documents', 'archive.ask_documents', 'archive.get_document'],
    },
  ]);
  expect(next).toEqual(current);
});

it('clears only unpermitted results on reconnect and clears all results if the archive disappears', () => {
  const current = {
    selected: 'archive-1',
    hits: { query: 'tax', documents: [{ id: 1, title: 'Tax 2026' }], next_cursor: null },
    reply: { answer: 'Due in April.', sources: [{ id: 1, title: 'Tax 2026' }], retained: false },
    document: { id: 1, title: 'Tax 2026', text: 'Full tax document text.' },
  };
  const narrowed = reconcileArchiveReadingState(current, [
    {
      targetRef: 'archive-1',
      permittedOperations: ['archive.search_documents', 'archive.get_document'],
    },
  ]);
  expect(narrowed.selected).toBe('archive-1');
  expect(narrowed.reply).toBeNull();
  expect(narrowed.hits).toEqual(current.hits);
  expect(narrowed.document).toEqual(current.document);

  const switched = reconcileArchiveReadingState(current, [
    {
      targetRef: 'archive-2',
      permittedOperations: ['archive.search_documents', 'archive.ask_documents', 'archive.get_document'],
    },
  ]);
  expect(switched).toEqual({ selected: 'archive-2', hits: null, reply: null, document: null });
});
