import {afterEach,describe,expect,it} from 'vitest';
import {cleanVisionText,testVision,VisionOcrEngine} from '../../src/server/ocr/vision.js';
import {createHarness,type Harness} from '../helpers/appHarness.js';
import {makePdf,makeScanPdf} from '../helpers/pdf.js';
import type {DocumentDetail} from '../../src/shared/api.js';
let h: Harness | null=null;
afterEach(async()=>{await h?.close();h=null;});
describe('Archive page transcription through Nimi',()=>{
  it('cleans up the answer of a model', () => {
    expect(cleanVisionText('```text\nRechnung 4711\n```')).toBe('Rechnung 4711');
    expect(cleanVisionText('Here is the text of the page:\n\n# Stadtwerke\n**Betrag:** 12,00 EUR')).toBe(
      'Stadtwerke\nBetrag: 12,00 EUR',
    );
    expect(cleanVisionText('  Zeile eins\r\nZeile zwei  ')).toBe('Zeile eins\nZeile zwei');
  });

  it('uploads one image per page, preserves progress and joins the transcriptions',async()=>{
    h=await createHarness(); const replies=['Seite eins','Seite zwei'];
    h.llm.reply(()=>replies.shift()!);
    const engine=new VisionOcrEngine({ ...h.ctx.cfg.ocr.vision, prompt: 'Transcribe the original page', maxSide: 512, temperature: 0.4 }, h.ctx.nimi);
    const progress:number[][]=[];
    const result=await engine.run(makeScanPdf(2),{dpi:150,maxPages:0},(page,total)=>progress.push([page,total]));
    expect(progress).toEqual([[1,2],[2,2]]);
    expect(result.text).toBe('Seite eins\n\nSeite zwei');
    expect(result.pages.map(page=>page.layout.lines)).toEqual([[],[]]);
    expect(result.pages.map(({ width, height }) => Math.max(width, height))).toEqual([512, 512]);
    expect(h.llm.chatRequests()).toHaveLength(2);
    expect(h.llm.chatRequests()[0].body).toMatchObject({
      temperature: 0.4,
      inputMessages: [{
        role: 'user',
        text: '',
        parts: [
          { type: 'text', text: 'Transcribe the original page' },
          { type: 'artifact-ref', artifactId: 'test-page-image', mediaType: 'image/png' },
        ],
      }],
    });
  });

  it('checks the numbers recognized on the printed test page',async()=>{
    h=await createHarness();
    h.llm.reply('Rechnung Nr. 4711 vom 12.03.2026, Gesamtbetrag: 1.234,56 EUR');
    expect(await testVision(h.ctx.cfg.ocr.vision, h.ctx.nimi, 150)).toMatchObject({ok:true});
  });
  it('reads scans with the model, never lays a text layer and keeps a better text', async () => {
    h = await createHarness({archive:'builtin',config:{ocr:{searchablePdf:true,engine:'vision'}}});
    h.llm.reply('Rechnung Nr. 4711 der Stadtwerke Musterstadt über 106,72 EUR vom 03.11.2026, zahlbar bis 17.11.2026');
    const cookie = await h.login();
    const upload = async (name: string, data: Buffer) => {
      const res = await h!.inject({
        method: 'POST',
        url: '/api/documents/upload',
        headers: { cookie, 'content-type': 'multipart/form-data; boundary=B' },
        payload: Buffer.concat([
          Buffer.from(
            `--B\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/pdf\r\n\r\n`,
          ),
          data,
          Buffer.from('\r\n--B--\r\n'),
        ]),
      });
      return res.json().results[0].documentId as number;
    };
    const id = await upload('scan.pdf', makeScanPdf(1));
    await h.engine.drain(10_000);
    const doc = (await h.inject({ method: 'GET', url: `/api/documents/${id}`, headers: { cookie } })).json() as DocumentDetail;
    expect(doc.content).toContain('Rechnung Nr. 4711');
    // No positions, no searchable PDF.
    expect(doc.has_archive).toBeFalsy();
    expect(h.ctx.repos.ocr.result(id)).toMatchObject({ provider: 'text.generate', mean_score: null, pdf: null });
    expect((await h.inject({ method: 'GET', url: '/api/ocr/status', headers: { cookie } })).json()).toMatchObject({
      engine: 'vision',
      provider: 'text.generate',
    });

    // A document with a good text of its own keeps it when the model reads less.
    h.llm.clearRequests();
    const good =
      'Mietvertrag zwischen Erika Mustermann und der Wohnbau GmbH über die Wohnung in der Musterstraße 1, Beginn 01.04.2024, Kaltmiete 850,00 EUR monatlich.';
    const id2 = await upload('vertrag.pdf', makePdf([[good]]));
    await h.engine.drain(10_000);
    h.llm.reply('Mietv');
    h.llm.clearRequests();
    const run = await h.inject({ method: 'POST', url: '/api/ocr/run', headers: { cookie }, payload: { ids: [id2] } });
    expect(run.statusCode, run.body).toBe(200);
    await h.engine.drain(10_000);
    expect(h.llm.chatRequests().length).toBeGreaterThan(0);
    expect(h.ctx.repos.ocr.result(id2)).toMatchObject({ provider: 'text.generate', kept_original: 1 });
    expect(
      ((await h.inject({ method: 'GET', url: `/api/documents/${id2}`, headers: { cookie } })).json() as DocumentDetail).content,
    ).toContain('Kaltmiete 850,00 EUR');
  }, 30_000);

});
