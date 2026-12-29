import {
  GoogleGenAI,
  type Content,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';
import {
  buildGoogleMapsSearchUrl,
  geminiIdeaSuggestionSchema,
  groundingSourceSchema,
  isGoogleMapsUrl,
  isSafeHttpUrl,
  sacTriageResponseSchema,
  type BudgetTier,
  type GeminiIdeaSuggestionDto,
  type GroundingSource,
  type SacCategory,
  type SacReplyTone,
  type SacSeverity,
  type SacTriageResponseDto,
  type SacTriageTurn,
} from '@nos/shared';
import { z } from 'zod';
import type { AppEnv } from '../config/env.js';

const DEFAULT_TIMEOUT_MS = 25_000;
const MAX_PROMPT_TITLES = 50;
const MAX_PROMPT_TAGS = 40;
const MAX_TAGS_PER_SUGGESTION = 8;
const MAX_TAG_LENGTH = 40;
const MAX_TITLE_LENGTH = 120;
const MAX_NOTES_LENGTH = 2000;
const MAX_NEIGHBORHOOD_LENGTH = 100;
const MAX_SOURCE_TITLE_LENGTH = 200;

const sacReplyDraftsPayloadSchema = z.object({
  drafts: z.array(z.string().trim().min(1).max(4000)).min(2).max(3),
});

const rawSuggestionsEnvelopeSchema = z.object({
  suggestions: z.array(z.unknown()),
});

const budgetTierValues = new Set<string>(['$', '$$', '$$$']);

const SAC_TONE_INSTRUCTIONS: Record<SacReplyTone, string> = {
  formal_meme:
    'Tom corporativo ultraformal estilo ouvidoria oficial com humor leve e respeitoso (ex.: "Prezada parte reclamante", "protocolo em análise", "plano de ação corretivo"), sem sarcasmo ofensivo.',
  carinhosa:
    'Tom acolhedor, afetuoso e sincero de parceiro(a) que ouve com carinho e busca resolver junto.',
  desculpas_pratico:
    'Tom objetivo, assumindo responsabilidade com pedido de desculpas claro e propondo passos práticos imediatos.',
};

/** Raised when Gemini is called without a configured `GEMINI_API_KEY`. */
export class GeminiConfigError extends Error {
  readonly statusCode = 503;

  constructor(
    message = 'A inteligência artificial (Gemini) não está configurada neste servidor.',
  ) {
    super(message);
    this.name = 'GeminiConfigError';
  }
}

/** Raised when Gemini fails, times out, or returns unparseable/invalid output. */
export class GeminiUnavailableError extends Error {
  readonly statusCode = 503;

  constructor(
    message = 'Não foi possível consultar a IA agora. Tente novamente em instantes.',
  ) {
    super(message);
    this.name = 'GeminiUnavailableError';
  }
}

export type GeminiGenerateContentFn = (
  params: GenerateContentParameters,
) => Promise<Pick<GenerateContentResponse, 'text' | 'candidates'>>;

export interface GeminiServiceOptions {
  env: Pick<AppEnv, 'GEMINI_API_KEY' | 'GEMINI_MODEL'>;
  generateContentFn?: GeminiGenerateContentFn;
  timeoutMs?: number;
}

export interface GeminiFoodSuggestionsInput {
  regionCity: string;
  existingTitles: string[];
  existingTags: string[];
  cuisine?: string;
  budgetTier?: BudgetTier;
  occasion?: string;
}

export interface GeminiFoodSuggestionsResult {
  suggestions: GeminiIdeaSuggestionDto[];
  groundingSources: GroundingSource[];
}

export interface GeminiDateSuggestionsInput {
  existingTitles: string[];
  existingTags: string[];
  mood?: string;
  budgetTier?: BudgetTier;
  setting?: string;
  occasion?: string;
}

export interface GeminiGiftSuggestionsInput {
  targetDisplayName: string;
  targetWishlistTitles: string[];
  sharedLikesTags: string[];
  occasion?: string;
  budgetTier?: BudgetTier;
  style?: string;
}

export interface GeminiSacTriageInput {
  complainantDisplayName: string;
  respondentDisplayName: string;
  turns: SacTriageTurn[];
  todayIsoDate: string;
}

export interface GeminiSacReplyDraftsInput {
  respondentDisplayName: string;
  complainantDisplayName: string;
  ticket: {
    protocolCode: string;
    category: SacCategory;
    severity: SacSeverity;
    summary: string;
    details: string;
    expectedResolution: string;
  };
  tone: SacReplyTone;
}

export interface GeminiService {
  isConfigured(): boolean;
  generateFoodSuggestions(
    input: GeminiFoodSuggestionsInput,
  ): Promise<GeminiFoodSuggestionsResult>;
  generateDateSuggestions(
    input: GeminiDateSuggestionsInput,
  ): Promise<GeminiIdeaSuggestionDto[]>;
  generateGiftSuggestions(
    input: GeminiGiftSuggestionsInput,
  ): Promise<GeminiIdeaSuggestionDto[]>;
  runSacTriageTurn(input: GeminiSacTriageInput): Promise<SacTriageResponseDto>;
  generateSacReplyDrafts(input: GeminiSacReplyDraftsInput): Promise<string[]>;
}

function boundStringList(items: readonly string[], maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed.slice(0, 120));
    if (out.length >= maxItems) break;
  }
  return out;
}

function extractResponseText(
  response: Pick<GenerateContentResponse, 'text' | 'candidates'>,
): string {
  if (typeof response.text === 'string' && response.text.trim().length > 0) {
    return response.text;
  }
  const parts = response.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('');
}

function extractJsonString(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function parseModelJson(rawText: string): unknown {
  if (!rawText.trim()) {
    throw new GeminiUnavailableError();
  }
  const jsonText = extractJsonString(rawText);
  try {
    return JSON.parse(jsonText);
  } catch {
    throw new GeminiUnavailableError();
  }
}

function sanitizeNullableString(
  value: unknown,
  maxLength: number,
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function deriveTitleFromUrl(url: string): string {
  try {
    return new URL(url).hostname.slice(0, MAX_SOURCE_TITLE_LENGTH) || 'Fonte';
  } catch {
    return 'Fonte';
  }
}

function sanitizeUrlOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048 || !isSafeHttpUrl(trimmed)) {
    return null;
  }
  return trimmed;
}

function sanitizeSources(rawSources: unknown): GroundingSource[] {
  if (!Array.isArray(rawSources)) return [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const item of rawSources) {
    if (!item || typeof item !== 'object') continue;
    const record = item as { title?: unknown; url?: unknown };
    const safeUrl = sanitizeUrlOrNull(record.url);
    if (!safeUrl || seen.has(safeUrl)) continue;
    const rawTitle = sanitizeNullableString(
      record.title,
      MAX_SOURCE_TITLE_LENGTH,
    );
    const parsed = groundingSourceSchema.safeParse({
      title: rawTitle ?? deriveTitleFromUrl(safeUrl),
      url: safeUrl,
    });
    if (parsed.success) {
      seen.add(parsed.data.url);
      sources.push(parsed.data);
    }
  }
  return sources;
}

function sanitizeTags(rawTags: unknown): string[] {
  if (!Array.isArray(rawTags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawTags) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, MAX_TAG_LENGTH);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= MAX_TAGS_PER_SUGGESTION) break;
  }
  return out;
}

function parseSuggestions(rawText: string): GeminiIdeaSuggestionDto[] {
  const json = parseModelJson(rawText);
  const envelope = rawSuggestionsEnvelopeSchema.safeParse(json);
  if (!envelope.success) {
    throw new GeminiUnavailableError();
  }

  const results: GeminiIdeaSuggestionDto[] = [];
  for (const item of envelope.data.suggestions) {
    if (!item || typeof item !== 'object') {
      throw new GeminiUnavailableError();
    }
    const record = item as Record<string, unknown>;
    const rawTitle =
      typeof record.title === 'string'
        ? record.title.trim().slice(0, MAX_TITLE_LENGTH)
        : '';
    const rawBudget =
      typeof record.budgetTier === 'string' &&
      budgetTierValues.has(record.budgetTier.trim())
        ? record.budgetTier.trim()
        : null;

    const validated = geminiIdeaSuggestionSchema.safeParse({
      title: rawTitle,
      notes: sanitizeNullableString(record.notes, MAX_NOTES_LENGTH),
      neighborhood: sanitizeNullableString(
        record.neighborhood,
        MAX_NEIGHBORHOOD_LENGTH,
      ),
      budgetTier: rawBudget,
      tags: sanitizeTags(record.tags),
      url: sanitizeUrlOrNull(record.url),
      mapsUrl: sanitizeUrlOrNull(record.mapsUrl),
      sources: sanitizeSources(record.sources),
    });
    if (!validated.success) {
      throw new GeminiUnavailableError();
    }
    results.push(validated.data);
  }
  return results;
}

function normalizePlaceKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const GENERIC_MAPS_TOKENS = new Set(['mapa', 'maps', 'google', 'perfil']);

function findMatchingMapsUrl(
  suggestion: GeminiIdeaSuggestionDto,
  groundingSources: readonly GroundingSource[],
  regionCity: string,
): string {
  if (suggestion.mapsUrl && isGoogleMapsUrl(suggestion.mapsUrl)) {
    return suggestion.mapsUrl;
  }
  if (suggestion.url && isGoogleMapsUrl(suggestion.url)) {
    return suggestion.url;
  }
  const sourceMaps = suggestion.sources.find((src) => isGoogleMapsUrl(src.url));
  if (sourceMaps) {
    return sourceMaps.url;
  }

  const mapsSources = groundingSources.filter((src) => isGoogleMapsUrl(src.url));
  const titleKey = normalizePlaceKey(suggestion.title);
  if (titleKey.length >= 3 && mapsSources.length > 0) {
    const titleTokens = titleKey.split(' ').filter((tok) => tok.length >= 3);
    const matched = mapsSources.find((src) => {
      const srcKey = normalizePlaceKey(src.title);
      if (!srcKey) return false;
      if (srcKey.includes(titleKey) || titleKey.includes(srcKey)) {
        return true;
      }
      if (
        titleTokens.length >= 2 &&
        titleTokens.filter((tok) => srcKey.includes(tok)).length >=
          Math.ceil(titleTokens.length * 0.6)
      ) {
        return true;
      }
      const srcTokens = srcKey
        .split(' ')
        .filter((tok) => tok.length >= 4 && !GENERIC_MAPS_TOKENS.has(tok));
      return (
        srcTokens.length > 0 &&
        srcTokens.every((tok) => titleTokens.includes(tok))
      );
    });
    if (matched) {
      return matched.url;
    }
  }

  return buildGoogleMapsSearchUrl(
    suggestion.title,
    suggestion.neighborhood,
    regionCity,
  );
}

function extractGroundingSources(
  response: Pick<GenerateContentResponse, 'candidates'>,
): GroundingSource[] {
  const chunks =
    response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];

  for (const chunk of chunks) {
    const webUri = chunk.web?.uri;
    const mapsUri = chunk.maps?.uri;
    const candidates: Array<{ uri: string | undefined; title: string | undefined }> = [
      { uri: webUri, title: chunk.web?.title },
      { uri: mapsUri, title: chunk.maps?.title },
    ];

    for (const candidate of candidates) {
      const safeUrl = sanitizeUrlOrNull(candidate.uri);
      if (!safeUrl || seen.has(safeUrl)) continue;
      const title =
        sanitizeNullableString(candidate.title, MAX_SOURCE_TITLE_LENGTH) ??
        deriveTitleFromUrl(safeUrl);
      const parsed = groundingSourceSchema.safeParse({ title, url: safeUrl });
      if (parsed.success) {
        seen.add(parsed.data.url);
        sources.push(parsed.data);
      }
    }
  }
  return sources;
}

/**
 * Creates the Gemini AI service with strict error isolation, URL sanitization,
 * Google Search grounding strictly scoped to food suggestions, and an
 * injectable `generateContentFn` boundary for deterministic unit testing.
 */
export function createGeminiService(opts: GeminiServiceOptions): GeminiService {
  const apiKey = opts.env.GEMINI_API_KEY?.trim() || undefined;
  const model = opts.env.GEMINI_MODEL;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let client: GoogleGenAI | null = null;
  const getGenerateContentFn = (): GeminiGenerateContentFn => {
    if (opts.generateContentFn) {
      return opts.generateContentFn;
    }
    if (!client) {
      client = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: timeoutMs },
      });
    }
    const ai = client;
    return (params) => ai.models.generateContent(params);
  };

  const assertConfigured = (): void => {
    if (!apiKey) {
      throw new GeminiConfigError();
    }
  };

  const invokeModel = async (
    params: Omit<GenerateContentParameters, 'model'>,
  ): Promise<Pick<GenerateContentResponse, 'text' | 'candidates'>> => {
    assertConfigured();

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    try {
      const generateContent = getGenerateContentFn();
      return await generateContent({
        model,
        contents: params.contents,
        config: {
          ...params.config,
          abortSignal: controller.signal,
        },
      });
    } catch (err: unknown) {
      if (
        err instanceof GeminiConfigError ||
        err instanceof GeminiUnavailableError
      ) {
        throw err;
      }
      throw new GeminiUnavailableError();
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    isConfigured(): boolean {
      return Boolean(apiKey);
    },

    async generateFoodSuggestions(
      input: GeminiFoodSuggestionsInput,
    ): Promise<GeminiFoodSuggestionsResult> {
      const existingTitles = boundStringList(
        input.existingTitles,
        MAX_PROMPT_TITLES,
      );
      const existingTags = boundStringList(input.existingTags, MAX_PROMPT_TAGS);

      const promptLines = [
        `Sugira de 3 a 5 restaurantes ou lugares reais e atualmente abertos em "${input.regionCity.trim()}" para um casal.`,
        'Use o Google Maps para confirmar lugares reais e incluir o link oficial do perfil no Google Maps em "mapsUrl" e, quando existir, o site oficial em "url".',
        input.cuisine ? `Culinária desejada: ${input.cuisine.trim()}.` : '',
        input.budgetTier ? `Faixa de orçamento: ${input.budgetTier}.` : '',
        input.occasion ? `Ocasião: ${input.occasion.trim()}.` : '',
        existingTitles.length > 0
          ? `Evite repetir estes lugares já salvos: ${existingTitles.join(', ')}.`
          : '',
        existingTags.length > 0
          ? `Preferências/tags já usadas pelo casal: ${existingTags.join(', ')}.`
          : '',
        'Responda em português do Brasil apenas com um objeto JSON no formato:',
        '{"suggestions":[{"title":"string","notes":"string|null","neighborhood":"string|null","budgetTier":"$"|"$$"|"$$$"|null,"tags":["string"],"url":"https://...|null","mapsUrl":"https://maps.google.com/...|null","sources":[{"title":"string","url":"https://..."}]}]}',
      ].filter(Boolean);

      const promptText = promptLines.join('\n');
      const systemInstruction =
        'Você é um curador gastronômico brasileiro. Sugira apenas lugares reais verificados via Google Maps / Google Search e nunca use URLs javascript: ou data:.';

      let response: Pick<GenerateContentResponse, 'text' | 'candidates'>;
      try {
        response = await invokeModel({
          contents: promptText,
          config: {
            systemInstruction,
            tools: [{ googleMaps: {} }],
          },
        });
      } catch (err: unknown) {
        if (err instanceof GeminiConfigError) {
          throw err;
        }
        response = await invokeModel({
          contents: promptText,
          config: {
            systemInstruction,
            tools: [{ googleSearch: {} }],
          },
        });
      }

      const rawSuggestions = parseSuggestions(extractResponseText(response));
      const groundingSources = extractGroundingSources(response);
      const suggestions = rawSuggestions.map((suggestion) => ({
        ...suggestion,
        mapsUrl: findMatchingMapsUrl(
          suggestion,
          groundingSources,
          input.regionCity.trim(),
        ),
      }));
      return { suggestions, groundingSources };
    },

    async generateDateSuggestions(
      input: GeminiDateSuggestionsInput,
    ): Promise<GeminiIdeaSuggestionDto[]> {
      const existingTitles = boundStringList(
        input.existingTitles,
        MAX_PROMPT_TITLES,
      );
      const existingTags = boundStringList(input.existingTags, MAX_PROMPT_TAGS);

      const promptLines = [
        'Sugira de 3 a 5 ideias criativas de date/experiência para um casal (sem depender de busca externa por estabelecimentos específicos).',
        input.mood ? `Clima desejado: ${input.mood.trim()}.` : '',
        input.budgetTier ? `Faixa de orçamento: ${input.budgetTier}.` : '',
        input.setting ? `Ambiente: ${input.setting.trim()}.` : '',
        input.occasion ? `Ocasião: ${input.occasion.trim()}.` : '',
        existingTitles.length > 0
          ? `Evite repetir estas ideias já salvas: ${existingTitles.join(', ')}.`
          : '',
        existingTags.length > 0
          ? `Tags de interesse do casal: ${existingTags.join(', ')}.`
          : '',
        'Responda em português do Brasil com JSON no formato:',
        '{"suggestions":[{"title":"string","notes":"string|null","neighborhood":null,"budgetTier":"$"|"$$"|"$$$"|null,"tags":["string"],"url":null}]}',
      ].filter(Boolean);

      const response = await invokeModel({
        contents: promptLines.join('\n'),
        config: {
          systemInstruction:
            'Você é um curador criativo de dates românticos para casais. Retorne exclusivamente JSON válido.',
          responseMimeType: 'application/json',
        },
      });

      return parseSuggestions(extractResponseText(response));
    },

    async generateGiftSuggestions(
      input: GeminiGiftSuggestionsInput,
    ): Promise<GeminiIdeaSuggestionDto[]> {
      const wishlistTitles = boundStringList(
        input.targetWishlistTitles,
        MAX_PROMPT_TITLES,
      );
      const sharedTags = boundStringList(
        input.sharedLikesTags,
        MAX_PROMPT_TAGS,
      );

      const promptLines = [
        `Sugira de 3 a 5 ideias conceituais de presente para ${input.targetDisplayName.trim()}.`,
        input.occasion ? `Ocasião: ${input.occasion.trim()}.` : '',
        input.budgetTier ? `Faixa de orçamento: ${input.budgetTier}.` : '',
        input.style ? `Estilo desejado: ${input.style.trim()}.` : '',
        wishlistTitles.length > 0
          ? `Itens públicos da lista de desejos (evite repetir exatamente): ${wishlistTitles.join(', ')}.`
          : '',
        sharedTags.length > 0
          ? `Tags de gostos em comum do casal: ${sharedTags.join(', ')}.`
          : '',
        'Responda em português do Brasil com JSON no formato:',
        '{"suggestions":[{"title":"string","notes":"string|null","neighborhood":null,"budgetTier":"$"|"$$"|"$$$"|null,"tags":["string"],"url":null}]}',
      ].filter(Boolean);

      const response = await invokeModel({
        contents: promptLines.join('\n'),
        config: {
          systemInstruction:
            'Você é um consultor criativo e carinhoso de presentes para casais. Retorne exclusivamente JSON válido.',
          responseMimeType: 'application/json',
        },
      });

      return parseSuggestions(extractResponseText(response));
    },

    async runSacTriageTurn(
      input: GeminiSacTriageInput,
    ): Promise<SacTriageResponseDto> {
      let firstUserIndex = 0;
      while (
        firstUserIndex < input.turns.length &&
        input.turns[firstUserIndex]?.role === 'assistant'
      ) {
        firstUserIndex += 1;
      }
      const sanitizedTurns = input.turns.slice(firstUserIndex);
      if (sanitizedTurns.length === 0) {
        throw new GeminiUnavailableError(
          'Envie ao menos uma mensagem para iniciar a triagem.',
        );
      }

      const contents: Content[] = sanitizedTurns.map((turn) => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.content }],
      }));

      const systemInstruction = [
        'Você é o atendente oficial do "SAC do Casal — Ouvidoria Afetiva".',
        'Persona: ouvidor corporativo formal em português do Brasil com humor leve estilo meme burocrático (ex.: "Prezada parte reclamante", "protocolo em triagem", "registro em instância preliminar"), mas sempre empático, respeitoso e construtivo.',
        `Data de referência de hoje: ${input.todayIsoDate}.`,
        `Reclamante: ${input.complainantDisplayName}. Parte reclamada: ${input.respondentDisplayName}.`,
        'Colete de forma clara: category (atencao_carinho|comunicacao|pontualidade|ciumes|combinados|outro), severity (leve|moderado|grave|critico), summary (até 160 chars), details, expectedResolution e incidentDate (YYYY-MM-DD ou null).',
        'Quando ainda faltar informação essencial, defina readyToConfirm: false, liste missingFields e draft: null.',
        'Quando tiver dados suficientes para o protocolo, defina readyToConfirm: true, missingFields: [] e preencha draft.',
        'Responda exclusivamente em JSON no formato: {"reply":"string","readyToConfirm":boolean,"missingFields":["string"],"draft":{"category":"...","severity":"...","summary":"...","details":"...","expectedResolution":"...","incidentDate":"YYYY-MM-DD"|null}|null}.',
      ].join('\n');

      const response = await invokeModel({
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
        },
      });

      const parsedJson = parseModelJson(extractResponseText(response));
      const validated = sacTriageResponseSchema.safeParse(parsedJson);
      if (!validated.success) {
        throw new GeminiUnavailableError();
      }
      if (validated.data.readyToConfirm && !validated.data.draft) {
        return { ...validated.data, readyToConfirm: false };
      }
      return validated.data;
    },

    async generateSacReplyDrafts(
      input: GeminiSacReplyDraftsInput,
    ): Promise<string[]> {
      const prompt = [
        `Gere entre 2 e 3 rascunhos curtos e editáveis de resposta para ${input.respondentDisplayName} responder a ${input.complainantDisplayName} no SAC do Casal.`,
        `Tom solicitado: ${SAC_TONE_INSTRUCTIONS[input.tone]}`,
        `Protocolo: ${input.ticket.protocolCode}`,
        `Categoria: ${input.ticket.category} | Severidade: ${input.ticket.severity}`,
        `Resumo: ${input.ticket.summary}`,
        `Detalhes: ${input.ticket.details}`,
        `Resolução esperada: ${input.ticket.expectedResolution}`,
        'Responda exclusivamente em JSON no formato: {"drafts":["rascunho 1","rascunho 2"]}.',
      ].join('\n');

      const response = await invokeModel({
        contents: prompt,
        config: {
          systemInstruction:
            'Você redige sugestões respeitosas e construtivas de resposta para casais em português do Brasil. Retorne exclusivamente JSON válido.',
          responseMimeType: 'application/json',
        },
      });

      const parsedJson = parseModelJson(extractResponseText(response));
      const validated = sacReplyDraftsPayloadSchema.safeParse(parsedJson);
      if (!validated.success) {
        throw new GeminiUnavailableError();
      }
      return validated.data.drafts;
    },
  };
}
