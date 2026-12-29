import { readFileSync } from 'fs';
import { join } from 'path';
import {
  groupHolidaysByDateAndType,
  isHolidayListStale,
  mergeAndSortHolidays,
  parseHolidaysMarkdown,
  type MarketHoliday,
  type MercadoId,
} from '../lib/marketHolidays';

const ler = (arquivo: string): MarketHoliday[] =>
  parseHolidaysMarkdown(readFileSync(join(__dirname, '..', 'public', arquivo), 'utf8'));

const fontes: Record<MercadoId, MarketHoliday[]> = {
  B3: ler('feriados-b3.md'),
  NYSE: ler('feriados-nyse.md'),
  LSE: ler('feriados-lse.md'),
};

// Horário de Brasília = UTC-3.
const brt = (iso: string) => Date.parse(`${iso}-03:00`);

describe('tabelas de feriados das bolsas', () => {
  test('as três tabelas têm datas de 2027', () => {
    for (const mercado of ['B3', 'NYSE', 'LSE'] as MercadoId[]) {
      expect(fontes[mercado].some((h) => h.date.endsWith('/2027'))).toBe(true);
    }
  });

  test('nenhuma tabela fica desatualizada em 2027', () => {
    const em2027 = new Date('2027-06-01T12:00:00Z');
    for (const mercado of ['B3', 'NYSE', 'LSE'] as MercadoId[]) {
      expect(isHolidayListStale(fontes[mercado], em2027)).toBe(false);
    }
  });

  test('cada tabela está em ordem cronológica', () => {
    for (const mercado of ['B3', 'NYSE', 'LSE'] as MercadoId[]) {
      const chaves = fontes[mercado].map((h) => h.date.split('/').reverse().join(''));
      expect(chaves).toEqual([...chaves].sort());
    }
  });
});

describe('card Próximos Feriados na virada do ano', () => {
  test('no dia 25/12/2026 o Natal ainda aparece (é hoje)', () => {
    const grupos = groupHolidaysByDateAndType(mergeAndSortHolidays(fontes, 12, brt('2026-12-25T13:00:00')));
    expect(grupos[0].date).toBe('25/12/2026');
  });

  test('a partir de 26/12/2026 o Natal sai e o 01/01/2027 aparece nos 3 mercados', () => {
    const grupos = groupHolidaysByDateAndType(mergeAndSortHolidays(fontes, 12, brt('2026-12-26T09:00:00')));
    expect(grupos.some((g) => g.date === '25/12/2026')).toBe(false);
    const anoNovo = grupos.find((g) => g.date === '01/01/2027' && g.tipo === 'Fechado');
    expect(anoNovo?.mercados.sort()).toEqual(['B3', 'LSE', 'NYSE']);
  });
});
