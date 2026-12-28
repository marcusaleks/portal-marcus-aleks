import { readFileSync } from 'fs';
import { join } from 'path';
import { parseHolidaysMarkdown } from '../lib/marketHolidays';
import { cacheControlB3, cotacaoDoYahoo, estadoPregaoB3, segundosDeCacheB3, simboloYahoo } from '../lib/cotacoesB3';

const feriados = parseHolidaysMarkdown(readFileSync(join(__dirname, '..', 'public', 'feriados-b3.md'), 'utf8'));
// Horário de Brasília = UTC-3.
const brt = (iso: string) => Date.parse(`${iso}-03:00`);

describe('estadoPregaoB3', () => {
  test('segunda 14/12/2026 às 11h: aberto', () => {
    expect(estadoPregaoB3(brt('2026-12-14T11:00:00'), feriados)).toBe('aberto');
  });
  test('antes das 10h e depois das 18h30: fechado', () => {
    expect(estadoPregaoB3(brt('2026-12-14T09:59:00'), feriados)).toBe('fechado');
    expect(estadoPregaoB3(brt('2026-12-14T18:30:00'), feriados)).toBe('fechado');
    expect(estadoPregaoB3(brt('2026-12-14T18:29:00'), feriados)).toBe('aberto');
  });
  test('fim de semana: fechado', () => {
    expect(estadoPregaoB3(brt('2026-12-12T11:00:00'), feriados)).toBe('fechado');
    expect(estadoPregaoB3(brt('2026-12-13T11:00:00'), feriados)).toBe('fechado');
  });
  test('dias sem pregão de public/feriados-b3.md: fechado', () => {
    expect(estadoPregaoB3(brt('2026-12-24T11:00:00'), feriados)).toBe('fechado');
    expect(estadoPregaoB3(brt('2026-12-25T11:00:00'), feriados)).toBe('fechado');
    expect(estadoPregaoB3(brt('2026-12-31T11:00:00'), feriados)).toBe('fechado');
  });
  test('feriados de 2027 da B3: fechado', () => {
    expect(estadoPregaoB3(brt('2027-01-01T11:00:00'), feriados)).toBe('fechado');
    expect(estadoPregaoB3(brt('2027-02-08T11:00:00'), feriados)).toBe('fechado');
    expect(estadoPregaoB3(brt('2027-03-26T11:00:00'), feriados)).toBe('fechado');
    expect(estadoPregaoB3(brt('2027-12-24T11:00:00'), feriados)).toBe('fechado');
  });
  test('primeiro pregão de 2027 (segunda 04/01): aberto', () => {
    expect(estadoPregaoB3(brt('2027-01-04T11:00:00'), feriados)).toBe('aberto');
  });
});

describe('cache de /api/market', () => {
  test('pregão: 5 min', () => {
    expect(segundosDeCacheB3(brt('2026-12-14T11:00:00'), feriados)).toBe(300);
    expect(cacheControlB3(brt('2026-12-14T11:00:00'), feriados)).toBe('s-maxage=300, stale-while-revalidate=60');
  });
  test('noite e fim de semana: 60 min', () => {
    expect(segundosDeCacheB3(brt('2026-12-14T20:00:00'), feriados)).toBe(3600);
    expect(segundosDeCacheB3(brt('2026-12-13T11:00:00'), feriados)).toBe(3600);
  });
  test('antes da abertura num dia útil: só até as 10h', () => {
    expect(segundosDeCacheB3(brt('2026-12-14T09:50:00'), feriados)).toBe(600);
    expect(segundosDeCacheB3(brt('2026-12-14T09:59:30'), feriados)).toBe(60);
    expect(segundosDeCacheB3(brt('2026-12-14T07:00:00'), feriados)).toBe(3600);
  });
  test('antes das 10h num feriado: 60 min', () => {
    expect(segundosDeCacheB3(brt('2026-12-25T09:50:00'), feriados)).toBe(3600);
  });
});

describe('cotacaoDoYahoo', () => {
  const info = { name: 'Petrobras PN', logo: '' };
  const chart = (meta: any, closes: (number | null)[]) => ({
    chart: { result: [{ meta, indicators: { quote: [{ close: closes }] } }] },
  });

  test('símbolos: .SA nas ações, ^BVSP sem sufixo', () => {
    expect(simboloYahoo('PETR4')).toBe('PETR4.SA');
    expect(simboloYahoo('MXRF11')).toBe('MXRF11.SA');
    expect(simboloYahoo('^BVSP')).toBe('^BVSP');
  });

  test('variação sobre a penúltima barra diária', () => {
    const q = cotacaoDoYahoo('PETR4', chart(
      { regularMarketPrice: 33, regularMarketDayHigh: 33.5, regularMarketDayLow: 32.1, regularMarketTime: 1797250000, currency: 'BRL' },
      [31, null, 32, 33]
    ), info);
    expect(q).not.toBeNull();
    expect(q!.regularMarketPreviousClose).toBe(32);
    expect(q!.regularMarketChange).toBeCloseTo(1);
    expect(q!.regularMarketChangePercent).toBeCloseTo(3.125);
    expect(q!.regularMarketDayRange).toBe('32.10 - 33.50');
    expect(q!.status).toBe('live');
    expect(q!.fonte).toBe('yahoo');
    expect(q!.longName).toBe('Petrobras PN');
  });

  test('máxima, mínima e volume zerados antes da abertura viram null', () => {
    const q = cotacaoDoYahoo('PETR4', chart(
      { regularMarketPrice: 33, regularMarketDayHigh: 0, regularMarketDayLow: 0, regularMarketVolume: 0 },
      [32, 33]
    ), info);
    expect(q!.regularMarketDayHigh).toBeNull();
    expect(q!.regularMarketDayLow).toBeNull();
    expect(q!.regularMarketDayRange).toBeNull();
    expect(q!.regularMarketVolume).toBeNull();
  });

  test('sem série usa chartPreviousClose', () => {
    const q = cotacaoDoYahoo('PETR4', chart({ regularMarketPrice: 11, chartPreviousClose: 10 }, []), info);
    expect(q!.regularMarketChangePercent).toBeCloseTo(10);
  });

  test('resposta sem preço ou com erro: null', () => {
    expect(cotacaoDoYahoo('PETR4', chart({}, [1, 2]), info)).toBeNull();
    expect(cotacaoDoYahoo('PETR4', { chart: { result: null, error: { code: 'Not Found' } } }, info)).toBeNull();
    expect(cotacaoDoYahoo('PETR4', chart({ regularMarketPrice: 10 }, []), info)).toBeNull();
  });
});
