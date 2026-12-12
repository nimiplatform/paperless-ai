import { z } from 'zod';

export const resultDocument = z.object({ id: z.number(), title: z.string() });
const searchPage = z.object({ documents: z.array(resultDocument), next_cursor: z.string().nullish() });
const textPage = resultDocument.extend({ text: z.string(), next_text_offset: z.number().int().positive().optional() });

export type SearchResults = z.infer<typeof searchPage> & { query: string };
export type DocumentText = z.infer<typeof textPage>;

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
