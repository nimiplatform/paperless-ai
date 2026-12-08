import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import type { NimiAppWebView } from '@nimiplatform/app-shell';
import { language, mountArchive } from './mount';

const copy = {
  en: {
    title: 'Your Paperless archive',
    subtitle: 'Find a document or ask a question. Open a source to read the archive text.',
    loading: 'Finding the shared archive…',
    offline: 'PC connection interrupted. Your draft stays here. Reconnect to continue.',
    unavailable: 'No shared archive. Open Paperless-AI on your PC and enable Web access with a personal archive key.',
    permission: 'Allow archive search, questions or document reading for this Web app in Nimi Home.',
    refresh: 'Refresh archives',
    choose: 'Choose a PC archive',
    question: 'Search terms or question',
    ask: 'Ask your archive',
    search: 'Search',
    checkModels: 'Check model settings',
    loadingReply: 'Waiting for your PC…',
    notReady: 'Set up text generation before asking a question.',
    modelBlocked: 'The configured text model is unavailable.',
    sources: 'Sources',
    results: 'Search results',
    empty: 'No matching documents.',
    error: 'The archive could not complete this request.',
    keep: 'Keep answer for 15 minutes',
    kept: 'This answer can be reopened from this archive for 15 minutes.',
    clear: 'Forget saved answer',
    saveError: 'The answer is still open. Paperless-AI could not update the saved copy.',
  },
  zh: {
    title: '你的 Paperless 档案',
    subtitle: '查找文档或向档案提问。打开来源即可核对档案文字。',
    loading: '正在查找共享档案…',
    offline: '主电脑连接已中断。草稿仍在，重新连接后可继续提交。',
    unavailable: '没有共享档案。请在主电脑打开 Paperless-AI，并使用个人档案密钥启用网页接入。',
    permission: '请在 Nimi Home 为此网页应用允许档案搜索、问答或文档阅读。',
    refresh: '刷新档案',
    choose: '选择主电脑上的档案',
    question: '搜索词或问题',
    ask: '向档案提问',
    search: '搜索',
    checkModels: '检查模型设置',
    loadingReply: '等待主电脑返回…',
    notReady: '提问前请先配置文本生成模型。',
    modelBlocked: '已配置的文本模型当前不可用。',
    sources: '来源',
    results: '搜索结果',
    empty: '没有匹配的文档。',
    error: '档案未能完成这次请求。',
    keep: '保留回答 15 分钟',
    kept: '15 分钟内可在这个档案中重新打开该回答。',
    clear: '清除已保存的回答',
    saveError: '回答仍在当前页面。Paperless-AI 未能更新已保存的副本。',
  },
}[language];

type Client = NonNullable<NimiAppWebView['scope']>['client'];
type Target = Awaited<ReturnType<Client['integration']['listCatalog']>>[number];
const integrationId = 'io.github.nimiplatform.paperless-ai.archive.v1';
const recentQuestionPath = 'web/recent-archive-question.json';
const resultDocument = z.object({ id: z.number(), title: z.string() });
const questionResult = z.object({ answer: z.string(), sources: z.array(resultDocument) });
const savedQuestion = questionResult.extend({ targetRef: z.string(), expiresAt: z.number() });
const answerLifetimeMs = 15 * 60 * 1000;
const responseSchemas = {
  search_documents: z.object({ documents: z.array(resultDocument) }),
  ask_documents: z.object({ answer: z.string(), sources: z.array(z.object({ document_id: z.number(), title: z.string() })) }),
  get_document: z.object({ title: z.string(), text: z.string() }),
};
type Operation = keyof typeof responseSchemas;
const operationName = (operation: Operation) => 'archive.' + operation;

async function invokeArchive(
  scope: NonNullable<NimiAppWebView['scope']>,
  targetRef: string,
  operation: Operation,
  input: object,
): Promise<unknown> {
  let result = await scope.client.integration.invoke({
    targetRef, operation: operationName(operation), inputJson: JSON.stringify(input),
  });
  while (result.status === 'accepted') {
    await new Promise(resolve => setTimeout(resolve, 200));
    scope.signal.throwIfAborted();
    result = await scope.client.integration.getCall({ callId: result.callId });
  }
  scope.signal.throwIfAborted();
  if (result.status !== 'completed') throw new Error(result.errorCode);
  return JSON.parse(result.resultJson) as unknown;
}

function WebArchive({ view, openModels }: { view: NimiAppWebView; openModels: (slotId?: string) => void }) {
  const { scope } = view;
  const [targets, setTargets] = useState<Target[]>([]);
  const [selected, select] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<z.infer<typeof resultDocument>[] | null>(null);
  const [reply, setReply] = useState<z.infer<typeof questionResult> | null>(null);
  const [document, setDocument] = useState<z.infer<typeof responseSchemas.get_document> | null>(null);
  const [notReady, setNotReady] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retained, setRetained] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const chooseArchive = useCallback((value: string) => {
    selectedRef.current = value;
    select(value);
    setReply(null);
    setHits(null);
    setDocument(null);
    setError('');
    setNotice('');
    setRetained(false);
  }, []);

  useEffect(() => {
    if (!scope) return;
    let active = true;
    setLoading(true);
    setError('');
    scope.client.integration.listCatalog().then(catalog => {
      if (!active || scope.signal.aborted) return;
      const rows = catalog.filter(row => row.available && row.integrationId === integrationId);
      setTargets(rows);
      const previous = selectedRef.current;
      const next = rows.some(row => row.targetRef === previous)
        ? previous
        : rows.length === 1 ? rows[0].targetRef : '';
      if (next !== previous) chooseArchive(next);
    }).catch(() => {
      if (active && !scope.signal.aborted) setError(copy.error);
    }).finally(() => {
      if (active && !scope.signal.aborted) setLoading(false);
    });
    return () => { active = false; };
  }, [scope, refresh, chooseArchive]);

  const target = targets.find(row => row.targetRef === selected);
  const canAsk = target?.permittedOperations.includes(operationName('ask_documents'));
  const canRead = target?.permittedOperations.includes(operationName('get_document'));

  useEffect(() => {
    if (!scope || !canAsk || !canRead || loading) return;
    let active = true;
    void scope.client.storage.readJson(recentQuestionPath).then(async result => {
      const record = savedQuestion.safeParse(result.value);
      if (!active || scope.signal.aborted || !record.success || record.data.targetRef !== selected) return;
      if (record.data.expiresAt <= Date.now()) {
        await scope.client.storage.removeJson(recentQuestionPath);
        return;
      }
      // The current key and grant must still permit reading every cited item.
      await Promise.all(record.data.sources.map(item => invokeArchive(scope, selected, 'get_document', {
        id: item.id, include_text: false,
      })));
      if (!active || scope.signal.aborted) return;
      setReply(existing => existing ?? record.data);
      setRetained(true);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [scope, selected, canAsk, canRead, loading]);

  useEffect(() => { if (!scope) setBusy(false); }, [scope]);

  const permitted = (operation: Operation) => !!scope && !loading && !!target?.permittedOperations.includes(operationName(operation));

  async function run(operation: Operation, id?: number) {
    if (!scope || !target || !permitted(operation) || busy) return;
    const question = query.trim();
    setBusy(true);
    setError('');
    setNotice('');
    setNotReady('');
    try {
      if (operation === 'ask_documents') {
        const config = await scope.client.aiConfig.get({ slotId: 'main' });
        scope.signal.throwIfAborted();
        const text = config.effectiveSelections.find(selection => selection.capabilityContract === 'text.generate');
        if (text?.state !== 'ready') {
          setNotReady(text?.resource ? copy.modelBlocked : copy.notReady);
          return;
        }
      }
      const input = operation === 'ask_documents' ? { question }
        : operation === 'search_documents' ? { query: question, limit: 20 } : { id };
      const payload = await invokeArchive(scope, target.targetRef, operation, input);
      if (operation === 'search_documents') {
        setHits(responseSchemas.search_documents.parse(payload).documents);
        setReply(null);
        setDocument(null);
      } else if (operation === 'ask_documents') {
        const answer = responseSchemas.ask_documents.parse(payload);
        const record = {
          answer: answer.answer,
          sources: answer.sources.map(item => ({ id: item.document_id, title: item.title })),
        };
        setReply(record);
        setHits(null);
        setDocument(null);
        setRetained(false);
      } else {
        setDocument(responseSchemas.get_document.parse(payload));
      }
    } catch {
      if (!scope.signal.aborted) setError(copy.error);
    } finally {
      if (!scope.signal.aborted) setBusy(false);
    }
  }

  async function keepReply(keep: boolean) {
    if (!scope || !reply || !canAsk || !canRead || busy) return;
    setBusy(true);
    setNotice('');
    try {
      if (keep) {
        await scope.client.storage.writeJson(recentQuestionPath, {
          ...reply, targetRef: selected, expiresAt: Date.now() + answerLifetimeMs,
        });
      } else {
        await scope.client.storage.removeJson(recentQuestionPath);
      }
      scope.signal.throwIfAborted();
      setRetained(keep);
      if (keep) setNotice(copy.kept);
    } catch {
      if (!scope.signal.aborted) setNotice(copy.saveError);
    } finally {
      if (!scope.signal.aborted) setBusy(false);
    }
  }

  return (
    <article className="paperless-workspace">
      <header className="paperless-workspace-heading">
        <div><h1>{copy.title}</h1><p>{copy.subtitle}</p></div>
        <button type="button" className="paperless-button" onClick={() => setRefresh(value => value + 1)}
          disabled={!scope || busy || loading}>{copy.refresh}</button>
      </header>
      {!scope ? <p className="paperless-notice" role="status">{copy.offline}</p>
        : loading ? <p className="paperless-notice" role="status">{copy.loading}</p>
        : !targets.length ? <p className="paperless-notice">{copy.unavailable}</p>
        : !canAsk && !canRead && !permitted('search_documents') && <p className="paperless-notice">{copy.permission}</p>}
      <section className="paperless-query">
        {targets.length > 1 && <label>{copy.choose}
          <select disabled={busy} value={selected} onChange={event => chooseArchive(event.target.value)}>
            <option value="">{copy.choose}</option>
            {targets.map(row => <option key={row.targetRef} value={row.targetRef}>{row.displayName}</option>)}
          </select>
        </label>}
        <label htmlFor="paperless-question">{copy.question}</label>
        <textarea id="paperless-question" rows={3} maxLength={20000} value={query} onChange={event => setQuery(event.target.value)} />
        <div className="paperless-query-actions">
          <button type="button" className="paperless-button paperless-primary" disabled={!permitted('ask_documents') || busy || !query.trim()}
            onClick={() => void run('ask_documents')}>{copy.ask}</button>
          <button type="button" className="paperless-button" disabled={!permitted('search_documents') || busy || query.length > 500}
            onClick={() => void run('search_documents')}>{copy.search}</button>
        </div>
        {busy && <p role="status">{copy.loadingReply}</p>}
        {notReady && <div role="status">{notReady} <button type="button" className="paperless-button" onClick={() => openModels('main')}>{copy.checkModels}</button></div>}
        {error && <p role="alert">{error}</p>}
      </section>
      {(reply || hits) && <section className="paperless-results" aria-live="polite">
        {reply && <p className="paperless-result-text">{reply.answer}</p>}
        <h2>{reply ? copy.sources : copy.results}</h2>
        {(reply?.sources ?? hits ?? []).length ? <ul>
          {(reply?.sources ?? hits ?? []).map(item => <li key={item.id}>
            <button type="button" className="paperless-source" disabled={!permitted('get_document') || busy}
              onClick={() => void run('get_document', item.id)}>{item.title}</button>
          </li>)}
        </ul> : <p>{copy.empty}</p>}
        {reply && <button type="button" className="paperless-button" disabled={!scope || !canAsk || !canRead || busy}
          onClick={() => void keepReply(!retained)}>{retained ? copy.clear : copy.keep}</button>}
        {notice && <p role="status">{notice}</p>}
      </section>}
      {document && <section className="paperless-results" aria-live="polite"><h2>{document.title}</h2>
        <p className="paperless-result-text">{document.text}</p></section>}
    </article>
  );
}

const dispose = mountArchive(false, (view, openModels) => <WebArchive view={view} openModels={openModels} />);
import.meta.hot?.dispose(dispose);
