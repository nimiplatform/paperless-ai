import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import type { NimiAppWebView } from '@nimiplatform/app-shell';
import { language, mountArchive } from './mount';
import { questionResult, readDocumentText, readSearchResults, reconcileArchiveReadingState, restoreQuestion, savedQuestion, type DocumentText, type SearchResults } from './archive-pages';

document.documentElement.lang = language;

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
    moreResults: 'More results',
    readMore: 'Read more',
    loadingReply: 'Waiting for your PC…',
    askError: 'No answer received. Check chat access and the text model on the PC that hosts this archive.',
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
    moreResults: '更多结果',
    readMore: '继续阅读',
    loadingReply: '等待主电脑返回…',
    askError: '未收到回答。请在档案所在的电脑上检查问答权限和文本模型。',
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
const answerLifetimeMs = 15 * 60 * 1000;
const answerSchema = z.object({ answer: z.string(), sources: z.array(z.object({ document_id: z.number(), title: z.string() })) });
type Operation = 'search_documents' | 'get_document' | 'ask_documents';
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

function WebArchive({ view }: { view: NimiAppWebView }) {
  const { scope } = view;
  const [targets, setTargets] = useState<Target[]>([]);
  const [selected, select] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchResults | null>(null);
  const [reply, setReply] = useState<(z.infer<typeof questionResult> & { retained: boolean }) | null>(null);
  const [document, setDocument] = useState<DocumentText | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  const clearResults = useCallback(() => {
    setReply(null);
    setHits(null);
    setDocument(null);
    setError('');
    setNotice('');
  }, []);

  const readingRef = useRef({ selected, hits, reply, document });
  readingRef.current = { selected, hits, reply, document };

  useEffect(() => {
    setBusy(false);
    if (!scope) {
      // Transient disconnect for the same admitted webView: keep visible reading
      // state and draft intact while halting new remote actions.
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    let active = true;
    scope.client.integration.listCatalog().then(catalog => {
      if (!active || scope.signal.aborted) return;
      const rows = catalog.filter(row => row.available && row.integrationId === integrationId);
      setTargets(rows);
      // Re-verify archive identity and permissions after reconnect or refresh,
      // preserving visible reading results whenever the same archive remains permitted.
      const reconciled = reconcileArchiveReadingState(readingRef.current, rows);
      select(reconciled.selected);
      setHits(reconciled.hits);
      setReply(reconciled.reply);
      setDocument(reconciled.document);
    }).catch(() => {
      if (active && !scope.signal.aborted) {
        setTargets([]);
        setError(copy.error);
      }
    }).finally(() => {
      if (active && !scope.signal.aborted) setLoading(false);
    });
    return () => { active = false; };
  }, [scope, refresh]);

  const target = targets.find(row => row.targetRef === selected);
  const canAsk = target?.permittedOperations.includes(operationName('ask_documents'));
  const canRead = target?.permittedOperations.includes(operationName('get_document'));

  useEffect(() => {
    if (!scope || !canAsk || !canRead || loading || reply || hits || busy) return;
    let active = true;
    void scope.client.storage.readJson(recentQuestionPath).then(async result => {
      const record = savedQuestion.safeParse(result.value);
      if (!active || scope.signal.aborted || !record.success || record.data.targetRef !== selected) return;
      const restored = await restoreQuestion(record.data, id =>
        invokeArchive(scope, selected, 'get_document', { id, include_text: false }));
      if (!active || scope.signal.aborted) return;
      if (!restored) {
        await scope.client.storage.removeJson(recentQuestionPath);
        return;
      }
      setReply(existing => existing ?? { ...restored, retained: true });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [scope, selected, canAsk, canRead, loading, reply, hits, busy]);

  const permitted = (operation: Operation) => !!scope && !loading && !!target?.permittedOperations.includes(operationName(operation));

  async function run(action:
    | { operation: 'search_documents'; previous?: SearchResults }
    | { operation: 'ask_documents' }
    | { operation: 'get_document'; id: number; previous?: DocumentText }
  ) {
    const { operation } = action;
    if (!scope || !target || !permitted(operation) || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (action.operation === 'search_documents') {
        const previous = action.previous;
        const search = previous?.query ?? query.trim();
        const payload = await invokeArchive(scope, selected, operation, { query: search, limit: 20, cursor: previous?.next_cursor });
        setHits(readSearchResults(search, payload, previous));
        setReply(null);
        setDocument(null);
      } else if (action.operation === 'ask_documents') {
        const payload = await invokeArchive(scope, selected, operation, { question: query.trim() });
        const answer = answerSchema.parse(payload);
        setReply({
          answer: answer.answer,
          sources: answer.sources.map(item => ({ id: item.document_id, title: item.title })),
          retained: false,
        });
        setHits(null);
        setDocument(null);
      } else {
        const payload = await invokeArchive(scope, selected, operation, { id: action.id, text_offset: action.previous?.next_text_offset });
        setDocument(readDocumentText(action.id, payload, action.previous));
      }
    } catch {
      if (!scope.signal.aborted) setError(operation === 'ask_documents' ? copy.askError : copy.error);
    } finally {
      if (!scope.signal.aborted) setBusy(false);
    }
  }

  async function keepReply(keep: boolean) {
    if (!scope || !reply?.sources.length || !canAsk || !canRead || busy) return;
    setBusy(true);
    setNotice('');
    try {
      if (keep) {
        await scope.client.storage.writeJson(recentQuestionPath, {
          answer: reply.answer, sources: reply.sources, targetRef: selected, expiresAt: Date.now() + answerLifetimeMs,
        });
      } else {
        await scope.client.storage.removeJson(recentQuestionPath);
      }
      scope.signal.throwIfAborted();
      setReply({ ...reply, retained: keep });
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
          <select disabled={busy} value={selected} onChange={event => { clearResults(); select(event.target.value); }}>
            <option value="">{copy.choose}</option>
            {targets.map(row => <option key={row.targetRef} value={row.targetRef}>{row.displayName}</option>)}
          </select>
        </label>}
        <label htmlFor="paperless-question">{copy.question}</label>
        <textarea id="paperless-question" rows={3} maxLength={20000} value={query} onChange={event => setQuery(event.target.value)} />
        <div className="paperless-query-actions">
          <button type="button" className="paperless-button paperless-primary" disabled={!permitted('ask_documents') || busy || !query.trim()}
            onClick={() => void run({ operation: 'ask_documents' })}>{copy.ask}</button>
          <button type="button" className="paperless-button" disabled={!permitted('search_documents') || busy || query.length > 500}
            onClick={() => void run({ operation: 'search_documents' })}>{copy.search}</button>
        </div>
        {busy && <p role="status">{copy.loadingReply}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
      {(reply || hits) && <section className="paperless-results" aria-live="polite">
        {reply && <p className="paperless-result-text">{reply.answer}</p>}
        <h2>{reply ? copy.sources : copy.results}</h2>
        {(reply?.sources ?? hits?.documents ?? []).length ? <ul>
          {(reply?.sources ?? hits?.documents ?? []).map(item => <li key={item.id}>
            <button type="button" className="paperless-source" disabled={!permitted('get_document') || busy}
              onClick={() => void run({ operation: 'get_document', id: item.id })}>{item.title}</button>
          </li>)}
        </ul> : <p>{copy.empty}</p>}
        {hits?.next_cursor && <button type="button" className="paperless-button" disabled={!permitted('search_documents') || busy}
          onClick={() => void run({ operation: 'search_documents', previous: hits })}>{copy.moreResults}</button>}
        {!!reply?.sources.length && <button type="button" className="paperless-button" disabled={!permitted('ask_documents') || !canRead || busy}
          onClick={() => void keepReply(!reply.retained)}>{reply.retained ? copy.clear : copy.keep}</button>}
        {notice && <p role="status">{notice}</p>}
      </section>}
      {document && <section className="paperless-results" aria-live="polite"><h2>{document.title}</h2>
        <p className="paperless-result-text">{document.text}</p>
        {document.next_text_offset && <button type="button" className="paperless-button" disabled={!permitted('get_document') || busy}
          onClick={() => void run({ operation: 'get_document', id: document.id, previous: document })}>{copy.readMore}</button>}
      </section>}
    </article>
  );
}

const dispose = mountArchive(false, view => <WebArchive view={view} />);
import.meta.hot?.dispose(dispose);
