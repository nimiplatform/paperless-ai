/**
 * Paperless-AI entry point.
 */
import { announceSetupCode } from './setupCode.js';
import './env.js';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import type { ArchiveSession } from './ai/nimi.js';
import { AppContext } from './context.js';
import { buildApp } from './http/app.js';
import { ProcessingEngine } from './processing/engine.js';
import { RagService } from './rag/service.js';
import { OcrService } from './ocr/service.js';
import { logger } from './logger.js';
import { resetTwoFactorFromEnv } from './twoFactor.js';
import { wireDocumentEvents } from './wiring.js';
import { WorkflowEngine } from './workflows/engine.js';

const log = logger.child({ module: 'main' });

export async function startArchive(options: { dataDir: string; staticDir: string; frameOrigin: string; nimi: ArchiveSession }) {
  const { dataDir, staticDir, frameOrigin, nimi } = options;
  const ctx = new AppContext({ dataDir, nimi, env: {} });
  log.info(`Paperless-AI ${ctx.version} starting (data directory: ${dataDir})`);
  resetTwoFactorFromEnv(ctx);

  const ocr = new OcrService(ctx);
  const engine = new ProcessingEngine(ctx, ocr);
  const rag = new RagService(ctx);
  // Keep the search index fresh after documents were changed by the AI or got a new text from OCR.
  engine.on('idle', () => rag.requestSync());
  wireDocumentEvents(ctx, { rag, ocr, engine });
  const workflows = new WorkflowEngine(ctx, engine);
  engine.workflows = workflows;
  if (ctx.cfg.ocr.enabled && !(await ocr.canRead())) {
    log.warn('Page decoding is unavailable; check sharp and PDFium before processing scans.');
  }

  const app = await buildApp({ ctx, engine, rag, ocr, workflows }, { staticDir, frameOrigin });
  // Browser drafts and preferences belong to an origin. Reopen the port chosen for
  // this profile on its first launch, including after a Home or Runtime restart.
  const portFile = path.join(dataDir, 'archive-port');
  let port = 0;
  let url: string;
  try {
    const stored = await readFile(portFile, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (stored !== null) {
      port = Number(stored.trim());
      if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid saved archive port: ' + portFile);
    }
    url = await app.listen({ host: '127.0.0.1', port });
    if (stored === null) await writeFile(portFile, new URL(url).port + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    await app.close();
    ctx.close();
    throw error;
  }
  if (ctx.needsSetup()) log.info('Setup required – open the web interface to configure Paperless-AI');
  announceSetupCode(ctx);

  workflows.start();
  engine.start();
  rag.start();

  return {
    url,
    async close() {
      await Promise.all([engine.stop(), rag.stop(), workflows.stop(), ocr.stop()]);
      app.server.closeAllConnections();
      await app.close();
      ctx.close();
    },
  };
}
