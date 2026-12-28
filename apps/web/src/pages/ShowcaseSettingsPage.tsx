import type { CoupleSettingsDto } from '@nos/shared';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Globe,
  ImagePlus,
  Info,
  Trash2,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiFetch, apiUploadImage } from '../lib/api';

interface SavedShowcaseSnapshot {
  publicCoverMediaId: string | null;
  publicSubtitle: string;
  regionCity: string;
}

export function ShowcaseSettingsPage() {
  const [publicCoverMediaId, setPublicCoverMediaId] = useState<string | null>(
    null,
  );
  const [publicCoverUrl, setPublicCoverUrl] = useState<string | null>(null);
  const [publicSubtitle, setPublicSubtitle] = useState('');
  const [regionCity, setRegionCity] = useState('');
  const [savedSnapshot, setSavedSnapshot] =
    useState<SavedShowcaseSnapshot | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const coverInputRef = useRef<HTMLInputElement | null>(null);

  const hasUnsavedCover =
    savedSnapshot !== null &&
    publicCoverMediaId !== savedSnapshot.publicCoverMediaId;

  const hasUnsavedChanges =
    savedSnapshot !== null &&
    (hasUnsavedCover ||
      publicSubtitle.trim() !== savedSnapshot.publicSubtitle.trim() ||
      regionCity.trim() !== savedSnapshot.regionCity.trim());

  const loadSettings = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const data = await apiFetch<CoupleSettingsDto>('/api/settings');
      const subtitle = data.publicSubtitle ?? '';
      const city = data.regionCity ?? '';
      setPublicCoverMediaId(data.publicCoverMediaId);
      setPublicCoverUrl(data.publicCoverUrl);
      setPublicSubtitle(subtitle);
      setRegionCity(city);
      setSavedSnapshot({
        publicCoverMediaId: data.publicCoverMediaId,
        publicSubtitle: subtitle,
        regionCity: city,
      });
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar as configurações da vitrine.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  async function handleUploadCover(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setSaveError(null);
    setSavedNotice(false);
    setUploadingCover(true);
    try {
      const uploaded = await apiUploadImage(file, 'public_cover');
      setPublicCoverMediaId(uploaded.id);
      setPublicCoverUrl(uploaded.url);
    } catch (err) {
      setSaveError(
        err instanceof ApiError
          ? err.message
          : 'Falha ao enviar a foto de capa pública.',
      );
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null);
    setSavedNotice(false);
    setSaving(true);
    try {
      const updated = await apiFetch<CoupleSettingsDto>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          publicCoverMediaId,
          publicSubtitle: publicSubtitle.trim() || null,
          regionCity: regionCity.trim() || null,
        }),
      });
      const subtitle = updated.publicSubtitle ?? '';
      const city = updated.regionCity ?? '';
      setPublicCoverMediaId(updated.publicCoverMediaId);
      setPublicCoverUrl(updated.publicCoverUrl);
      setPublicSubtitle(subtitle);
      setRegionCity(city);
      setSavedSnapshot({
        publicCoverMediaId: updated.publicCoverMediaId,
        publicSubtitle: subtitle,
        regionCity: city,
      });
      setSavedNotice(true);
    } catch (err) {
      setSaveError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar as configurações agora.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <Link
          to="/app/hub"
          className="inline-flex min-h-[44px] w-fit items-center gap-1.5 rounded-[12px] px-2 -ml-2 text-[14px] font-medium text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-surface)] hover:text-[var(--nos-ink-primary)]"
        >
          <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>Voltar ao Hub</span>
        </Link>

        <div className="flex flex-col gap-1">
          <p className="m-0 text-[12px] font-medium tracking-[0.04em] text-[var(--nos-blue-text)] uppercase">
            Vitrine pública
          </p>
          <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
            Capa e Vitrine Pública
          </h1>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            Defina a capa dedicada e o subtítulo exibidos em / sem expor
            avatares privados ou status de presença.
          </p>
        </div>
      </header>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-4 py-3 text-[14px] leading-[1.45] text-[var(--nos-ink-primary)]"
        >
          <span className="flex items-center gap-2.5">
            <AlertCircle
              size={18}
              strokeWidth={1.75}
              aria-hidden="true"
              className="shrink-0 text-[var(--nos-ink-primary)]"
            />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadSettings()}
            className="nos-btn-secondary px-3 text-[13px]"
          >
            Tentar novamente
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="nos-card p-6 text-[14px] text-[var(--nos-ink-secondary)]">
          Carregando configurações da vitrine...
        </div>
      ) : loadError ? null : (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="flex flex-col gap-5"
        >
          <section
            aria-label="Foto de capa pública"
            className="nos-card flex flex-col gap-4 p-5"
          >
            <div className="flex flex-col gap-1">
              <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
                Foto de capa dedicada
              </h2>
              <p className="m-0 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                Enviada exclusivamente para a vitrine pública. Os metadados
                EXIF/GPS são removidos automaticamente no servidor.
              </p>
            </div>

            <div className="overflow-hidden rounded-[16px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)]">
              {publicCoverUrl ? (
                <img
                  src={publicCoverUrl}
                  alt="Prévia da capa pública"
                  className="block h-52 w-full object-cover sm:h-64"
                />
              ) : (
                <div className="flex h-44 flex-col items-center justify-center gap-3 px-4 text-center">
                  <div className="flex items-center gap-2.5 text-[13px] font-medium text-[var(--nos-ink-secondary)]">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] font-display text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                      T
                    </span>
                    <span className="font-display text-[18px] font-semibold text-[var(--nos-pink-text)]">
                      +
                    </span>
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] font-display text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                      N
                    </span>
                  </div>
                  <span className="text-[13px] text-[var(--nos-ink-secondary)]">
                    Usando capa tipográfica padrão
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handleUploadCover(e)}
                className="sr-only"
                aria-label="Enviar foto de capa pública"
              />
              <button
                type="button"
                disabled={uploadingCover}
                onClick={() => coverInputRef.current?.click()}
                className="nos-btn-secondary"
              >
                <ImagePlus size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {uploadingCover
                    ? 'Enviando...'
                    : publicCoverUrl
                      ? 'Trocar capa'
                      : 'Enviar capa'}
                </span>
              </button>

              {publicCoverUrl ? (
                <button
                  type="button"
                  disabled={uploadingCover}
                  onClick={() => {
                    setPublicCoverMediaId(null);
                    setPublicCoverUrl(null);
                    setSavedNotice(false);
                  }}
                  className="nos-btn-secondary"
                >
                  <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Remover capa</span>
                </button>
              ) : null}
            </div>

            {hasUnsavedCover ? (
              <p className="m-0 text-[12px] font-medium leading-[1.4] text-[var(--nos-blue-text)]">
                Alteração na capa ainda não publicada — toque em Salvar
                configurações abaixo.
              </p>
            ) : null}
          </section>

          <section
            aria-label="Textos e região"
            className="nos-card flex flex-col gap-4 p-5"
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="showcase-subtitle"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Subtítulo da vitrine
              </label>
              <textarea
                id="showcase-subtitle"
                rows={3}
                maxLength={160}
                value={publicSubtitle}
                onChange={(e) => {
                  setPublicSubtitle(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder="Ex: Nossa história, em capítulos calmos."
                className="nos-input min-h-[88px] resize-y"
              />
              <span className="tabular-nums-nos text-right text-[12px] text-[var(--nos-ink-secondary)]">
                {publicSubtitle.length} / 160
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="showcase-region"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Cidade / região
              </label>
              <input
                id="showcase-region"
                type="text"
                maxLength={100}
                value={regionCity}
                onChange={(e) => {
                  setRegionCity(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder="Ex: São Paulo, SP"
                className="nos-input"
              />
            </div>

            {saveError ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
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

            {hasUnsavedChanges ? (
              <div
                role="status"
                aria-live="polite"
                className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(56,189,248,0.32)] bg-[var(--nos-blue-soft)] px-3.5 py-2.5 text-[13px] font-medium leading-[1.45] text-[var(--nos-blue-text)]"
              >
                <Info
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
                <span>
                  Alterações pendentes — toque em Salvar configurações para
                  publicar na vitrine.
                </span>
              </div>
            ) : null}

            {savedNotice && !hasUnsavedChanges ? (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 rounded-[12px] bg-[var(--nos-green-soft)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--nos-green-text)]"
              >
                <CheckCircle2
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="shrink-0"
                />
                <span>Configurações da vitrine salvas.</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
              <Link
                to="/"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-2 text-[13px] font-medium text-[var(--nos-blue-text)] hover:underline"
              >
                <Globe size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>Ver vitrine pública</span>
              </Link>

              <button
                type="submit"
                disabled={saving || uploadingCover}
                className="nos-btn-primary w-full sm:w-auto"
              >
                {saving ? 'Salvando...' : 'Salvar configurações'}
              </button>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
