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
