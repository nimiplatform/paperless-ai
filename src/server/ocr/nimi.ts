import { setTimeout as sleep } from 'node:timers/promises';
import sharp from 'sharp';
import type { ArchiveSession } from '../ai/nimi.js';
import type { LayoutLine } from './textLayer.js';
import type { OcrEngine, OcrProgress, OcrResult } from './runner.js';
import type { OcrPageSummary } from './runner.js';
import { renderPages, type RenderOptions } from './render.js';

export class NimiPageOcr implements OcrEngine {
  readonly provider = 'document.ocr';
  constructor(
    private readonly session: ArchiveSession,
    private readonly languages: string[],
    private readonly needsPositions: boolean,
  ) {}
  async dispose() {}

  async run(bytes: Uint8Array, render: RenderOptions, progress?: OcrProgress, request?: AbortSignal): Promise<OcrResult> {
    const signal = request ? AbortSignal.any([request, this.session.signal]) : this.session.signal;
    const ai = this.session.services.ai;
    const started = Date.now(),
      pages: OcrPageSummary[] = [];
    let totalPages = 0,
      scoreSum = 0,
      scoredWords = 0;
    for await (const page of renderPages(bytes, render)) {
      signal.throwIfAborted();
      totalPages = page.total;
      progress?.(page.index + 1, render.maxPages ? Math.min(totalPages, render.maxPages) : totalPages);
      const pageStart = Date.now();
      const { width, height, data } = page.image;
      const png = await sharp(data, { raw: { width, height, channels: 3 } })
        .png()
        .toBuffer();
      const { artifactId } = await ai.artifacts.uploadStream({ mimeType: 'image/png', body: png, signal });
      signal.throwIfAborted();
      const { job } = await ai.scenarioJobs.submit(
        {
          type: 'document-ocr',
          imageArtifactId: artifactId,
          languages: this.languages,
        },
        { selection: { slotId: 'ocr' } },
      );
      try {
        for (;;) {
          signal.throwIfAborted();
          const result = await ai.scenarioJobs.get(job.jobId);
          signal.throwIfAborted();
          if (result.job.status === 'completed') {
            const ocr = result.documentOcr;
            if (!ocr || ocr.imageArtifactId !== artifactId || ocr.width !== width || ocr.height !== height)
              throw new Error('OCR result did not match this archive page');
            const textLines: string[][] = [],
              placed: LayoutLine[] = [];
            let current = '',
              sum = 0,
              scores = 0;
            for (const word of ocr.words) {
              if (word.confidence !== undefined && word.confidence < 0.5) continue;
              const group = word.blockIndex + '/' + word.lineIndex;
              if (group !== current) {
                textLines.push([]);
                current = group;
              }
              textLines[textLines.length - 1].push(word.text);
              if (word.confidence !== undefined) {
                sum += word.confidence;
                scores++;
              }
              if (word.quad) {
                const { topLeft: a, topRight: b, bottomRight: c, bottomLeft: d } = word.quad;
                placed.push({
                  text: word.text,
                  box: [a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y],
                  readingLine: textLines.length - 1,
                });
              }
            }
            const text = textLines.map((line) => line.join(' ')).join('\n');
            // Avoid publishing a partially searchable layer when an older Runtime supplies only word bounds.
            const complete = placed.length === textLines.reduce((count, line) => count + line.length, 0);
            if (!complete && this.needsPositions)
              throw new Error('The selected OCR engine did not provide directed word positions for the searchable PDF');
            pages.push({
              text,
              lines: textLines.length,
              width,
              height,
              ms: Date.now() - pageStart,
              rotation: 0,
              layout: { textChars: page.textChars, lines: complete ? placed : [] },
              meanScore: scores ? sum / scores : 0,
            });
            scoreSum += sum;
            scoredWords += scores;
            break;
          }
          if (['failed', 'timeout', 'canceled'].includes(result.job.status))
            throw new Error(result.job.reasonDetail || result.job.reasonCode);
          await sleep(180, undefined, { signal });
        }
      } finally {
        if (signal.aborted) await ai.scenarioJobs.cancel(job.jobId, 'Paperless OCR canceled').catch(() => undefined);
      }
    }
    return {
      pages,
      totalPages,
      text: pages
        .map((p) => p.text)
        .join('\n\n')
        .trim(),
      provider: this.provider,
      meanScore: scoredWords ? scoreSum / scoredWords : null,
      durationMs: Date.now() - started,
    };
  }
}
