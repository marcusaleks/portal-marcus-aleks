import { aplicarDecisoes, DECISOES, type Decisao } from '../lib/decisoesAnunciadas';
import handler from '../pages/api/bancos-centrais';

const D: Decisao[] = [
  { banco: 'JP', valor: 1.5, anunciada: '2026-12-18', vigencia: '2026-12-21', fonte: 'teste' },
  { banco: 'BCE', valor: 2.75, anunciada: '2026-12-17', vigencia: '2026-12-23', fonte: 'teste' },
];
const dia = (iso: string) => new Date(`${iso}T15:00:00Z`);

describe('aplicarDecisoes', () => {
  test('antes do anúncio: nada muda', () => {
    const r = aplicarDecisoes('JP', { data: '2026-12-15', valor: 1.25 }, dia('2026-12-17'), D);
    expect(r).toEqual({ atual: { data: '2026-12-15', valor: 1.25 }, origem: 'fonte', proxima: null });
  });

  test('anunciada e ainda não vale: taxa da fonte e próxima taxa', () => {
    const r = aplicarDecisoes('JP', { data: '2026-12-15', valor: 1.25 }, dia('2026-12-18'), D);
    expect(r.atual).toEqual({ data: '2026-12-15', valor: 1.25 });
    expect(r.origem).toBe('fonte');
    expect(r.proxima).toEqual({ valor: 1.5, vigencia: '2026-12-21' });
  });

  test('já vale e a fonte está atrasada: vale a decisão', () => {
    const r = aplicarDecisoes('JP', { data: '2026-12-18', valor: 1.25 }, dia('2026-12-22'), D);
    expect(r).toEqual({ atual: { data: '2026-12-21', valor: 1.5 }, origem: 'decisao', proxima: null });
  });

  test('a fonte alcançou a vigência: vale a fonte', () => {
    const r = aplicarDecisoes('JP', { data: '2026-12-22', valor: 1.5 }, dia('2026-12-24'), D);
    expect(r).toEqual({ atual: { data: '2026-12-22', valor: 1.5 }, origem: 'fonte', proxima: null });
  });

  test('fonte fora do ar com decisão recente: vale o comunicado', () => {
    const r = aplicarDecisoes('JP', null, dia('2026-12-23'), D);
    expect(r).toEqual({ atual: { data: '2026-12-21', valor: 1.5 }, origem: 'decisao', proxima: null });
  });

  test('fonte fora do ar com decisão antiga: não inventa a taxa em vigor', () => {
    const r = aplicarDecisoes('JP', null, dia('2027-01-05'), D);
    expect(r.atual).toBeNull();
    expect(r.origem).toBeNull();
  });

  test('fonte fora do ar sem decisão: fica offline', () => {
    const r = aplicarDecisoes('CN', null, dia('2026-12-23'), D);
    expect(r.atual).toBeNull();
    expect(r.origem).toBeNull();
  });

  test('outro banco não é afetado', () => {
    const r = aplicarDecisoes('CN', { data: '2026-12-15', valor: 3 }, dia('2026-12-18'), D);
    expect(r).toEqual({ atual: { data: '2026-12-15', valor: 3 }, origem: 'fonte', proxima: null });
  });

  test('com validaAte: a reserva vale até a véspera da próxima decisão, mesmo com a decisão antiga', () => {
    const R: Decisao[] = [{ ...D[0], validaAte: '2027-01-22' }];
    expect(aplicarDecisoes('JP', null, dia('2027-01-05'), R)).toEqual({
      atual: { data: '2026-12-21', valor: 1.5 },
      origem: 'decisao',
      proxima: null,
      reservaAte: '2027-01-22',
    });
    expect(aplicarDecisoes('JP', null, dia('2027-01-21'), R).origem).toBe('decisao');
  });

  test('com validaAte: no dia da próxima decisão a reserva acaba e o banco fica offline', () => {
    const R: Decisao[] = [{ ...D[0], validaAte: '2027-01-22' }];
    const r = aplicarDecisoes('JP', null, dia('2027-01-22'), R);
    expect(r.atual).toBeNull();
    expect(r.origem).toBeNull();
    expect(r.reservaAte).toBeUndefined();
  });

  test('com validaAte e a fonte no ar: vale a fonte, sem reserva', () => {
    const R: Decisao[] = [{ ...D[0], validaAte: '2027-01-22' }];
    const r = aplicarDecisoes('JP', { data: '2027-01-05', valor: 1.5 }, dia('2027-01-06'), R);
    expect(r).toEqual({ atual: { data: '2027-01-05', valor: 1.5 }, origem: 'fonte', proxima: null });
  });

  test('LPR da China: a fixação de dez/2026 serve de reserva até a de jan/2027', () => {
    const cn = DECISOES.find((d) => d.banco === 'CN');
    expect(cn).toMatchObject({ valor: 3, vigencia: '2026-12-21', validaAte: '2027-01-20' });
    expect(aplicarDecisoes('CN', null, dia('2026-12-24')).atual).toEqual({ data: '2026-12-21', valor: 3 });
    expect(aplicarDecisoes('CN', null, dia('2027-01-20')).atual).toBeNull();
  });

  test('tabela real: toda entrada tem datas válidas e vigência depois do anúncio', () => {
    for (const d of DECISOES) {
      expect(d.anunciada).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(d.vigencia).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(d.vigencia >= d.anunciada).toBe(true);
      expect(Number.isFinite(d.valor)).toBe(true);
      if (d.validaAte) {
        expect(d.validaAte).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(d.validaAte > d.vigencia).toBe(true);
      }
    }
  });
});

// ---- API: cenário real de 18/12/2026 e de 22/12/2026 ----

const BIS = `FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE
D,CN,2026-12-15,3
D,GB,2026-12-14,4
D,JP,2026-12-15,1.25
`;
const bce = (data: string, valor: string) =>
  `KEY,FREQ,REF_AREA,CURRENCY,PROVIDER_FM,INSTRUMENT_FM,PROVIDER_FM_ID,DATA_TYPE_FM,TIME_PERIOD,OBS_VALUE\nFM.D.U2.EUR.4F.KR.DFR.LEV,D,U2,EUR,4F,KR,DFR,LEV,${data},${valor}\n`;

function mockFontes(bceCsv: string, bisFora = false) {
  const ok = (body: string) => ({ ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) });
  global.fetch = jest.fn(async (url: string) => {
    if (url.includes('stats.bis.org')) {
      if (bisFora) return { ok: false, status: 503, text: async () => 'Application is not available' };
      return ok(BIS);
    }
    if (url.includes('data-api.ecb.europa.eu')) return ok(bceCsv);
    if (url.includes('newyorkfed')) {
      return ok(JSON.stringify({ refRates: [{ effectiveDate: '2026-12-17', targetRateFrom: 4, targetRateTo: 4.25 }] }));
    }
    if (url.includes('bankofengland')) return ok('SERIES DESCRIPTION\n\nDATE,IUDBEDR\n17 Dec 2026,4.00\n');
    const valor = url.includes('DFEDTARL') ? '4.00' : '4.25';
    return ok(JSON.stringify({ observations: [{ date: '2026-12-17', value: valor }] }));
  }) as any;
}

async function chamarApi() {
  let corpo: any;
  const res: any = { setHeader: jest.fn(), status: jest.fn(() => res), json: jest.fn((b) => { corpo = b; return res; }) };
  await handler({} as any, res);
  return Object.fromEntries((corpo.bancos as any[]).map((b) => [b.pais, b]));
}

const original = global.fetch;
afterEach(() => {
  jest.useRealTimers();
  global.fetch = original;
});

describe('GET /api/bancos-centrais com decisões anunciadas', () => {
  test('18/12: BCE e BoJ mostram a taxa em vigor e a próxima anunciada', async () => {
    jest.useFakeTimers({ now: dia('2026-12-18'), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    mockFontes(bce('2026-12-18', '2.5'));
    const b = await chamarApi();
    expect(b['Zona do Euro']).toMatchObject({ taxa_str: '2,50%', origem: 'fonte', proxima_str: '2,75%', proxima_vigencia: '2026-12-23' });
    expect(b['Japão']).toMatchObject({ taxa_str: '1,25%', origem: 'fonte', proxima_str: '1,50%', proxima_vigencia: '2026-12-21' });
    expect(b['Reino Unido'].proxima_str).toBeUndefined();
    expect(b['China'].proxima_str).toBeUndefined();
  });

  test('22/12: BoJ já em 1,50% mesmo com o BIS atrasado; BCE ainda anunciado', async () => {
    jest.useFakeTimers({ now: dia('2026-12-22'), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    mockFontes(bce('2026-12-22', '2.5'));
    const b = await chamarApi();
    expect(b['Japão']).toMatchObject({ taxa_str: '1,50%', data: '2026-12-21', origem: 'decisao', status: 'live' });
    expect(b['Japão'].proxima_str).toBeUndefined();
    expect(b['Zona do Euro']).toMatchObject({ taxa_str: '2,50%', proxima_str: '2,75%' });
  });

  test('23/12: BCE vem da própria fonte, sem aviso de próxima', async () => {
    jest.useFakeTimers({ now: dia('2026-12-23'), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    mockFontes(bce('2026-12-23', '2.75'));
    const b = await chamarApi();
    expect(b['Zona do Euro']).toMatchObject({ taxa_str: '2,75%', origem: 'fonte' });
    expect(b['Zona do Euro'].proxima_str).toBeUndefined();
  });

  test('23/12 com o BIS fora do ar: Japão e China mostram a taxa em vigor', async () => {
    jest.useFakeTimers({ now: dia('2026-12-23'), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    mockFontes(bce('2026-12-23', '2.75'), true);
    const b = await chamarApi();
    expect(b['Japão']).toMatchObject({ taxa_str: '1,50%', data: '2026-12-21', origem: 'decisao', status: 'live' });
    expect(b['China']).toMatchObject({ taxa_str: '3,00%', data: '2026-12-21', origem: 'decisao', status: 'live' });
    expect(b['Reino Unido']).toMatchObject({ taxa_str: '4,00%', origem: 'fonte' });
  });

  test('05/01 com o BIS ainda fora: Japão segue em 1,50% até a reunião de 22/01, sem ficar desatualizado', async () => {
    jest.useFakeTimers({ now: dia('2027-01-05'), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    mockFontes(bce('2027-01-05', '2.75'), true);
    const b = await chamarApi();
    expect(b['Japão']).toMatchObject({ taxa_str: '1,50%', data: '2026-12-21', origem: 'decisao', status: 'live' });
    expect(b['China']).toMatchObject({ taxa_str: '3,00%', origem: 'decisao', status: 'live' });
  });

  test('22/01 com o BIS ainda fora: dia da reunião do BoJ, o Japão volta a ficar offline', async () => {
    jest.useFakeTimers({ now: dia('2027-01-22'), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    mockFontes(bce('2027-01-22', '2.75'), true);
    const b = await chamarApi();
    expect(b['Japão']).toMatchObject({ taxa_str: null, status: 'offline' });
    expect(b['China']).toMatchObject({ taxa_str: null, status: 'offline' });
  });
});
