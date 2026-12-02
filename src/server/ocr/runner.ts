import type { RenderOptions } from './render.js';
import type { PageLayout } from './textLayer.js';

export interface OcrPageSummary {
  text: string;
  lines: number;
  /** Where the lines are on the page (for the text layer of a searchable PDF). */
  layout: PageLayout;
  meanScore: number;
  rotation: number;
  width: number;
  height: number;
  ms: number;
}

export interface OcrResult {
  text: string;
  pages: OcrPageSummary[];
  /** Pages of the document (may be more than were read, see maxPages). */
  totalPages: number;
  provider: string;
  durationMs: number;
  /** Mean recognition confidence (0…1); null when the engine gives none (vision models). */
  meanScore: number | null;
}

export type OcrProgress = (page: number, pages: number) => void;

/** Anything that can read a document file – document OCR or vision transcription. */
export interface OcrEngine {
  run(bytes: Uint8Array, render: RenderOptions, onProgress?: OcrProgress, signal?: AbortSignal): Promise<OcrResult>;
  readonly provider: string | null;
  dispose(): Promise<void>;
}
