import { describe, expect, it } from 'vitest';
import {
  buildGoogleMapsSearchUrl,
  computeGregorianEaster,
  frameConfigSchema,
  getBrazilianNationalHolidays,
  isGoogleMapsUrl,
  resolveCountersForCalendarDate,
  type CalendarCounterSource,
} from './index.js';

describe('Brazilian national holidays', () => {
  it('computes accurate Gregorian Easter dates', () => {
    expect(computeGregorianEaster(2025)).toEqual({ month: 4, day: 20 });
    expect(computeGregorianEaster(2026)).toEqual({ month: 4, day: 5 });
    expect(computeGregorianEaster(2027)).toEqual({ month: 3, day: 28 });
  });

  it('includes fixed federal holidays and movable Easter holidays for 2026', () => {
    const holidays = getBrazilianNationalHolidays(2026);
    const byDate = new Map(holidays.map((h) => [h.date, h.name]));
    expect(byDate.get('2026-01-01')).toBe('Confraternização Universal');
    expect(byDate.get('2026-02-17')).toBe('Carnaval');
    expect(byDate.get('2026-04-03')).toBe('Sexta-feira Santa');
    expect(byDate.get('2026-04-05')).toBe('Páscoa');
    expect(byDate.get('2026-04-21')).toBe('Tiradentes');
    expect(byDate.get('2026-05-01')).toBe('Dia do Trabalho');
    expect(byDate.get('2026-06-04')).toBe('Corpus Christi');
    expect(byDate.get('2026-09-07')).toBe('Independência do Brasil');
    expect(byDate.get('2026-10-12')).toBe('Nossa Senhora Aparecida');
    expect(byDate.get('2026-11-02')).toBe('Finados');
    expect(byDate.get('2026-11-15')).toBe('Proclamação da República');
    expect(byDate.get('2026-11-20')).toBe('Dia da Consciência Negra');
    expect(byDate.get('2026-12-25')).toBe('Natal');
  });
});

describe('resolveCountersForCalendarDate', () => {
  const sampleCounters: CalendarCounterSource[] = [
    {
      id: 'c1',
      title: 'Dias juntos',
      mode: 'count_up',
      referenceDate: '2024-06-12',
      accentColor: 'pink',
      showInCalendar: true,
    },
    {
      id: 'c2',
      title: 'Contador oculto',
      mode: 'count_up',
      referenceDate: '2024-06-12',
      accentColor: 'blue',
      showInCalendar: false,
    },
    {
      id: 'c3',
      title: 'Viagem para Gramado',
      mode: 'countdown',
      referenceDate: '2026-07-20',
      accentColor: 'green',
      showInCalendar: true,
    },
    {
      id: 'c4',
      title: 'Último encontro',
      mode: 'since_reset',
      referenceDate: '2026-06-10',
      accentColor: 'blue',
      showInCalendar: true,
    },
    {
      id: 'c5',
      title: 'Ano bissexto',
      mode: 'count_up',
      referenceDate: '2024-02-29',
      accentColor: 'pink',
      showInCalendar: true,
    },
  ];

  it('skips hidden counters and matches annual anniversaries for count_up', () => {
    const anniv = resolveCountersForCalendarDate(sampleCounters, '2026-06-12');
    expect(anniv).toEqual([
      {
        id: 'c1',
        title: 'Dias juntos',
        mode: 'count_up',
        referenceDate: '2024-06-12',
        accentColor: 'pink',
        isAnniversary: true,
        anniversaryYears: 2,
      },
    ]);

    // Does not match before referenceDate year
    expect(resolveCountersForCalendarDate(sampleCounters, '2023-06-12')).toEqual([]);

    // Exact start year match has isAnniversary: false, anniversaryYears: 0
    expect(resolveCountersForCalendarDate(sampleCounters, '2024-06-12')).toEqual([
      {
        id: 'c1',
        title: 'Dias juntos',
        mode: 'count_up',
        referenceDate: '2024-06-12',
        accentColor: 'pink',
        isAnniversary: false,
        anniversaryYears: 0,
      },
    ]);
  });

  it('matches exact date only for countdown and since_reset', () => {
    expect(resolveCountersForCalendarDate(sampleCounters, '2026-07-20')).toHaveLength(1);
    expect(resolveCountersForCalendarDate(sampleCounters, '2027-07-20')).toEqual([]);
    expect(resolveCountersForCalendarDate(sampleCounters, '2026-06-10')).toHaveLength(1);
    expect(resolveCountersForCalendarDate(sampleCounters, '2027-06-10')).toEqual([]);
  });

  it('maps Feb 29 count_up anniversaries to Feb 28 on non-leap years', () => {
    const nonLeap = resolveCountersForCalendarDate(sampleCounters, '2026-02-28');
    expect(nonLeap).toHaveLength(1);
    expect(nonLeap[0]?.id).toBe('c5');
    expect(nonLeap[0]?.anniversaryYears).toBe(2);

    const leap = resolveCountersForCalendarDate(sampleCounters, '2028-02-29');
    expect(leap).toHaveLength(1);
    expect(leap[0]?.anniversaryYears).toBe(4);
    expect(resolveCountersForCalendarDate(sampleCounters, '2028-02-28')).toEqual([]);
  });
});

describe('Google Maps URL helpers & overlayScale schema', () => {
  it('recognizes valid Google Maps profile/search URLs and rejects others', () => {
    expect(isGoogleMapsUrl('https://maps.google.com/?cid=12345')).toBe(true);
    expect(isGoogleMapsUrl('https://www.google.com/maps/place/Osteria')).toBe(true);
    expect(isGoogleMapsUrl('https://maps.app.goo.gl/abc123')).toBe(true);
    expect(isGoogleMapsUrl('https://google.com.br/maps/search/?api=1&query=Cafe')).toBe(true);
    expect(isGoogleMapsUrl('https://example.com/maps')).toBe(false);
    expect(isGoogleMapsUrl('javascript:alert(1)')).toBe(false);
  });

  it('builds a properly encoded Google Maps search URL', () => {
    const url = buildGoogleMapsSearchUrl('Café do Ponto', 'Jardins', 'São Paulo');
    expect(url).toBe(
      'https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20do%20Ponto%2C%20Jardins%2C%20S%C3%A3o%20Paulo',
    );
    expect(isGoogleMapsUrl(url)).toBe(true);
  });

  it('accepts overlayScale within 0.25..1.8 and overlayOffsetX/Y within -60..60', () => {
    expect(
      frameConfigSchema.safeParse({
        borderStyle: 'solid',
        primaryColor: '#FF4D94',
        thickness: 3,
        overlayScale: 0.45,
        overlayOffsetX: 36,
        overlayOffsetY: -40,
      }).success,
    ).toBe(true);
    expect(
      frameConfigSchema.safeParse({
        borderStyle: 'solid',
        primaryColor: '#FF4D94',
        thickness: 3,
        overlayScale: 0.15,
      }).success,
    ).toBe(false);
    expect(
      frameConfigSchema.safeParse({
        borderStyle: 'solid',
        primaryColor: '#FF4D94',
        thickness: 3,
        overlayScale: 2.2,
      }).success,
    ).toBe(false);
    expect(
      frameConfigSchema.safeParse({
        borderStyle: 'solid',
        primaryColor: '#FF4D94',
        thickness: 3,
        overlayOffsetX: 75,
      }).success,
    ).toBe(false);
    expect(
      frameConfigSchema.safeParse({
        borderStyle: 'solid',
        primaryColor: '#FF4D94',
        thickness: 3,
        overlayOffsetY: -80,
      }).success,
    ).toBe(false);
  });
});
