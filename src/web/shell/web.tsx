import { useEffect, useRef, useState } from 'react';
import { createWebNimiAppSession, type NimiRemoteAppConfig } from '@nimiplatform/kit/auth/app/web';
import type { NimiAppWebView } from '@nimiplatform/kit/core/app-session';
import { mountArchive } from './mount';
declare const __NIMI_APP_WEB_CONFIG__: NimiRemoteAppConfig;

type Hit = {id: number; title: string};
function WebArchive({view}: {view:NimiAppWebView}) {
  const [targets,setTargets] = useState<{targetRef:string; displayName:string; permittedOperations:readonly string[]}[]>([]);
  const [selected,select] = useState('');
  const [query,setQuery] = useState('');
  const [hits,setHits] = useState<Hit[]>([]);
  const [answer,setAnswer] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [refresh,setRefresh] = useState(0);
  const scope = view.scope;
  const current = useRef(scope);
  current.current = scope;
  useEffect(() => {
    setTargets([]); select(''); setBusy(false); setError('');
    if (!scope) return;
    scope.client.integration.listCatalog().then(catalog => {
      if (scope.signal.aborted) return;
      const rows = catalog.filter(row => row.available && row.integrationId === 'io.github.nimiplatform.paperless-ai.archive.v1');
      setTargets(rows); if (rows.length === 1) select(rows[0].targetRef);
    }, error => { if (!scope.signal.aborted) setError(String(error)); });
  },[scope,refresh]);
  const target = targets.find(t => t.targetRef === selected);
  async function run(operation:string, input:object) {
    if (!scope || !target) return;
    setBusy(true); setError('');
    try {
      let result = await scope.client.integration.invoke({targetRef:target.targetRef,operation:'archive.' + operation,inputJson:JSON.stringify(input)});
      while (result.status === 'accepted') {
        scope.signal.throwIfAborted();
        await new Promise(resolve => setTimeout(resolve,200));
        result = await scope.client.integration.getCall({callId:result.callId});
      }
      scope.signal.throwIfAborted();
      if (result.status !== 'completed') throw new Error(result.errorCode || result.status);
      const record = JSON.parse(result.resultJson);
      if (operation === 'search_documents') { setHits(record.documents); setAnswer(''); }
      if (operation === 'ask_documents') { setAnswer(record.answer); setHits(record.sources.map((s: {document_id:number;title:string}) => ({id:s.document_id,title:s.title}))); }
      if (operation === 'get_document') { setAnswer(record.content ?? record.text ?? ''); }
    } catch (error) { if (!scope.signal.aborted) setError(String(error)); }
    finally { if (current.current === scope) setBusy(false); }
  }
  const permitted = (name:string) => !!target?.permittedOperations.includes('archive.' + name);
  return <article className="mx-auto max-w-3xl space-y-5 p-6">
    <h1 className="text-2xl font-semibold">Your Paperless archive</h1>
    {!target && <p>Open Paperless-AI on your PC and enable Web access with a personal archive key. Allow the archive operations in Nimi Home.</p>}
    {targets.length > 1 && <select value={selected} onChange={e => select(e.target.value)}><option value="">Choose a PC archive</option>{targets.map(t => <option key={t.targetRef} value={t.targetRef}>{t.displayName}</option>)}</select>}
    <button className="rounded border px-3 py-1" onClick={() => setRefresh(n => n + 1)} disabled={!scope || busy}>Refresh archives</button>
    <label className="block">Search your documents or ask a question<textarea className="mt-2 w-full rounded border p-3" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <div className="flex gap-3"><button className="rounded border px-3 py-1" disabled={busy || !permitted('search_documents')} onClick={()=>void run('search_documents',{query,limit:20})}>Search</button>
    <button className="rounded border px-3 py-1" disabled={busy || !query.trim() || !permitted('ask_documents')} onClick={()=>void run('ask_documents',{question:query})}>Ask your archive</button></div>
    {busy && <p role="status">Waiting for your PC…</p>}{error && <p role="alert">{error}</p>}
    {answer && <p className="whitespace-pre-wrap">{answer}</p>}
    <ul>{hits.map(h=><li key={h.id}><button disabled={busy || !permitted('get_document')} className="underline" onClick={()=>void run('get_document',{id:h.id})}>{h.title}</button></li>)}</ul>
  </article>;
}
mountArchive(createWebNimiAppSession(__NIMI_APP_WEB_CONFIG__), false, view => <WebArchive view={view}/>);
