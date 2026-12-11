import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { NimiPageOcr } from '../../src/server/ocr/nimi.js';
import type { ArchiveSession } from '../../src/server/ai/nimi.js';

describe('searchable archive page coordinates', () => {
  const image = () =>
    sharp({ create: { width: 200, height: 100, channels: 3, background: 'white' } })
      .png()
      .toBuffer();
  const quad = {
    topLeft: { x: 0.1, y: 0.32 },
    topRight: { x: 0.6, y: 0.23 },
    bottomRight: { x: 0.62, y: 0.43 },
    bottomLeft: { x: 0.12, y: 0.52 },
  };
  function session(withQuad: boolean): ArchiveSession {
    const word = {
      text: '档案',
      blockIndex: 0,
      lineIndex: 0,
      confidence: 0.99,
      box: { x1: 0.1, y1: 0.23, x2: 0.62, y2: 0.52 },
      ...(withQuad ? { quad } : {}),
    };
    const services = {
      ai: {
        artifacts: { uploadStream: vi.fn(async () => ({ artifactId: 'scan-1' })) },
        scenarioJobs: {
          submit: vi.fn(async () => ({ job: { jobId: 'ocr-1' } })),
          get: vi.fn(async () => ({
            job: { status: 'completed' },
            documentOcr: { imageArtifactId: 'scan-1', width: 200, height: 100, words: [word] },
          })),
        },
      },
    };
    return { services: services as unknown as ArchiveSession['services'], signal: new AbortController().signal };
  }
  it('passes the directed word corners to the searchable PDF writer without straightening them', async () => {
    const scope = session(true);
    const result = await new NimiPageOcr(scope, ['eng'], true).run(await image(), { dpi: 150, maxPages: 1 });
    expect(result.text).toBe('档案');
    expect(result.pages[0].layout.lines).toEqual([
      { text: '档案', box: [0.1, 0.32, 0.6, 0.23, 0.62, 0.43, 0.12, 0.52], readingLine: 0 },
    ]);
    expect(scope.services.ai.scenarioJobs.submit).toHaveBeenCalledWith(
      {
        type: 'document-ocr',
        imageArtifactId: 'scan-1',
        languages: ['eng'],
      },
      { selection: { slotId: 'ocr' } },
    );
  });
  it('returns text from an older reader and fails clearly when a directed layer is requested', async () => {
    const pixels = await image();
    const read = new NimiPageOcr(session(false), ['eng'], false);
    expect((await read.run(pixels, { dpi: 150, maxPages: 1 })).pages[0].layout.lines).toEqual([]);
    await expect(new NimiPageOcr(session(false), ['eng'], true).run(pixels, { dpi: 150, maxPages: 1 })).rejects.toThrow(
      'directed word positions',
    );
  });
});
