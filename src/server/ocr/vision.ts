import type { AppConfig } from '../config/schema.js';
import type { ArchiveSession } from '../ai/nimi.js';
import { renderPages, type RenderOptions } from './render.js';
import type { OcrEngine, OcrProgress, OcrResult } from './runner.js';
import type { RawImage } from './image.js';
import type { OcrPageSummary } from './runner.js';

export type VisionSettings = AppConfig['ocr']['vision'];

/** The instruction for each page when none is set. */
export const DEFAULT_VISION_PROMPT =
  'Transcribe all text on this page exactly as it is written, in reading order. Keep the original language, numbers, dates and line breaks. Do not translate, correct, summarise or explain anything. Output only the text.';

/** Longest side of a page image: enough for print, small enough for the image limits of the models. */
const MAX_SIDE = 2200;
/** Most text a page may produce (tokens). */
const MAX_TOKENS = 8192;

/** The model's answer without Markdown fences and a leading "Here is the text:". */
export function cleanVisionText(raw: string): string {
  let text = raw.replace(/\r\n?/g, '\n').trim();
  const fenced = /^```[\w-]*\n([\s\S]*?)\n?```$/.exec(text);
  if (fenced) text = fenced[1];
  text = text.replace(/^(?:here is|here's|sure[,!]?|below is|the text (?:on|of) (?:the|this) (?:page|image))[^\n]*:\s*\n+/i, '');
  // Markdown emphasis and heading marks are no part of the document.
  text = text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1');
  return text.trim();
}

async function toPng(image: RawImage): Promise<Buffer> {
  const sharp = (await import('sharp')).default;
  const png = await sharp(Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength), {
    raw: { width: image.width, height: image.height, channels: 3 },
  })
    .png({ compressionLevel: 6 })
    .toBuffer();
  return png;
}

/** Read the text of one page image (PNG, base64) with the model. */
export async function readPageImage(
  v: VisionSettings,
  png: Uint8Array,
  session: ArchiveSession,
  request?: AbortSignal,
): Promise<string> {
  const signal = AbortSignal.any([session.signal, AbortSignal.timeout(v.timeoutSeconds * 1000), ...(request ? [request] : [])]);
  signal.throwIfAborted();
  const ai = session.services.ai;
  const { artifactId } = await ai.artifacts.upload({ mimeType: 'image/png', bytes: png });
  signal.throwIfAborted();
  const { output } = await ai.scenario.execute(
    {
      type: 'text-generate',
      maxTokens: MAX_TOKENS,
      messages: [
        {
          role: 'user',
          text: v.prompt.trim() || DEFAULT_VISION_PROMPT,
          parts: [{ type: 'artifact-ref', artifactId, mediaType: 'image/png' }],
        },
      ],
    },
    { signal },
  );
  signal.throwIfAborted();
  if (output.type !== 'text-generate' || output.finishReason !== 'stop') throw new Error('Nimi did not finish reading the page');
  return cleanVisionText(
    output.items
      .filter((item) => item.type === 'text')
      .map((item) => item.text)
      .join(''),
  );
}

export class VisionOcrEngine implements OcrEngine {
  constructor(
    private readonly settings: VisionSettings,
    private readonly session: ArchiveSession,
  ) {}

  get provider(): string {
    return 'text.generate';
  }

  async run(bytes: Uint8Array, render: RenderOptions, onProgress?: OcrProgress, signal?: AbortSignal): Promise<OcrResult> {
    const started = Date.now();
    const pages: OcrPageSummary[] = [];
    let total = 0;
    for await (const page of renderPages(bytes, { ...render, maxSide: MAX_SIDE })) {
      signal?.throwIfAborted();
      total = page.total;
      const count = render.maxPages > 0 ? Math.min(total, render.maxPages) : total;
      onProgress?.(page.index + 1, count);
      const t0 = Date.now();
      const text = await readPageImage(this.settings, await toPng(page.image), this.session, signal);
      pages.push({
        text,
        lines: text ? text.split('\n').filter((l) => l.trim()).length : 0,
        // No positions: no text layer for a searchable PDF.
        layout: { lines: [], textChars: page.textChars },
        meanScore: 0,
        rotation: 0,
        width: page.image.width,
        height: page.image.height,
        ms: Date.now() - t0,
      });
    }
    return {
      text: pages
        .map((p) => p.text)
        .join('\n\n')
        .trim(),
      pages,
      totalPages: total,
      provider: this.provider,
      durationMs: Date.now() - started,
      // A model gives no confidence.
      meanScore: null,
    };
  }

  async dispose(): Promise<void> {
    // Nothing loaded here: the model runs on its server.
  }
}

/** Text on the test page (Settings → OCR → Test): a number, a date and German umlauts. */
const TEST_LINES = [
  'Paperless-AI OCR test',
  'Rechnung Nr. 4711 vom 12.03.2026',
  'Gesamtbetrag: 1.234,56 EUR',
  'Müller & Söhne GmbH',
];

/** Send a small printed test page to the model and show what it reads. */
export async function testVision(
  v: VisionSettings,
  session: ArchiveSession,
  signal?: AbortSignal,
): Promise<{ ok: boolean; message: string; text?: string; ms?: number }> {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([420, 200]);
  TEST_LINES.forEach((line, i) => page.drawText(line, { x: 30, y: 160 - i * 34, size: i === 0 ? 18 : 15, font }));
  const started = Date.now();
  try {
    let text = '';
    for await (const p of renderPages(await doc.save(), { dpi: 200, maxPages: 1, maxSide: MAX_SIDE })) {
      text = await readPageImage(v, await toPng(p.image), session, signal);
    }
    const ms = Date.now() - started;
    const ok = text.includes('4711') && /1\.234,56/.test(text);
    return {
      ok,
      message: ok
        ? `The model read the test page in ${(ms / 1000).toFixed(1)} s`
        : 'The model answered, but did not read the test page correctly - see its answer',
      text: text.slice(0, 2000),
      ms,
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}
