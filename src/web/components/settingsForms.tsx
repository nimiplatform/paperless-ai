import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, KeyRound, Plug, Plus, Trash2, Wand2 } from 'lucide-react';
import type { AppConfig } from '../../server/config/schema';
import type { ConnectionTestResult } from '@shared/api';
import { type OcrQuality } from '@shared/ocr';
import { buildWizardPrompt } from '@shared/promptWizard';
import { autoEmbeddingPrompts, DEFAULT_EMBEDDING_MODELS, promptTemplate } from '@shared/embeddingPrompts';
import type { RagStatus } from '@shared/api';
import { errorMessage, get, post } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { getIn, SECRET_MASK, type Setter } from '../lib/draft';
import { cn } from '../lib/format';
import { t, tr } from '../lib/i18n';
import { Link } from 'wouter';
import {
  Alert,
  Badge,
  Button,
  buttonClass,
  CopySnippet,
  Field,
  HelpTip,
  Input,
  NumberInput,
  Select,
  Switch,
  TagInput,
  Textarea,
} from './ui';

/** The OCR options of src/shared/ocr.ts in the language of the interface (same English texts). */
const OCR_QUALITY_NAME: Record<OcrQuality, string> = { fast: t('Fast'), balanced: t('Balanced'), accurate: t('Accurate') };
export type Config = AppConfig;
export type Locked = Record<string, string>;
/** Which endpoints to use for connection tests (wizard before login vs. settings). */
export type ApiBase = 'setup' | 'settings';

interface SectionProps {
  draft: Config;
  set: Setter;
  locked: Locked;
}

function useTest() {
  const [result, setResult] = useState<ConnectionTestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<ConnectionTestResult>) => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await fn());
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return { result, busy, run, clear: () => setResult(null) };
}

export function TestResult({ result }: { result: ConnectionTestResult | null }) {
  if (!result) return null;
  return (
    <Alert tone={result.ok ? 'accent' : 'danger'} className="mt-3">
      {result.message}
    </Alert>
  );
}

/**
 * Password-style input for secrets; an already stored secret is shown as a placeholder.
 * Emptying the field keeps the stored secret – only "Clear" removes it.
 */
export function SecretInput({
  value,
  onChange,
  disabled,
  placeholder,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
}) {
  const stored = value === SECRET_MASK;
  // Remembered while the user types over the stored secret; reset by "Clear", set again by discard/save.
  const [hasStored, setHasStored] = useState(stored);
  const [cleared, setCleared] = useState(false);
  if (stored && !hasStored) {
    setHasStored(true);
    setCleared(false);
  }
  return (
    <div className="flex gap-2">
      <Input
        id={id}
        type="password"
        autoComplete="new-password"
        disabled={disabled}
        value={stored ? '' : value}
        placeholder={
          stored ? t('Stored – leave empty to keep the current value') : cleared ? t('Removed when you save') : placeholder
        }
        onChange={(e) => onChange(e.target.value === '' && hasStored ? SECRET_MASK : e.target.value)}
      />
      {hasStored && !disabled && (
        <Button
          variant="ghost"
          title={t('Remove the stored value')}
          onClick={() => {
            setHasStored(false);
            setCleared(true);
            onChange('');
          }}
        >
          {t('Clear')}
        </Button>
      )}
    </div>
  );
}

function bind(draft: Config, set: Setter, locked: Locked, path: string) {
  return {
    value: (getIn(draft, path) as string | number | undefined) ?? '',
    onChange: (e: { target: { value: string } }) => set(path, e.target.value),
    disabled: Boolean(locked[path]),
  };
}

function bindNumber(draft: Config, set: Setter, locked: Locked, path: string) {
  return { value: Number(getIn(draft, path) ?? 0), onChange: (v: number) => set(path, v), disabled: Boolean(locked[path]) };
}

export function FormGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid gap-5 sm:grid-cols-2', className)}>{children}</div>;
}

// ------------------------------------------------------------------ Paperless connection

export function ConnectionSection({ draft, set, locked, apiBase }: SectionProps & { apiBase: ApiBase }) {
  const test = useTest();
  return (
    <div className="space-y-5">
      <FormGrid>
        <Field
          label={t('Paperless-ngx URL')}
          locked={locked['paperless.url']}
          hint={t('Address Paperless-AI uses to reach Paperless-ngx, e.g. http://paperless:8000 (without /api).')}
        >
          <Input placeholder="http://paperless-ngx:8000" {...bind(draft, set, locked, 'paperless.url')} />
        </Field>
        <Field
          label={t('API token')}
          locked={locked['paperless.token']}
          hint={t('Paperless → profile menu → “My Profile” → API Auth Token.')}
        >
          <SecretInput
            value={draft.paperless.token}
            onChange={(v) => set('paperless.token', v)}
            disabled={Boolean(locked['paperless.token'])}
            placeholder={t('Token of the Paperless user')}
          />
        </Field>
        <Field
          label={t('Public URL (optional)')}
          locked={locked['paperless.publicUrl']}
          hint={t('Used for links that open in your browser, if it differs from the URL above.')}
        >
          <Input placeholder="https://paperless.example.com" {...bind(draft, set, locked, 'paperless.publicUrl')} />
        </Field>
      </FormGrid>
      <div>
        <Button
          icon={<Plug className="size-4" />}
          loading={test.busy}
          onClick={() =>
            test.run(() =>
              post<ConnectionTestResult>(`/api/${apiBase}/test-paperless`, {
                url: draft.paperless.url,
                token: draft.paperless.token,
              }),
            )
          }
        >
          {t('Test connection')}
        </Button>
        <TestResult result={test.result} />
      </div>
    </div>
  );
}

export function modelOf(_ai: Config['ai']): string { return 'Nimi'; }

export function AiSection({ draft, set, locked }: SectionProps & { apiBase: ApiBase }) {
  return <div className="space-y-4"><p>{t('Choose your text generation model in Model settings above the archive.')}</p><FormGrid>
<Field
            label={t('Context window (tokens)')}
            locked={locked['ai.tokenLimit']}
            hint={t('Long documents are truncated to fit.')}
          >
            <NumberInput min={1024} {...bindNumber(draft, set, locked, 'ai.tokenLimit')} />
          </Field>
          <Field label={t('Answer tokens')} locked={locked['ai.responseTokens']} hint={t("Reserved for the model's answer.")}>
            <NumberInput min={100} {...bindNumber(draft, set, locked, 'ai.responseTokens')} />
          </Field>
          <Field label={t('Temperature')} locked={locked['ai.temperature']} hint={t('Low values = consistent results.')}>
            <NumberInput min={0} max={2} step={0.1} {...bindNumber(draft, set, locked, 'ai.temperature')} />
          </Field>
          <Field label={t('Timeout (seconds)')} locked={locked['ai.timeoutSeconds']}>
            <NumberInput min={10} {...bindNumber(draft, set, locked, 'ai.timeoutSeconds')} />
          </Field>
        </FormGrid></div>;
}

// ------------------------------------------------------------------ processing

const SCAN_PRESETS = [
  { label: t('Every 5 minutes'), value: '*/5 * * * *' },
  { label: t('Every 15 minutes'), value: '*/15 * * * *' },
  { label: t('Every 30 minutes'), value: '*/30 * * * *' },
  { label: t('Hourly'), value: '0 * * * *' },
  { label: t('Daily at 02:00'), value: '0 2 * * *' },
];

export function ProcessingSection({ draft, set, locked, tagSuggestions = [] }: SectionProps & { tagSuggestions?: string[] }) {
  const p = draft.processing;
  return (
    <div className="space-y-6">
      <Switch
        label={t('Process new documents automatically')}
        checked={p.automatic}
        locked={locked['processing.automatic']}
        onChange={(v) => set('processing.automatic', v)}
      />
      <FormGrid>
        <Field
          label={t('Scan interval (cron)')}
          locked={locked['processing.scanInterval']}
          hint={t(
            'Five-field cron expression in server time, e.g. */30 * * * * = every 30 minutes, 0 * * * * = at every full hour.',
          )}
        >
          <div className="flex gap-2">
            <Input className="font-mono" {...bind(draft, set, locked, 'processing.scanInterval')} />
            <Select
              className="w-44 shrink-0"
              value=""
              disabled={Boolean(locked['processing.scanInterval'])}
              onChange={(e) => e.target.value && set('processing.scanInterval', e.target.value)}
              aria-label={t('Presets')}
            >
              <option value="">{t('Presets…')}</option>
              {SCAN_PRESETS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <Field
          label={t('Parallel analyses')}
          locked={locked['processing.concurrency']}
          hint={t('Use 1 for local models; cloud APIs can handle 2–4.')}
        >
          <NumberInput min={1} max={8} {...bindNumber(draft, set, locked, 'processing.concurrency')} />
        </Field>
      </FormGrid>

      <div className="space-y-4 rounded-xl border border-border p-4">
        <Switch
          label={t('Only process documents with specific tags')}
          checked={p.onlyTagged}
          locked={locked['processing.onlyTagged']}
          onChange={(v) => set('processing.onlyTagged', v)}
        />
        {p.onlyTagged && (
          <div className="space-y-4 pl-0 sm:pl-1">
            <Field
              label={t('Trigger tags')}
              locked={locked['processing.tags']}
              hint={t('Documents with at least one of these tags are processed.')}
            >
              <TagInput
                value={p.tags}
                onChange={(v) => set('processing.tags', v)}
                suggestions={tagSuggestions}
                placeholder={t('e.g. pre-process')}
                disabled={Boolean(locked['processing.tags'])}
              />
            </Field>
            <Switch
              label={t('Remove trigger tags after processing')}
              description={t('Re-adding a trigger tag later processes the document again.')}
              checked={p.removeTriggerTags}
              locked={locked['processing.removeTriggerTags']}
              onChange={(v) => set('processing.removeTriggerTags', v)}
            />
          </div>
        )}
        {!p.onlyTagged && (
          <Alert tone="warn">
            {t('All documents of your archive will be analyzed. With large archives and paid APIs this can be expensive.')}
          </Alert>
        )}
        <Field
          label={t('Exclude tags')}
          locked={locked['processing.excludeTags']}
          hint={t(
            'Documents with any of these tags are never processed automatically (scan or Paperless workflow), even if they match the filters above. Manual review and the OCR page still work.',
          )}
        >
          <TagInput
            value={p.excludeTags}
            onChange={(v) => set('processing.excludeTags', v)}
            suggestions={tagSuggestions}
            placeholder={t('e.g. do-not-ai')}
            disabled={Boolean(locked['processing.excludeTags'])}
          />
        </Field>
      </div>

      <div className="space-y-4 rounded-xl border border-border p-4">
        <Switch
          label={t('Mark processed documents with a tag')}
          checked={p.addProcessedTag}
          locked={locked['processing.addProcessedTag']}
          onChange={(v) => set('processing.addProcessedTag', v)}
        />
        {p.addProcessedTag && (
          <Field label={t('Tag name')} locked={locked['processing.processedTagName']}>
            <Input className="max-w-sm" {...bind(draft, set, locked, 'processing.processedTagName')} />
          </Field>
        )}
      </div>

      <FormGrid>
        <Field label={t('Retries for failed documents')} locked={locked['processing.maxAttempts']}>
          <NumberInput min={1} max={20} {...bindNumber(draft, set, locked, 'processing.maxAttempts')} />
        </Field>
      </FormGrid>
    </div>
  );
}

// ------------------------------------------------------------------ functions & restrictions

const FUNCTIONS: { key: keyof Config['processing']['functions']; label: string; description: string }[] = [
  { key: 'title', label: t('Title'), description: t('Generate a meaningful title') },
  { key: 'tags', label: t('Tags'), description: t('Assign thematic tags (existing tags are kept)') },
  { key: 'correspondent', label: t('Correspondent'), description: t('Detect the sender') },
  { key: 'documentType', label: t('Document type'), description: t('Classify the document') },
  { key: 'documentDate', label: t('Document date'), description: t('Extract the date of the document') },
  { key: 'customFields', label: t('Custom fields'), description: t('Fill the custom fields configured below') },
  {
    key: 'events',
    label: t('Appointments & deadlines'),
    description: t('Find due dates, appointments and deadlines for the calendar (iCal subscription)'),
  },
];

export function FunctionsSection({ draft, set, locked }: SectionProps) {
  const p = draft.processing;
  return (
    <div className="space-y-6">
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {FUNCTIONS.map((f) => (
          <Switch
            key={f.key}
            label={f.label}
            description={f.description}
            checked={p.functions[f.key]}
            locked={locked[`processing.functions.${f.key}`]}
            onChange={(v) => set(`processing.functions.${f.key}`, v)}
          />
        ))}
      </div>
      <div className="grid gap-x-8 gap-y-4 border-t border-border pt-5 sm:grid-cols-2">
        <Switch
          label={t('Overwrite existing correspondents')}
          description={t("Off: the AI only fills in empty correspondents and keeps the ones set by you or Paperless' matching.")}
          checked={p.overwriteCorrespondent}
          locked={locked['processing.overwriteCorrespondent']}
          onChange={(v) => set('processing.overwriteCorrespondent', v)}
        />
        <Switch
          label={t('Share created tags, correspondents and types')}
          description={t(
            'New objects get no owner, so every Paperless user can see and use them. Off: they belong to the API user.',
          )}
          checked={p.shareCreatedObjects}
          locked={locked['processing.shareCreatedObjects']}
          onChange={(v) => set('processing.shareCreatedObjects', v)}
        />
      </div>
      <div className="border-t border-border pt-5">
        <h3 className="mb-4 flex items-center gap-1.5 text-sm font-semibold text-fg">
          {t('Restrict the AI to existing values')}
          <HelpTip>{t('The AI only uses values that already exist in Paperless instead of creating new ones.')}</HelpTip>
        </h3>
        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-3">
          <Switch
            label={t('Tags')}
            checked={p.restrict.tags}
            locked={locked['processing.restrict.tags']}
            onChange={(v) => set('processing.restrict.tags', v)}
          />
          <Switch
            label={t('Correspondents')}
            checked={p.restrict.correspondents}
            locked={locked['processing.restrict.correspondents']}
            onChange={(v) => set('processing.restrict.correspondents', v)}
          />
          <Switch
            label={t('Document types')}
            checked={p.restrict.documentTypes}
            locked={locked['processing.restrict.documentTypes']}
            onChange={(v) => set('processing.restrict.documentTypes', v)}
          />
        </div>
      </div>
      <div className="border-t border-border pt-5">
        <Switch
          label={t('Send existing tags, correspondents and document types to the AI')}
          description={t('Helps the AI to reuse existing values. Increases the prompt size for large archives.')}
          checked={p.useExistingData}
          locked={locked['processing.useExistingData']}
          onChange={(v) => set('processing.useExistingData', v)}
        />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ prompt

export function PromptSection({
  draft,
  set,
  locked,
  defaultPrompt,
  tagSuggestions = [],
}: SectionProps & { defaultPrompt: string; tagSuggestions?: string[] }) {
  const p = draft.processing;
  const fromWizard = p.promptWizard.used && p.systemPrompt.trim() === buildWizardPrompt(p.promptWizard).trim();
  const ruleCount = p.promptRules.filter((r) => r.enabled).length;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft/40 p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Wand2 className="size-4 text-accent" /> {t('Prompt wizard')}
            {fromWizard ? (
              <Badge tone="success">{t('in use')}</Badge>
            ) : p.promptWizard.used ? (
              <Badge tone="warn">{t('edited by hand')}</Badge>
            ) : null}
          </div>
        </div>
        <Link href="/prompt-wizard" className={buttonClass({ variant: 'primary', size: 'sm' })}>
          <Wand2 className="size-3.5" />
          {p.promptWizard.used ? t('Open wizard') : t('Start wizard')}
        </Link>
      </div>
      {p.promptRules.some((r) => r.enabled) && (
        <Alert tone="info">
          {ruleCount === 1
            ? t(
                '{n} prompt rule analyse matching documents with other prompts and settings – the system prompt applies to all other documents.',
                { n: ruleCount },
              )
            : t(
                '{n} prompt rules analyse matching documents with other prompts and settings – the system prompt applies to all other documents.',
                { n: ruleCount },
              )}{' '}
          <Link href="/prompts" className="font-medium underline">
            {t('Prompt library')}
          </Link>
        </Alert>
      )}
      <Field
        label={t('System prompt')}
        locked={locked['processing.systemPrompt']}
        hint={
          <>
            {t(
              'Describe how documents should be analyzed. The required JSON output format is appended automatically. Placeholders:',
            )}{' '}
            <code className="kbd">%RESTRICTED_TAGS%</code> <code className="kbd">%RESTRICTED_CORRESPONDENTS%</code>{' '}
            <code className="kbd">%RESTRICTED_DOCUMENT_TYPES%</code> <code className="kbd">%CUSTOMFIELDS%</code>
          </>
        }
      >
        <Textarea
          rows={16}
          className={cn('font-mono text-[0.8rem]', p.usePromptTags && 'opacity-50')}
          value={p.systemPrompt}
          disabled={Boolean(locked['processing.systemPrompt']) || p.usePromptTags}
          onChange={(e) => set('processing.systemPrompt', e.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          icon={<Wand2 className="size-3.5" />}
          disabled={p.usePromptTags}
          onClick={() => {
            set('processing.systemPrompt', defaultPrompt);
            // The wizard's language rule belongs to the wizard prompt.
            set('processing.promptWizard.used', false);
          }}
        >
          {t('Use default prompt')}
        </Button>
      </div>
      <div className="space-y-4 rounded-xl border border-border p-4">
        <Switch
          label={t('Only use a fixed list of tags')}
          description={t('Replaces the system prompt with a prompt that only assigns tags from this list.')}
          checked={p.usePromptTags}
          locked={locked['processing.usePromptTags']}
          onChange={(v) => set('processing.usePromptTags', v)}
        />
        {p.usePromptTags && (
          <Field label={t('Allowed tags')} locked={locked['processing.promptTags']}>
            <TagInput
              value={p.promptTags}
              onChange={(v) => set('processing.promptTags', v)}
              suggestions={tagSuggestions}
              disabled={Boolean(locked['processing.promptTags'])}
            />
          </Field>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ custom fields

const FIELD_TYPES: { value: Config['processing']['customFields'][number]['type']; label: string }[] = [
  { value: 'string', label: t('Text') },
  { value: 'longtext', label: t('Long text') },
  { value: 'select', label: t('Select|field type') },
  { value: 'integer', label: t('Integer') },
  { value: 'float', label: t('Number') },
  { value: 'monetary', label: t('Monetary') },
  { value: 'date', label: t('Date') },
  { value: 'boolean', label: t('Yes / No') },
  { value: 'url', label: t('URL') },
];
const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'AUD', 'CAD', 'CNY', 'INR', 'NZD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK'];

export function CustomFieldsSection({ draft, set, locked }: SectionProps) {
  const fields = draft.processing.customFields;
  const disabled = Boolean(locked['processing.customFields']);
  const update = (next: typeof fields) => set('processing.customFields', next);
  const move = (i: number, d: number) => {
    const next = [...fields];
    const [item] = next.splice(i, 1);
    next.splice(i + d, 0, item);
    update(next);
  };
  return (
    <div className="space-y-4">
      {locked['processing.customFields'] && (
        <Badge tone="warn">{t('Set by {name}', { name: locked['processing.customFields'] })}</Badge>
      )}
      {!fields.length && (
        <p className="text-sm text-muted">
          {t('No custom fields configured. Add fields the AI should fill (e.g. invoice amount, invoice number, due date).')}
        </p>
      )}
      <div className="space-y-3">
        {fields.map((f, i) => (
          <div
            key={i}
            className="grid items-end gap-3 rounded-xl border border-border p-3 sm:grid-cols-[1.2fr_0.8fr_0.6fr_2fr_auto]"
          >
            <Field label={t('Name')}>
              <Input
                value={f.name}
                disabled={disabled}
                onChange={(e) => update(fields.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                placeholder={t('Invoice amount')}
              />
            </Field>
            <Field label={t('Type')}>
              <Select
                value={f.type}
                disabled={disabled}
                onChange={(e) => update(fields.map((x, j) => (j === i ? { ...x, type: e.target.value as typeof f.type } : x)))}
              >
                {FIELD_TYPES.map((ft) => (
                  <option key={ft.value} value={ft.value}>
                    {ft.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Currency')}>
              <Select
                value={f.currency ?? ''}
                disabled={disabled || f.type !== 'monetary'}
                onChange={(e) => update(fields.map((x, j) => (j === i ? { ...x, currency: e.target.value || undefined } : x)))}
              >
                <option value="">–</option>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Hint for the AI (optional)')}>
              <Input
                value={f.description}
                disabled={disabled}
                onChange={(e) => update(fields.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
                placeholder={t('Total amount incl. VAT')}
              />
            </Field>
            <div className="flex gap-1 pb-0.5">
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled || i === 0}
                onClick={() => move(i, -1)}
                aria-label={t('Move up')}
              >
                <ArrowUp className="size-3.5" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled || i === fields.length - 1}
                onClick={() => move(i, 1)}
                aria-label={t('Move down')}
              >
                <ArrowDown className="size-3.5" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={() => update(fields.filter((_, j) => j !== i))}
                aria-label={t('Remove')}
              >
                <Trash2 className="size-3.5 text-danger" />
              </Button>
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Button
          icon={<Plus className="size-4" />}
          disabled={disabled}
          onClick={() => update([...fields, { name: '', type: 'string', description: '' }])}
        >
          {t('Add custom field')}
        </Button>
        <HelpTip>
          {t(
            'Fields that do not exist in Paperless yet are created when you save. Select fields must exist in Paperless – the AI picks one of their options.',
          )}
        </HelpTip>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ external API

export function ExternalApiSection({ draft, set, locked }: SectionProps) {
  const e = draft.externalApi;
  const test = useTest();
  const [preview, setPreview] = useState<string | null>(null);
  return (
    <div className="space-y-5">
      <Switch
        label={t('Add data from an external API to the prompt')}
        checked={e.enabled}
        locked={locked['externalApi.enabled']}
        onChange={(v) => set('externalApi.enabled', v)}
      />
      {e.enabled && (
        <>
          <FormGrid className="sm:grid-cols-[1fr_8rem_9rem]">
            <Field label={t('URL')} locked={locked['externalApi.url']}>
              <Input placeholder="https://api.example.com/customers" {...bind(draft, set, locked, 'externalApi.url')} />
            </Field>
            <Field label={t('Method')} locked={locked['externalApi.method']}>
              <Select {...bind(draft, set, locked, 'externalApi.method')}>
                <option>GET</option>
                <option>POST</option>
                <option>PUT</option>
              </Select>
            </Field>
            <Field label={t('Timeout (ms)')} locked={locked['externalApi.timeoutMs']}>
              <NumberInput min={100} {...bindNumber(draft, set, locked, 'externalApi.timeoutMs')} />
            </Field>
          </FormGrid>
          <FormGrid>
            <Field label={t('Headers (JSON)')} locked={locked['externalApi.headers']}>
              <Textarea
                rows={4}
                className="font-mono text-xs"
                {...bind(draft, set, locked, 'externalApi.headers')}
                placeholder='{"Authorization": "Bearer …"}'
              />
            </Field>
            <Field label={t('Body (JSON, POST/PUT only)')} locked={locked['externalApi.body']}>
              <Textarea rows={4} className="font-mono text-xs" {...bind(draft, set, locked, 'externalApi.body')} />
            </Field>
          </FormGrid>
          <Field
            label={t('Transformation (optional)')}
            locked={locked['externalApi.transform']}
            hint={t(
              'JavaScript receiving the response as `data`, e.g. `return data.items.map(i => i.name)`. It runs in a sandbox (QuickJS): it sees only the response – no files, network or server – within 2 s and 64 MB.',
            )}
          >
            <Textarea
              rows={4}
              className="font-mono text-xs"
              {...bind(draft, set, locked, 'externalApi.transform')}
              placeholder="return data;"
            />
          </Field>
          <div>
            <Button
              icon={<Plug className="size-4" />}
              loading={test.busy}
              onClick={() =>
                test.run(async () => {
                  const res = await post<ConnectionTestResult>('/api/settings/test-external-api', { externalApi: e });
                  setPreview((res.details?.preview as string) ?? null);
                  return res;
                })
              }
            >
              {t('Test request')}
            </Button>
            <TestResult result={test.result} />
            {preview && test.result?.ok && (
              <pre className="mt-3 max-h-64 overflow-auto rounded-lg bg-surface-2 p-3 text-xs">{preview}</pre>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ RAG

/**
 * Prompts in front of questions and passages when embedding. Shows what "automatic" means for the
 * chosen model, and offers to switch an older index to the prompts its model expects.
 */
function EmbeddingPromptFields({ draft, set, locked }: SectionProps) {
  const r = draft.rag;
  const model = r.embeddingModel || DEFAULT_EMBEDDING_MODELS[r.embeddingProvider] || '';
  const auto = autoEmbeddingPrompts(r.embeddingProvider, model);
  const status = useAsync((signal) => get<RagStatus>('/api/rag/status', signal), []);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const upgrade = status.data?.embeddingPrompts.upgrade;
  // Only for the saved model – a changed model is embedded again anyway.
  const saved =
    status.data && status.data.embeddingProvider === r.embeddingProvider && status.data.embeddingModel === (model || null);
  const switchOn = async () => {
    setSwitching(true);
    setSwitchError(null);
    try {
      await post('/api/rag/embedding-prompts');
      await status.reload();
    } catch (err) {
      setSwitchError(errorMessage(err));
    } finally {
      setSwitching(false);
    }
  };
  return (
    <div className="space-y-3">
      <FormGrid>
        <Field
          label={t('Prompt for questions')}
          help={tr(
            'Some embedding models expect a prompt in front of the text. In a prompt, {query} stands for the question, {text} for the passage and {title} for the document title. Example EmbeddingGemma: {queryExample} and {documentExample}. Changing a prompt embeds all documents again.',
            {
              query: <code className="font-mono">{'{query}'}</code>,
              text: <code className="font-mono">{'{text}'}</code>,
              title: <code className="font-mono">{'{title}'}</code>,
              queryExample: <code className="font-mono">task: search result | query: {'{query}'}</code>,
              documentExample: <code className="font-mono">title: none | text: {'{text}'}</code>,
            },
          )}
          locked={locked['rag.queryPrompt']}
          hint={
            auto.query
              ? t('Empty: automatic (shown) for this model.')
              : t('Empty: no prompt – this model gets none automatically.')
          }
        >
          <Input
            placeholder={auto.query ? promptTemplate(auto.query, '{query}') : '{query}'}
            spellCheck={false}
            {...bind(draft, set, locked, 'rag.queryPrompt')}
          />
        </Field>
        <Field
          label={t('Prompt for documents')}
          locked={locked['rag.documentPrompt']}
          hint={
            auto.document
              ? t('Empty: automatic (shown) for this model.')
              : t('Empty: no prompt – this model gets none automatically.')
          }
        >
          <Input
            placeholder={auto.document ? promptTemplate(auto.document, '{text}') : '{text}'}
            spellCheck={false}
            {...bind(draft, set, locked, 'rag.documentPrompt')}
          />
        </Field>
      </FormGrid>

      {saved && upgrade && (
        <Alert tone="accent">
          <div className="space-y-2">
            <p>
              {tr(
                'Your index was built without the prompts this model works better with ({prompts}). Switching to them embeds all documents again; until that is done, the search finds fewer documents by meaning.',
                {
                  prompts: (
                    <>
                      <code className="font-mono">{promptTemplate(upgrade.query, '{query}')}</code>
                      {upgrade.document && (
                        <>
                          {' '}
                          / <code className="font-mono">{promptTemplate(upgrade.document, '{text}')}</code>
                        </>
                      )}
                    </>
                  ),
                },
              )}
            </p>
            {switchError && <p className="text-danger">{switchError}</p>}
            <Button size="sm" loading={switching} onClick={switchOn}>
              {t('Use the prompts and re-embed')}
            </Button>
          </div>
        </Alert>
      )}
    </div>
  );
}

export function RagSection({ draft, set, locked }: SectionProps & { localEmbeddings: boolean }) {
  const r = draft.rag;
  return (
    <div className="space-y-6">
      <Switch
        label={t('Enable “Ask your archive”')}
        checked={r.enabled}
        locked={locked['rag.enabled']}
        onChange={(v) => set('rag.enabled', v)}
      />
      {r.enabled && (
        <>
          <Switch label={t('Semantic search')} checked={r.embeddingProvider !== 'none'}
            onChange={enabled => set('rag.embeddingProvider', enabled ? 'nimi' : 'none')} />
          {r.embeddingProvider !== 'none' && <EmbeddingPromptFields draft={draft} set={set} locked={locked} />}
          <FormGrid className="lg:grid-cols-3">
            <Field
              label={t('Documents per answer')}
              locked={locked['rag.topK']}
              hint={t('How many documents are given to the AI.')}
            >
              <NumberInput min={2} max={40} {...bindNumber(draft, set, locked, 'rag.topK')} />
            </Field>
            <Field
              label={t('Context budget (tokens)')}
              locked={locked['rag.contextTokens']}
              hint={t('Maximum size of the document excerpts.')}
            >
              <NumberInput min={1000} {...bindNumber(draft, set, locked, 'rag.contextTokens')} />
            </Field>
            <div className="flex items-end pb-2">
              <Switch
                label={t('Keep index up to date automatically')}
                checked={r.autoSync}
                locked={locked['rag.autoSync']}
                onChange={(v) => set('rag.autoSync', v)}
              />
            </div>
          </FormGrid>
          <Switch
            label={t('Smart search terms')}
            description={t(
              'One short additional AI request per question extracts keywords, synonyms and translations (e.g. “rental agreement” → “Mietvertrag”). Noticeably better results; turn off for very slow local models.',
            )}
            checked={r.queryExpansion}
            locked={locked['rag.queryExpansion']}
            onChange={(v) => set('rag.queryExpansion', v)}
          />
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ OCR

const OCR_MODE_OPTIONS: { value: Config['ocr']['mode']; label: string; hint: string }[] = [
  {
    value: 'poor',
    label: t('Automatic – no text or poor text'),
    hint: t('Recommended. Before the AI analysis, documents without text or with garbled text are read with OCR.'),
  },
  {
    value: 'missing',
    label: t('Automatic – only documents without text'),
    hint: t('Only documents for which Paperless has (almost) no text are read before the AI analysis.'),
  },
  {
    value: 'always',
    label: t('Automatic – every document'),
    hint: t('Every document is read with OCR before the AI analysis. Best text, but costs time for every document.'),
  },
  {
    value: 'manual',
    label: t('Manual'),
    hint: t('OCR only runs when you start it on the OCR page (or via the API). The documents are analyzed by the AI afterwards.'),
  },
];

/** How to use the OCR API server: Paperless-ngx (remote OCR engine "azureai") and other apps. */
function OcrApiSetup() {
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const createKey = async () => {
    setBusy(true);
    setError(null);
    try {
      setKey((await post<{ key: string }>('/api/me/api-keys', { name: 'OCR API', scopes: ['ocr'] })).key);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const origin = window.location.origin;
  const shownKey = key ?? t('<API key with the permission "OCR API">');
  const paperless = [
    'PAPERLESS_REMOTE_OCR_ENGINE=azureai',
    `PAPERLESS_REMOTE_OCR_ENDPOINT=${origin}`,
    `PAPERLESS_REMOTE_OCR_API_KEY=${shownKey}`,
  ].join('\n');
  const curl = `curl -H "x-api-key: ${shownKey}" -F file=@scan.pdf "${origin}/api/ocr/read?format=pdf" -o scan-searchable.pdf`;
  return (
    <div className="space-y-3 rounded-xl border border-border p-4 text-sm">
      <div className="font-medium">Paperless-ngx</div>
      <p className="text-muted">
        {tr(
          'Add these lines to the environment of Paperless-ngx (e.g. its {file}) and restart it: it then sends the scans and photos it consumes here instead of reading them with Tesseract. The endpoint is the address at which Paperless-ngx reaches Paperless-AI – in the same Docker network for example {url}.',
          { file: <code className="kbd">docker-compose.yml</code>, url: <code className="kbd">http://paperless-ai:3000</code> },
        )}
      </p>
      <CopySnippet text={paperless} />
      <p className="text-xs text-muted">
        {t(
          'Digital PDFs keep their own text and are not sent. While Paperless-AI cannot be reached, Paperless-ngx cannot consume scans – it stops with an error instead of storing a document without text.',
        )}
      </p>
      <div className="pt-1 font-medium">{t('Other apps')}</div>
      <p className="text-muted">
        {tr(
          'Send a file to {endpoint} and get its text back ({json} with the lines and where they are, {text}, or {pdf} for the searchable PDF). Apps that support Azure AI Document Intelligence use the address of Paperless-AI as their endpoint (model {model}).',
          {
            endpoint: <code className="kbd">POST /api/ocr/read</code>,
            json: <code className="kbd">format=json</code>,
            text: <code className="kbd">text</code>,
            pdf: <code className="kbd">pdf</code>,
            model: <code className="kbd">prebuilt-read</code>,
          },
        )}
      </p>
      <CopySnippet text={curl} />
      {error && <Alert tone="danger">{error}</Alert>}
      {key ? (
        <p className="text-xs text-muted">
          {t(
            'The key is shown only now – copy the lines. It can only have files read, nothing else; revoke it under Settings → API keys.',
          )}
        </p>
      ) : (
        <Button size="sm" icon={<KeyRound className="size-3.5" />} onClick={createKey} disabled={busy}>
          {t('Create the API key')}
        </Button>
      )}
      <p className="text-xs text-muted">
        {t('Save the settings first. Files are read one after the other; Max. pages per document applies.')}
      </p>
    </div>
  );
}

export function OcrSection({
  draft,
  set,
  locked,
  available,
}: SectionProps & { available: boolean; cudaAvailable: boolean }) {
  const o = draft.ocr;
  const visionTest = useTest();
  const sampleText = visionTest.result?.details?.text;
  const mode = OCR_MODE_OPTIONS.find((m) => m.value === o.mode) ?? OCR_MODE_OPTIONS[0];
  // The model really used (PP-OCRv6 falls back to v5 for languages it cannot read).
  const builtin = draft.archive.mode === 'builtin';
  return (
    <div className="space-y-6">
      {!available && (
        <Alert tone="danger" title={t('OCR is not available')}>
          {t('Image and PDF decoding are unavailable.')}
        </Alert>
      )}
      <Switch
        label={t('Enable OCR')}
        checked={o.enabled}
        locked={locked['ocr.enabled']}
        onChange={(v) => set('ocr.enabled', v)}
      />
      {o.enabled && (
        <>
          <Field label={t('Engine')}><Select {...bind(draft,set,locked,'ocr.engine')}>
            <option value="paddle">{t('Nimi document OCR · word positions')}</option><option value="vision">{t('Nimi vision model · transcription')}</option>
          </Select></Field>
          {o.engine === 'vision' && (
            <>
              <FormGrid>
                <Field label={t('Instruction')} locked={locked['ocr.vision.prompt']}>
                  <Input {...bind(draft, set, locked, 'ocr.vision.prompt')} />
                </Field>
                <Field label={t('Temperature')} locked={locked['ocr.vision.temperature']} hint={t('0 reads most exactly.')}>
                  <NumberInput min={0} max={2} step={0.1} {...bindNumber(draft, set, locked, 'ocr.vision.temperature')} />
                </Field>
                <Field
                  label={t('Max. page size (px)')}
                  locked={locked['ocr.vision.maxSide']}
                  hint={t('Longest side of a page image. Smaller needs less GPU memory.')}
                >
                  <NumberInput min={512} max={7000} {...bindNumber(draft, set, locked, 'ocr.vision.maxSide')} />
                </Field>
              </FormGrid>
              <div>
                <Button
                  size="sm"
                  disabled={visionTest.busy}
                  onClick={() => visionTest.run(async () => {
                    const result = await post<ConnectionTestResult & { text?: string }>('/api/settings/test-ocr-vision', {
                      vision: o.vision,
                      quality: o.quality,
                    });
                    return { ...result, details: { text: result.text } };
                  })}
                >
                  {t('Test with a sample page')}
                </Button>
                <TestResult result={visionTest.result} />
                {typeof sampleText === 'string' && sampleText && (
                  <pre className="mt-3 max-h-64 overflow-auto rounded-lg bg-surface-2 p-3 text-xs">{sampleText}</pre>
                )}
              </div>
            </>
          )}
          <Field label={t('When should OCR run?')} locked={locked['ocr.mode']} hint={mode.hint}>
            <Select {...bind(draft, set, locked, 'ocr.mode')}>
              {OCR_MODE_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          {/* The built-in archive always keeps the better OCR text (with undo) – the switch would do nothing there. */}
          {!builtin && (
            <Switch
              label={t('Save the OCR text in Paperless')}
              description={t(
                'Replaces the document text in Paperless with the OCR result when it scores better than the existing text – the Paperless full-text search improves too. The previous text is kept and can be restored on the OCR page.',
              )}
              checked={o.writeBack}
              locked={locked['ocr.writeBack']}
              onChange={(v) => set('ocr.writeBack', v)}
            />
          )}
          <Switch
            label={t('Make searchable PDFs')}
            description={
              builtin
                ? undefined
                : t(
                    'Lays the OCR text into the PDF as an invisible text layer, exactly where it was read, and uploads it to Paperless-ngx as a new version of the document (needs a Paperless-ngx with document versions). Paperless-ngx then shows that PDF, searchable and selectable, and takes its text; the original stays as the first version.',
                  )
            }
            checked={o.searchablePdf && o.engine !== 'vision'}
            disabled={o.engine === 'vision'}
            locked={locked['ocr.searchablePdf']}
            onChange={(v) => set('ocr.searchablePdf', v)}
          />
        </>
      )}
      <Switch
        label={t('OCR API server')}
        description={t(
          'Other applications send files here and get the text and a searchable PDF back – Paperless-ngx as its remote OCR engine, or any app through a simple API. Works on its own, whatever the archive and the setting above: the models load with the first file and are unloaded as set below.',
        )}
        checked={o.apiServer}
        locked={locked['ocr.apiServer']}
        onChange={(v) => set('ocr.apiServer', v)}
      />
      {o.apiServer && <OcrApiSetup />}
      {(o.enabled || o.apiServer) && <FormGrid>
        <Field label={t('Quality')}><Select {...bind(draft,set,locked,'ocr.quality')}>
          {Object.entries(OCR_QUALITY_NAME).map(([v,label])=><option key={v} value={v}>{label}</option>)}
        </Select></Field>
        <Field label={t('Max. pages per document')}><NumberInput min={0} {...bindNumber(draft,set,locked,'ocr.maxPages')}/></Field>
        <Field label={t('OCR languages')} hint={t('Enter language codes from the configured OCR model, separated by spaces.')}>
          <Input defaultValue={o.recognitionLanguages.join(' ')} onBlur={e=>set('ocr.recognitionLanguages',e.target.value.trim().split(/\s+/))}/>
        </Field>
        <Field label={t('Text quality threshold')}><NumberInput min={0} max={100} {...bindNumber(draft,set,locked,'ocr.poorBelow')}/></Field>
      </FormGrid>}
    </div>
  );
}

export function SignInSection({ draft, set, locked, linked }: SectionProps & { linked: boolean }) {
  const a = draft.auth;
  const o = a.oidc;
  const [test, setTest] = useState<(ConnectionTestResult & { callbackUrl?: string }) | null>(null);
  const [testing, setTesting] = useState(false);
  // Without a public address the server derives it from the request (behind a proxy from its
  // X-Forwarded-* headers): show exactly what the sign-in will use, not what the browser sees.
  const [server, setServer] = useState<{ callbackUrl: string; postLogoutUrl: string } | null>(null);
  useEffect(() => {
    if (!o.enabled) return;
    get<{ callbackUrl: string; postLogoutUrl: string }>('/api/settings/oidc-urls')
      .then(setServer)
      .catch(() => setServer(null));
  }, [o.enabled]);
  const configured = a.publicUrl.replace(/\/+$/, '');
  const callbackUrl = configured
    ? `${configured}/api/auth/oidc/callback`
    : (server?.callbackUrl ?? `${window.location.origin}/api/auth/oidc/callback`);
  const logoutUrl = configured ? `${configured}/login` : (server?.postLogoutUrl ?? `${window.location.origin}/login`);
  // The server sees another address than the browser (a proxy without X-Forwarded-Proto/-Host).
  const mismatch =
    !configured && server && new URL(server.callbackUrl).origin !== window.location.origin
      ? new URL(server.callbackUrl).origin
      : null;
  const lockedOidc = (key: keyof typeof o) => locked[`auth.oidc.${key}`];
  const runTest = async () => {
    setTesting(true);
    try {
      setTest(
        await post<ConnectionTestResult>('/api/settings/test-oidc', {
          issuer: o.issuer,
          clientId: o.clientId,
          clientSecret: o.clientSecret,
        }),
      );
    } catch (err) {
      setTest({ ok: false, message: errorMessage(err) });
    } finally {
      setTesting(false);
    }
  };
  return (
    <div className="space-y-6">
      <Switch
        label={t('Single sign-on (OpenID Connect)')}
        description={t('Sign in with Authentik, Keycloak, Authelia, Zitadel, Pocket ID or any other OpenID Connect provider.')}
        checked={o.enabled}
        locked={lockedOidc('enabled')}
        onChange={(v) => set('auth.oidc.enabled', v)}
      />
      {o.enabled && (
        <>
          <FormGrid>
            <Field
              label={t('Issuer URL')}
              locked={lockedOidc('issuer')}
              hint={t(
                'e.g. https://auth.example.com/application/o/paperless-ai/ (Authentik) or https://sso.example.com/realms/home (Keycloak)',
              )}
            >
              <Input placeholder="https://auth.example.com/…" {...bind(draft, set, locked, 'auth.oidc.issuer')} />
            </Field>
            <Field
              label={t('Public address of Paperless-AI')}
              locked={locked['auth.publicUrl']}
              hint={t('As your browser opens it. Empty: the address of the current request.')}
            >
              <Input placeholder={window.location.origin} {...bind(draft, set, locked, 'auth.publicUrl')} />
            </Field>
            <Field label={t('Client ID')} locked={lockedOidc('clientId')}>
              <Input {...bind(draft, set, locked, 'auth.oidc.clientId')} />
            </Field>
            <Field label={t('Client secret')} locked={lockedOidc('clientSecret')} hint={t('Empty for a public client.')}>
              <SecretInput
                value={o.clientSecret}
                onChange={(v) => set('auth.oidc.clientSecret', v)}
                disabled={Boolean(lockedOidc('clientSecret'))}
              />
            </Field>
          </FormGrid>
          <div className="rounded-xl border border-border bg-surface-2 p-3 text-sm">
            <div className="text-xs text-muted">{t('Redirect URI to register at the provider')}</div>
            <code className="mt-1 block font-mono text-[13px] break-all" aria-label={t('Redirect URI')}>
              {callbackUrl}
            </code>
            <div className="mt-2 text-xs text-muted">
              {tr('Post-logout redirect URI (if the provider asks for one): {url}', {
                url: <code className="font-mono">{logoutUrl}</code>,
              })}
            </div>
          </div>
          {mismatch && (
            <Alert tone="warn">
              {tr(
                'Paperless-AI sees itself as {server}, your browser opens {browser} – the sign-in would come back to the wrong address. Enter the public address above (or {env}), or let the reverse proxy send X-Forwarded-Proto and X-Forwarded-Host.',
                {
                  server: <code className="font-mono">{mismatch}</code>,
                  browser: <code className="font-mono">{window.location.origin}</code>,
                  env: <code className="font-mono">PAPERLESS_AI_URL</code>,
                },
              )}
            </Alert>
          )}
          <div>
            <Button size="sm" icon={<Plug className="size-3.5" />} loading={testing} disabled={!o.issuer} onClick={runTest}>
              {t('Test provider')}
            </Button>
            <TestResult result={test} />
          </div>
          <FormGrid>
            <Field label={t('Button label')} locked={lockedOidc('buttonLabel')}>
              <Input {...bind(draft, set, locked, 'auth.oidc.buttonLabel')} />
            </Field>
            <Field
              label={t('Scopes')}
              locked={lockedOidc('scopes')}
              hint={t('Add “groups” if your provider needs it for the groups claim.')}
            >
              <Input {...bind(draft, set, locked, 'auth.oidc.scopes')} />
            </Field>
            <Field
              label={t('User name claim')}
              locked={lockedOidc('usernameClaim')}
              hint={t('For new accounts; falls back to email, name and sub.')}
            >
              <Input {...bind(draft, set, locked, 'auth.oidc.usernameClaim')} />
            </Field>
            <Field label={t('Groups claim')} locked={lockedOidc('groupsClaim')}>
              <Input {...bind(draft, set, locked, 'auth.oidc.groupsClaim')} />
            </Field>
          </FormGrid>
          <Field
            label={t('Allowed groups')}
            locked={lockedOidc('allowedGroups')}
            hint={t('Only members of one of these groups may sign in. Empty: everyone your provider lets through.')}
          >
            <TagInput
              value={o.allowedGroups}
              onChange={(v) => set('auth.oidc.allowedGroups', v)}
              placeholder={t('e.g. paperless-admins')}
              disabled={Boolean(lockedOidc('allowedGroups'))}
            />
          </Field>
          {!o.allowedGroups.length && (
            <Alert tone="warn">
              {t(
                'Without allowed groups, everyone your provider lets through for this application can sign in – and every Paperless-AI account can change all settings. Restrict access at the provider (e.g. application bindings in Authentik) or name allowed groups here.',
              )}
            </Alert>
          )}
          <FormGrid>
            <Switch
              label={t('Create accounts automatically')}
              description={t('On the first sign-in. Off: only accounts linked in Settings → Account can sign in.')}
              checked={o.autoCreate}
              locked={lockedOidc('autoCreate')}
              onChange={(v) => set('auth.oidc.autoCreate', v)}
            />
            <Switch
              label={t('Sign out at the provider too')}
              description={t('Signing out of Paperless-AI also ends the session at the provider (if it supports it).')}
              checked={o.providerLogout}
              locked={lockedOidc('providerLogout')}
              onChange={(v) => set('auth.oidc.providerLogout', v)}
            />
          </FormGrid>
        </>
      )}
      <div className="border-t border-border pt-5">
        <Switch
          label={t('Sign in with user name and password')}
          description={
            o.enabled
              ? linked
                ? t('Off: only single sign-on. Two-factor authentication applies to the password login only.')
                : t(
                    'To switch it off, link your account with single sign-on first (Settings → Account) – otherwise you could not sign in any more.',
                  )
              : t('Can be switched off once single sign-on is set up.')
          }
          checked={a.passwordLogin}
          locked={locked['auth.passwordLogin']}
          onChange={(v) => set('auth.passwordLogin', v)}
        />
      </div>
    </div>
  );
}
