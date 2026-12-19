import { z } from 'zod';

export const resultDocument = z.object({ id: z.number(), title: z.string() });
export const questionResult = z.object({ answer: z.string(), sources: z.array(resultDocument) });
export const savedQuestion = questionResult.extend({ targetRef: z.string(), expiresAt: z.number() });
const searchPage = z.object({ documents: z.array(resultDocument), next_cursor: z.string().nullish() });
const textPage = resultDocument.extend({ text: z.string(), next_text_offset: z.number().int().positive().optional() });

export type SearchResults = z.infer<typeof searchPage> & { query: string };
export type DocumentText = z.infer<typeof textPage>;

export async function restoreQuestion(record: z.infer<typeof savedQuestion>, readSource: (id: number) => Promise<unknown>) {
  if (!record.sources.length || record.expiresAt <= Date.now()) return null;
  // The current key and grant must still permit reading every cited item.
  await Promise.all(record.sources.map(item => readSource(item.id)));
  return record.expiresAt <= Date.now() ? null : record;
}

export function readSearchResults(query: string, payload: unknown, previous?: SearchResults): SearchResults {
  const page = searchPage.parse(payload);
  return {
    query,
    documents: [...(previous?.documents ?? []), ...page.documents],
    next_cursor: page.next_cursor,
  };
}

export function readDocumentText(id: number, payload: unknown, previous?: DocumentText): DocumentText {
  const page = textPage.parse(payload);
  if (page.id !== id || (previous && previous.id !== id)) throw new Error('The archive returned a different document.');
  return { ...page, text: (previous?.text ?? '') + page.text };
}

export interface ArchiveTargetPermissions {
  readonly targetRef: string;
  readonly permittedOperations: readonly string[];
}

export interface ArchiveReadingState<TReply = unknown> {
  readonly selected: string;
  readonly hits: SearchResults | null;
  readonly reply: TReply | null;
  readonly document: DocumentText | null;
}

export function reconcileArchiveReadingState<TReply>(
  current: ArchiveReadingState<TReply>,
  rows: readonly ArchiveTargetPermissions[],
): ArchiveReadingState<TReply> {
  const sameTarget = current.selected
    ? rows.find(row => row.targetRef === current.selected)
    : undefined;
  if (!sameTarget) {
    const nextSelected = rows.length === 1 ? rows[0].targetRef : '';
    return { selected: nextSelected, hits: null, reply: null, document: null };
  }
  const ops = sameTarget.permittedOperations;
  return {
    selected: sameTarget.targetRef,
    hits: ops.includes('archive.search_documents') ? current.hits : null,
    reply: ops.includes('archive.ask_documents') ? current.reply : null,
    document: ops.includes('archive.get_document') ? current.document : null,
  };
}
