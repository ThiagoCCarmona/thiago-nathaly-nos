import {
  isSafeHttpUrl,
  type BudgetTier,
  type CoupleUsername,
  type GeminiIdeaSuggestionDto,
  type GroundingSource,
  type IdeaCategory,
  type IdeaDto,
} from '@nos/shared';
import {
  AlertCircle,
  Check,
  ExternalLink,
  Lock,
  MapPin,
  Sparkles,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiFetch } from '../lib/api';

interface GenerateIdeasResponse {
  category: IdeaCategory;
  suggestions: GeminiIdeaSuggestionDto[];
  groundingSources: GroundingSource[];
  regionCityUsed: string | null;
}

interface IdeasGeneratorPanelProps {
  initialCategory: IdeaCategory;
  currentUsername: CoupleUsername | null;
  onClose: () => void;
  onIdeaSaved: (created: IdeaDto) => void;
}

function defaultPartnerUsername(
  currentUsername: CoupleUsername | null,
): CoupleUsername {
  if (currentUsername === 'nathaly') return 'thiago';
  return 'nathaly';
}

function deduplicateSafeSources(
  sources: readonly GroundingSource[],
): GroundingSource[] {
  const seen = new Set<string>();
  const out: GroundingSource[] = [];
  for (const src of sources) {
    if (!isSafeHttpUrl(src.url) || seen.has(src.url)) continue;
    seen.add(src.url);
    out.push(src);
  }
  return out;
}

export function IdeasGeneratorPanel({
  initialCategory,
  currentUsername,
  onClose,
  onIdeaSaved,
}: IdeasGeneratorPanelProps) {
  const [category, setCategory] = useState<IdeaCategory>(initialCategory);
  const [cuisine, setCuisine] = useState('');
  const [mood, setMood] = useState('');
  const [setting, setSetting] = useState('');
  const [style, setStyle] = useState('');
  const [occasion, setOccasion] = useState('');
  const [budgetTier, setBudgetTier] = useState<BudgetTier | ''>('');
  const [targetUsername, setTargetUsername] = useState<CoupleUsername>(() =>
    defaultPartnerUsername(currentUsername),
  );
  const [generatedTargetUsername, setGeneratedTargetUsername] =
    useState<CoupleUsername>(() => defaultPartnerUsername(currentUsername));

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<{
    message: string;
    status: number | null;
  } | null>(null);
  const [result, setResult] = useState<GenerateIdeasResponse | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKeys, setSavedKeys] = useState<Record<string, 'secret' | 'list'>>(
    {},
  );
  const [saveError, setSaveError] = useState<string | null>(null);

  async function handleGenerate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaveError(null);
    setGenerating(true);

    const payload: Record<string, string> = { category };
    if (budgetTier) payload.budgetTier = budgetTier;
    if (occasion.trim()) payload.occasion = occasion.trim();

    if (category === 'food' && cuisine.trim()) {
      payload.cuisine = cuisine.trim();
    }
    if (category === 'date') {
      if (mood.trim()) payload.mood = mood.trim();
      if (setting.trim()) payload.setting = setting.trim();
    }
    const requestTargetUsername = targetUsername;
    if (category === 'gift') {
      payload.targetUsername = requestTargetUsername;
      if (style.trim()) payload.style = style.trim();
    }

    try {
      const data = await apiFetch<GenerateIdeasResponse>('/api/ideas/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setGeneratedTargetUsername(requestTargetUsername);
      setResult(data);
      setSavedKeys({});
    } catch (err) {
      setError({
        message:
          err instanceof ApiError
            ? err.message
            : 'Não foi possível gerar sugestões agora.',
        status: err instanceof ApiError ? err.status : null,
      });
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveSuggestion(
    suggestion: GeminiIdeaSuggestionDto,
    idx: number,
    isSecret: boolean,
  ) {
    const key = `${result?.category ?? category}-${idx}-${suggestion.title}`;
    setSaveError(null);
    setSavingKey(key);

    const safeUrl =
      suggestion.url && isSafeHttpUrl(suggestion.url) ? suggestion.url : null;
    const safeMapsUrl =
      suggestion.mapsUrl && isSafeHttpUrl(suggestion.mapsUrl)
        ? suggestion.mapsUrl
        : null;
    const effectiveCategory = result?.category ?? category;
    const urlToSave =
      effectiveCategory === 'food' ? (safeMapsUrl ?? safeUrl) : safeUrl;

    try {
      const created = await apiFetch<IdeaDto>('/api/ideas', {
        method: 'POST',
        body: JSON.stringify({
          category: effectiveCategory,
          title: suggestion.title,
          notes: suggestion.notes,
          neighborhood: suggestion.neighborhood,
          budgetTier: suggestion.budgetTier,
          tags: suggestion.tags,
          url: urlToSave,
          isSecret: effectiveCategory === 'gift' ? isSecret : false,
          targetUsername:
            effectiveCategory === 'gift' ? generatedTargetUsername : null,
          source: 'gemini',
        }),
      });
      setSavedKeys((prev) => ({
        ...prev,
        [key]: isSecret && effectiveCategory === 'gift' ? 'secret' : 'list',
      }));
      onIdeaSaved(created);
    } catch (err) {
      setSaveError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar a sugestão.',
      );
    } finally {
      setSavingKey(null);
    }
  }

  const sharedSources = result
    ? deduplicateSafeSources(result.groundingSources)
    : [];
  const showsRegionHint =
    error !== null &&
    error.status === 400 &&
    /cidade|regi[aã]o/i.test(error.message);

  return (
    <section
      aria-label="Gerador Gemini"
      className="nos-card flex flex-col gap-4 border-[rgba(56,189,248,0.28)] bg-[var(--nos-elevated)] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-medium tracking-[0.04em] text-[var(--nos-blue-text)] uppercase">
            <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Gemini</span>
          </div>
          <h3 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
            {category === 'food'
              ? 'Lugares reais na região'
              : category === 'date'
                ? 'Dates conceituais'
                : 'Sugestões de presentes'}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar gerador Gemini"
          className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-surface)] hover:text-[var(--nos-ink-primary)]"
        >
          <X size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <div
        role="group"
        aria-label="Tipo de sugestão"
        className="inline-flex w-full rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-1 sm:w-fit"
      >
        {(
          [
            { value: 'food', label: 'Lugares' },
            { value: 'date', label: 'Dates' },
            { value: 'gift', label: 'Presentes' },
          ] as const
        ).map((opt) => (
          <button
            key={opt.value}
            type="button"
            aria-pressed={category === opt.value}
            onClick={() => {
              setCategory(opt.value);
              setError(null);
            }}
            className={[
              'min-h-[44px] flex-1 rounded-[9px] px-3 text-[13px] font-medium transition-colors motion-reduce:transition-none sm:flex-none',
              category === opt.value
                ? 'bg-[var(--nos-elevated)] text-[var(--nos-blue-text)]'
                : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
            ].join(' ')}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => void handleGenerate(e)}
        className="flex flex-col gap-3"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {category === 'food' ? (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="gen-cuisine"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Culinária
              </label>
              <input
                id="gen-cuisine"
                type="text"
                maxLength={80}
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value)}
                placeholder="Ex: Italiana, japonesa, café..."
                className="nos-input"
              />
            </div>
          ) : null}

          {category === 'date' ? (
            <>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="gen-mood"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Clima / vibe
                </label>
                <input
                  id="gen-mood"
                  type="text"
                  maxLength={80}
                  value={mood}
                  onChange={(e) => setMood(e.target.value)}
                  placeholder="Ex: Calmo, criativo, romântico..."
                  className="nos-input"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="gen-setting"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Ambiente
                </label>
                <input
                  id="gen-setting"
                  type="text"
                  maxLength={80}
                  value={setting}
                  onChange={(e) => setSetting(e.target.value)}
                  placeholder="Ex: Em casa, ar livre, noturno..."
                  className="nos-input"
                />
              </div>
            </>
          ) : null}

          {category === 'gift' ? (
            <>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="gen-target"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Para quem?
                </label>
                <select
                  id="gen-target"
                  value={targetUsername}
                  onChange={(e) =>
                    setTargetUsername(e.target.value as CoupleUsername)
                  }
                  className="nos-input"
                >
                  <option value="nathaly">Nathaly</option>
                  <option value="thiago">Thiago</option>
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="gen-style"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Estilo / interesse
                </label>
                <input
                  id="gen-style"
                  type="text"
                  maxLength={80}
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                  placeholder="Ex: Leitura, música, skincare..."
                  className="nos-input"
                />
              </div>
            </>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="gen-occasion"
              className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
            >
              Ocasião
            </label>
            <input
              id="gen-occasion"
              type="text"
              maxLength={80}
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
              placeholder="Ex: Sexta à noite, aniversário..."
              className="nos-input"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="gen-budget"
              className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
            >
              Orçamento
            </label>
            <select
              id="gen-budget"
              value={budgetTier}
              onChange={(e) => setBudgetTier(e.target.value as BudgetTier | '')}
              className="nos-input"
            >
              <option value="">Qualquer orçamento</option>
              <option value="$">$ — Econômico</option>
              <option value="$$">$$ — Moderado</option>
              <option value="$$$">$$$ — Especial</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {category === 'gift' ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--nos-ink-secondary)]">
              <Lock size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Ideias secretas nunca entram no prompt da IA.</span>
            </span>
          ) : (
            <span className="text-[12px] text-[var(--nos-ink-secondary)]">
              {category === 'food'
                ? 'Usa a cidade/região configurada na Vitrine.'
                : 'Usa nossas ideias salvas para evitar repetições.'}
            </span>
          )}

          <button
            type="submit"
            disabled={generating}
            className="nos-btn-primary"
          >
            <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
            <span>{generating ? 'Gerando...' : 'Gerar sugestões'}</span>
          </button>
        </div>
      </form>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-surface)] px-3.5 py-2.5 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
        >
          <span className="flex items-start gap-2">
            <AlertCircle
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
            />
            <span>{error.message}</span>
          </span>
          {showsRegionHint ? (
            <Link
              to="/app/hub/vitrine"
              className="nos-btn-secondary px-3 text-[12px] no-underline"
            >
              Configurar cidade/região
            </Link>
          ) : null}
        </div>
      ) : null}

      {saveError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-surface)] px-3.5 py-2.5 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
        >
          <AlertCircle
            size={16}
            strokeWidth={1.75}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
          />
          <span>{saveError}</span>
        </div>
      ) : null}

      {result ? (
        <div className="flex flex-col gap-3 border-t border-[var(--nos-border-subtle)] pt-3">
          {result.regionCityUsed ? (
            <p className="m-0 inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--nos-blue-text)]">
              <MapPin size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Sugestões em {result.regionCityUsed}</span>
            </p>
          ) : null}

          {result.suggestions.length === 0 ? (
            <p className="m-0 text-[14px] text-[var(--nos-ink-secondary)]">
              Nenhuma sugestão encontrada para esses critérios.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {result.suggestions.map((suggestion, idx) => {
                const key = `${result.category}-${idx}-${suggestion.title}`;
                const savedState = savedKeys[key];
                const isSaving = savingKey === key;
                const safeUrl =
                  suggestion.url && isSafeHttpUrl(suggestion.url)
                    ? suggestion.url
                    : null;
                const safeMapsUrl =
                  suggestion.mapsUrl && isSafeHttpUrl(suggestion.mapsUrl)
                    ? suggestion.mapsUrl
                    : null;
                const safeSiteUrl =
                  safeUrl && safeUrl !== safeMapsUrl ? safeUrl : null;
                const safeSources = deduplicateSafeSources(
                  suggestion.sources,
                ).filter(
                  (src) => src.url !== safeMapsUrl && src.url !== safeSiteUrl,
                );

                return (
                  <article
                    key={key}
                    className="flex flex-col gap-2.5 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h4 className="font-display m-0 text-[16px] font-semibold leading-[1.3] text-[var(--nos-ink-primary)]">
                        {suggestion.title}
                      </h4>
                      <div className="flex items-center gap-2">
                        {suggestion.budgetTier ? (
                          <span className="tabular-nums-nos rounded-full bg-[var(--nos-blue-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--nos-blue-text)]">
                            {suggestion.budgetTier}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {suggestion.notes ? (
                      <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
                        {suggestion.notes}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--nos-blue-text)]">
                      {suggestion.neighborhood ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin
                            size={13}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>{suggestion.neighborhood}</span>
                        </span>
                      ) : null}
                      {suggestion.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2 py-0.5 text-[11px] text-[var(--nos-ink-secondary)]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>

                    {safeMapsUrl || safeSiteUrl || safeSources.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-3">
                        {safeMapsUrl ? (
                          <a
                            href={safeMapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center gap-1.5 text-[12px] font-semibold text-[var(--nos-pink-text)] hover:underline"
                          >
                            <MapPin
                              size={13}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>Abrir no Google Maps</span>
                            <ExternalLink
                              size={12}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </a>
                        ) : null}
                        {safeSiteUrl ? (
                          <a
                            href={safeSiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center gap-1 text-[12px] font-medium text-[var(--nos-blue-text)] hover:underline"
                          >
                            <ExternalLink
                              size={13}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>Abrir site</span>
                          </a>
                        ) : null}
                        {safeSources.map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center gap-1 text-[12px] font-medium text-[var(--nos-blue-text)] hover:underline"
                          >
                            <ExternalLink
                              size={13}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>{src.title}</span>
                          </a>
                        ))}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--nos-border-subtle)] pt-2.5">
                      {result.category === 'gift' ? (
                        <>
                          <button
                            type="button"
                            disabled={isSaving || Boolean(savedState)}
                            onClick={() =>
                              void handleSaveSuggestion(
                                suggestion,
                                idx,
                                savedState === 'list' ? false : true,
                              )
                            }
                            className="nos-btn-primary text-[13px]"
                          >
                            {savedState === 'secret' ? (
                              <>
                                <Check
                                  size={15}
                                  strokeWidth={2}
                                  aria-hidden="true"
                                />
                                <span>Salvo no Modo Secreto</span>
                              </>
                            ) : savedState === 'list' ? (
                              <>
                                <Check
                                  size={15}
                                  strokeWidth={2}
                                  aria-hidden="true"
                                />
                                <span>Salvo na lista</span>
                              </>
                            ) : (
                              <>
                                <Lock
                                  size={15}
                                  strokeWidth={2}
                                  aria-hidden="true"
                                />
                                <span>Salvar no Modo Secreto</span>
                              </>
                            )}
                          </button>
                          {!savedState ? (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() =>
                                void handleSaveSuggestion(
                                  suggestion,
                                  idx,
                                  false,
                                )
                              }
                              className="nos-btn-secondary text-[13px]"
                            >
                              <span>Salvar na lista</span>
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isSaving || Boolean(savedState)}
                          onClick={() =>
                            void handleSaveSuggestion(suggestion, idx, false)
                          }
                          className="nos-btn-primary text-[13px]"
                        >
                          {savedState ? (
                            <>
                              <Check
                                size={15}
                                strokeWidth={2}
                                aria-hidden="true"
                              />
                              <span>Salvo</span>
                            </>
                          ) : (
                            <span>Salvar na lista</span>
                          )}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {sharedSources.length > 0 ? (
            <div className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3.5 py-2.5">
              <span className="text-[11px] font-medium tracking-[0.04em] text-[var(--nos-ink-secondary)] uppercase">
                Fontes verificadas
              </span>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {sharedSources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1 text-[12px] font-medium text-[var(--nos-blue-text)] hover:underline"
                  >
                    <ExternalLink
                      size={12}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>{src.title}</span>
                  </a>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
