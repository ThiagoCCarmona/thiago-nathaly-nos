import { describe, expect, it, vi } from 'vitest';
import {
  createGeminiService,
  GeminiConfigError,
  GeminiUnavailableError,
  type GeminiGenerateContentFn,
} from './gemini.service.js';

describe('GeminiService', () => {
  it('reports unconfigured and throws GeminiConfigError (503) without leaking secrets when GEMINI_API_KEY is unset', async () => {
    const generateContentFn = vi.fn<GeminiGenerateContentFn>();
    const service = createGeminiService({
      env: { GEMINI_API_KEY: undefined, GEMINI_MODEL: 'gemini-2.5-flash' },
      generateContentFn,
    });

    expect(service.isConfigured()).toBe(false);

    await expect(
      service.generateFoodSuggestions({
        regionCity: 'São Paulo - SP',
        existingTitles: [],
        existingTags: [],
      }),
    ).rejects.toMatchObject({
      name: 'GeminiConfigError',
      statusCode: 503,
    });

    await expect(
      service.generateDateSuggestions({
        existingTitles: [],
        existingTags: [],
      }),
    ).rejects.toBeInstanceOf(GeminiConfigError);

    expect(generateContentFn).not.toHaveBeenCalled();
  });

  it('calls googleSearch grounding for food suggestions, parses fenced JSON, and strips unsafe URLs', async () => {
    const generateContentFn = vi.fn<GeminiGenerateContentFn>(async () => ({
      text: [
        'Aqui estão sugestões verificadas:',
        '```json',
        JSON.stringify({
          suggestions: [
            {
              title: 'Cantina Bella Vista',
              notes: 'Massa artesanal e clima romântico',
              neighborhood: 'Bela Vista',
              budgetTier: '$$',
              tags: ['italiano', 'vinho'],
              url: 'https://cantina.example.com',
              sources: [
                {
                  title: 'Site Oficial',
                  url: 'https://cantina.example.com/cardapio',
                },
                {
                  title: 'Malicioso',
                  url: 'javascript:alert(1)',
                },
              ],
            },
            {
              title: 'Bistrô Noturno',
              notes: 'Pratos sazonais',
              neighborhood: 'Pinheiros',
              budgetTier: '$$$',
              tags: ['bistrô'],
              url: 'javascript:alert("xss")',
              sources: [
                {
                  title: 'Data URI',
                  url: 'data:text/html,<script>alert(1)</script>',
                },
              ],
            },
          ],
        }),
        '```',
      ].join('\n'),
      candidates: [
        {
          groundingMetadata: {
            groundingChunks: [
              {
                web: {
                  title: 'Guia Gastronômico SP',
                  uri: 'https://guia.example.com/sp',
                },
              },
              {
                web: {
                  title: 'Duplicado',
                  uri: 'https://guia.example.com/sp',
                },
              },
              {
                web: {
                  title: 'Link JS Inválido',
                  uri: 'javascript:void(0)',
                },
              },
              {
                web: {
                  title: 'Link Data Inválido',
                  uri: 'data:text/plain;base64,SGVsbG8=',
                },
              },
              {
                maps: {
                  title: 'Mapa Cantina',
                  uri: 'https://maps.google.com/?q=cantina',
                },
              },
            ],
          },
        },
      ],
    }));

    const service = createGeminiService({
      env: { GEMINI_API_KEY: 'super-secret-api-key', GEMINI_MODEL: 'gemini-2.5-flash' },
      generateContentFn,
    });

    expect(service.isConfigured()).toBe(true);

    const result = await service.generateFoodSuggestions({
      regionCity: 'São Paulo - SP',
      existingTitles: ['Pizzaria Antiga'],
      existingTags: ['pizza', 'massa'],
      cuisine: 'Italiana',
      budgetTier: '$$',
      occasion: 'Jantar de sexta',
    });

    expect(generateContentFn).toHaveBeenCalledTimes(1);
    const callParams = generateContentFn.mock.calls[0]?.[0];
    expect(callParams?.model).toBe('gemini-2.5-flash');
    expect(callParams?.config?.tools).toEqual([{ googleMaps: {} }]);
    expect(callParams?.config?.responseMimeType).toBeUndefined();
    expect(JSON.stringify(callParams?.contents)).toContain('São Paulo - SP');
    expect(JSON.stringify(callParams?.contents)).toContain('Pizzaria Antiga');

    expect(result.suggestions).toHaveLength(2);
    expect(result.suggestions[0]?.url).toBe('https://cantina.example.com');
    expect(result.suggestions[0]?.mapsUrl).toBe(
      'https://maps.google.com/?q=cantina',
    );
    expect(result.suggestions[0]?.sources).toEqual([
      { title: 'Site Oficial', url: 'https://cantina.example.com/cardapio' },
    ]);
    expect(result.suggestions[1]?.url).toBeNull();
    expect(result.suggestions[1]?.mapsUrl).toContain(
      'https://www.google.com/maps/search/?api=1&query=',
    );
    expect(result.suggestions[1]?.mapsUrl).toContain('Bistr');
    expect(result.suggestions[1]?.sources).toEqual([]);

    expect(result.groundingSources).toEqual([
      { title: 'Guia Gastronômico SP', url: 'https://guia.example.com/sp' },
      { title: 'Mapa Cantina', url: 'https://maps.google.com/?q=cantina' },
    ]);
  });

  it('falls back to googleSearch when googleMaps grounding fails and still attaches a guaranteed Google Maps search link', async () => {
    const generateContentFn = vi
      .fn<GeminiGenerateContentFn>()
      .mockRejectedValueOnce(new Error('googleMaps tool unsupported'))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          suggestions: [
            {
              title: 'Osteria da Praça',
              notes: 'Massa fresca',
              neighborhood: 'Jardins',
              budgetTier: '$$',
              tags: ['italiano'],
              url: 'https://osteria.example.com',
              mapsUrl: null,
              sources: [],
            },
          ],
        }),
      });

    const service = createGeminiService({
      env: { GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-2.5-flash' },
      generateContentFn,
    });

    const result = await service.generateFoodSuggestions({
      regionCity: 'São Paulo - SP',
      existingTitles: [],
      existingTags: [],
    });

    expect(generateContentFn).toHaveBeenCalledTimes(2);
    expect(generateContentFn.mock.calls[0]?.[0].config?.tools).toEqual([
      { googleMaps: {} },
    ]);
    expect(generateContentFn.mock.calls[1]?.[0].config?.tools).toEqual([
      { googleSearch: {} },
    ]);
    expect(result.suggestions[0]?.mapsUrl).toBe(
      'https://www.google.com/maps/search/?api=1&query=Osteria%20da%20Pra%C3%A7a%2C%20Jardins%2C%20S%C3%A3o%20Paulo%20-%20SP',
    );
  });

  it('does not enable googleSearch for date and gift suggestions and uses JSON mime type', async () => {
    const generateContentFn = vi.fn<GeminiGenerateContentFn>(async () => ({
      text: JSON.stringify({
        suggestions: [
          {
            title: 'Piquenique ao pôr do sol',
            notes: 'Levar manta e frutas',
            neighborhood: null,
            budgetTier: '$',
            tags: ['ar livre', 'pôr do sol'],
            url: null,
          },
        ],
      }),
    }));

    const service = createGeminiService({
      env: { GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-2.5-flash' },
      generateContentFn,
    });

    const dates = await service.generateDateSuggestions({
      existingTitles: ['Cinema'],
      existingTags: ['filme'],
      mood: 'Relaxado',
      budgetTier: '$',
      setting: 'Ar livre',
    });

    expect(dates).toHaveLength(1);
    expect(dates[0]?.title).toBe('Piquenique ao pôr do sol');
    expect(generateContentFn.mock.calls[0]?.[0].config?.tools).toBeUndefined();
    expect(generateContentFn.mock.calls[0]?.[0].config?.responseMimeType).toBe(
      'application/json',
    );

    const gifts = await service.generateGiftSuggestions({
      targetDisplayName: 'Nathaly',
      targetWishlistTitles: ['Caneca cerâmica'],
      sharedLikesTags: ['café', 'leitura'],
      occasion: 'Aniversário',
      budgetTier: '$$',
      style: 'Minimalista',
    });

    expect(gifts).toHaveLength(1);
    expect(generateContentFn.mock.calls[1]?.[0].config?.tools).toBeUndefined();
    expect(generateContentFn.mock.calls[1]?.[0].config?.responseMimeType).toBe(
      'application/json',
    );
    expect(JSON.stringify(generateContentFn.mock.calls[1]?.[0].contents)).toContain(
      'Caneca cerâmica',
    );
  });

  it('throws GeminiUnavailableError (503) on malformed JSON or upstream failures without leaking API key', async () => {
    const apiKey = 'sk-ultra-sensitive-gemini-token-123';
    const badJsonService = createGeminiService({
      env: { GEMINI_API_KEY: apiKey, GEMINI_MODEL: 'gemini-2.5-flash' },
      generateContentFn: async () => ({ text: 'not valid json {{{' }),
    });

    await expect(
      badJsonService.generateDateSuggestions({
        existingTitles: [],
        existingTags: [],
      }),
    ).rejects.toMatchObject({
      name: 'GeminiUnavailableError',
      statusCode: 503,
    });

    const invalidShapeService = createGeminiService({
      env: { GEMINI_API_KEY: apiKey, GEMINI_MODEL: 'gemini-2.5-flash' },
      generateContentFn: async () => ({
        text: JSON.stringify({ suggestions: [{ notes: 'sem titulo' }] }),
      }),
    });

    await expect(
      invalidShapeService.generateGiftSuggestions({
        targetDisplayName: 'Thiago',
        targetWishlistTitles: [],
        sharedLikesTags: [],
      }),
    ).rejects.toBeInstanceOf(GeminiUnavailableError);

    const throwingService = createGeminiService({
      env: { GEMINI_API_KEY: apiKey, GEMINI_MODEL: 'gemini-2.5-flash' },
      generateContentFn: async () => {
        throw new Error(`Upstream failed with key=${apiKey}`);
      },
    });

    let caught: unknown;
    try {
      await throwingService.generateDateSuggestions({
        existingTitles: [],
        existingTags: [],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(GeminiUnavailableError);
    expect((caught as Error).message).not.toContain(apiKey);
  });

  it('validates structured output for runSacTriageTurn and generateSacReplyDrafts', async () => {
    const generateContentFn = vi
      .fn<GeminiGenerateContentFn>()
      .mockResolvedValueOnce({
        text: JSON.stringify({
          reply:
            'Protocolo em triagem preliminar. Poderia informar a data aproximada do ocorrido?',
          readyToConfirm: false,
          missingFields: ['incidentDate'],
          draft: null,
        }),
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          reply: 'Dossiê consolidado. Confira os dados abaixo para protocolar.',
          readyToConfirm: true,
          missingFields: [],
          draft: {
            category: 'pontualidade',
            severity: 'moderado',
            summary: 'Atraso de 25 minutos no jantar combinado',
            details: 'Reclamante aguardou por 25 minutos sem aviso prévio.',
            expectedResolution: 'Avisar com antecedência quando houver atraso.',
            incidentDate: '2026-12-27',
          },
        }),
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          drafts: [
            'Prezado(a), acusamos recebimento e pedimos sinceras desculpas pelo atraso.',
            'Amor, desculpa mesmo pelo atraso! Da próxima te aviso assim que sair.',
          ],
        }),
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          drafts: ['Apenas um rascunho'],
        }),
      });

    const service = createGeminiService({
      env: { GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-2.5-flash' },
      generateContentFn,
    });

    const turn1 = await service.runSacTriageTurn({
      complainantDisplayName: 'Nathaly',
      respondentDisplayName: 'Thiago',
      turns: [{ role: 'user', content: 'Ele atrasou para o nosso jantar.' }],
      todayIsoDate: '2026-12-28',
    });
    expect(turn1.readyToConfirm).toBe(false);
    expect(turn1.missingFields).toEqual(['incidentDate']);
    expect(turn1.draft).toBeNull();
    expect(generateContentFn.mock.calls[0]?.[0].config?.tools).toBeUndefined();
    expect(generateContentFn.mock.calls[0]?.[0].config?.responseMimeType).toBe(
      'application/json',
    );

    const turn2 = await service.runSacTriageTurn({
      complainantDisplayName: 'Nathaly',
      respondentDisplayName: 'Thiago',
      turns: [
        { role: 'user', content: 'Ele atrasou para o nosso jantar.' },
        { role: 'assistant', content: turn1.reply },
        { role: 'user', content: 'Foi ontem, 27 de dezembro, sem avisar.' },
      ],
      todayIsoDate: '2026-12-28',
    });
    expect(turn2.readyToConfirm).toBe(true);
    expect(turn2.draft?.category).toBe('pontualidade');

    const drafts = await service.generateSacReplyDrafts({
      respondentDisplayName: 'Thiago',
      complainantDisplayName: 'Nathaly',
      ticket: {
        protocolCode: 'SAC-2026-0001',
        category: 'pontualidade',
        severity: 'moderado',
        summary: 'Atraso de 25 minutos no jantar combinado',
        details: 'Reclamante aguardou por 25 minutos sem aviso prévio.',
        expectedResolution: 'Avisar com antecedência quando houver atraso.',
      },
      tone: 'formal_meme',
    });
    expect(drafts).toHaveLength(2);

    await expect(
      service.generateSacReplyDrafts({
        respondentDisplayName: 'Thiago',
        complainantDisplayName: 'Nathaly',
        ticket: {
          protocolCode: 'SAC-2026-0001',
          category: 'pontualidade',
          severity: 'moderado',
          summary: 'Atraso',
          details: 'Detalhes',
          expectedResolution: 'Aviso',
        },
        tone: 'carinhosa',
      }),
    ).rejects.toBeInstanceOf(GeminiUnavailableError);
  });

  it('strips leading assistant/model turns, rejects all-assistant triage, normalizes null draft readiness, and drops >2048-char URLs', async () => {
    const generateContentFn = vi
      .fn<GeminiGenerateContentFn>()
      .mockResolvedValueOnce({
        text: JSON.stringify({
          reply: 'Entendido, continuando a triagem.',
          readyToConfirm: true,
          missingFields: [],
          draft: null,
        }),
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          suggestions: [
            {
              title: 'Restaurante Longo',
              notes: 'URL longa demais',
              neighborhood: 'Centro',
              budgetTier: '$$',
              tags: ['jantar'],
              url: `https://exemplo.com/${'a'.repeat(2050)}`,
              sources: [
                {
                  title: 'Fonte Longa',
                  url: `https://fonte.exemplo.com/${'b'.repeat(2050)}`,
                },
              ],
            },
          ],
        }),
      });

    const service = createGeminiService({
      env: { GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-2.5-flash' },
      generateContentFn,
    });

    const turns = Array.from({ length: 25 }, (_, i) => ({
      role: (i % 2 === 0 ? 'assistant' : 'user') as 'assistant' | 'user',
      content: `Mensagem ${i + 1}`,
    }));

    const result = await service.runSacTriageTurn({
      complainantDisplayName: 'Nathaly',
      respondentDisplayName: 'Thiago',
      turns,
      todayIsoDate: '2026-12-28',
    });

    const contents = generateContentFn.mock.calls[0]?.[0].contents as Array<{
      role: string;
      parts: Array<{ text: string }>;
    }>;
    expect(contents[0]?.role).toBe('user');
    expect(contents[0]?.parts[0]?.text).toBe('Mensagem 2');
    expect(contents).toHaveLength(24);
    expect(result.readyToConfirm).toBe(false);
    expect(result.draft).toBeNull();

    await expect(
      service.runSacTriageTurn({
        complainantDisplayName: 'Nathaly',
        respondentDisplayName: 'Thiago',
        turns: [{ role: 'assistant', content: 'Apenas resposta do modelo' }],
        todayIsoDate: '2026-12-28',
      }),
    ).rejects.toBeInstanceOf(GeminiUnavailableError);

    const food = await service.generateFoodSuggestions({
      regionCity: 'São Paulo - SP',
      existingTitles: [],
      existingTags: [],
    });
    expect(food.suggestions[0]?.url).toBeNull();
    expect(food.suggestions[0]?.sources).toEqual([]);
  });
});
