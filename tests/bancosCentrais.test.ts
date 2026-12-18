import { parseBisCsv, parseBceCsv, statusPorIdade, idadeEmDias, IDADE_MAXIMA_DIAS } from '../lib/bancosCentrais';
import handler from '../pages/api/bancos-centrais';

// Resposta real do BIS em 11/12/2026 (detail=dataonly).
const CSV_BIS = `FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE
D,CN,2026-12-04,3
D,CN,2026-12-08,3
D,JP,2026-12-04,1.25
D,JP,2026-12-08,1.25
`;
const HOJE = new Date('2026-12-11T15:00:00Z');

// Formato do ECB Data Portal (format=csvdata, detail=dataonly).
const CSV_BCE = `KEY,FREQ,REF_AREA,CURRENCY,PROVIDER_FM,INSTRUMENT_FM,PROVIDER_FM_ID,DATA_TYPE_FM,TIME_PERIOD,OBS_VALUE
FM.D.U2.EUR.4F.KR.DFR.LEV,D,U2,EUR,4F,KR,DFR,LEV,2026-12-11,2.0
`;

describe('parseBceCsv', () => {
  test('lê a data e a taxa', () => {
    expect(parseBceCsv(CSV_BCE)).toEqual({ data: '2026-12-11', valor: 2 });
  });
  test('cabeçalho inesperado lança erro', () => {
    expect(() => parseBceCsv('<html>erro</html>')).toThrow('cabeçalho');
  });
  test('sem observação válida devolve null', () => {
    expect(parseBceCsv('TIME_PERIOD,OBS_VALUE\n2026-12-11,NaN\n')).toBeNull();
  });
});

describe('parseBisCsv', () => {
  test('pega a observação mais recente de cada país', () => {
    expect(parseBisCsv(CSV_BIS)).toEqual({
      JP: { data: '2026-12-08', valor: 1.25 },
      CN: { data: '2026-12-08', valor: 3 },
    });
  });
  test('ignora valores vazios ou NaN e usa o último válido', () => {
    const csv = 'FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\nD,JP,2026-12-07,1.25\nD,JP,2026-12-08,NaN\nD,JP,2026-12-09,\n';
    expect(parseBisCsv(csv)).toEqual({ JP: { data: '2026-12-07', valor: 1.25 } });
  });
  test('cabeçalho inesperado lança erro', () => {
    expect(() => parseBisCsv('<html>erro</html>')).toThrow('cabeçalho');
  });
});

describe('statusPorIdade', () => {
  test('dado recente é live', () => {
    expect(statusPorIdade('2026-12-08', HOJE)).toBe('live');
  });
  test('no limite ainda é live; um dia a mais é desatualizado', () => {
    expect(idadeEmDias('2026-12-01', HOJE)).toBe(IDADE_MAXIMA_DIAS);
    expect(statusPorIdade('2026-12-01', HOJE)).toBe('live');
    expect(statusPorIdade('2026-11-30', HOJE)).toBe('desatualizado');
  });
  test('série parada em 2023 (caso FRED/OCDE) é desatualizado', () => {
    expect(statusPorIdade('2023-12-01', HOJE)).toBe('desatualizado');
  });
  test('sem data é offline', () => {
    expect(statusPorIdade(null, HOJE)).toBe('offline');
    expect(statusPorIdade('lixo', HOJE)).toBe('offline');
  });
});

// ---- API completa, com todas as fontes simuladas ----

type Fontes = { fred: string; nyFed: string; boe: string | null; bis: string | null; bce?: string | null };

const boeCsv = (data: string) => `SERIES DESCRIPTION\n\nDATE,IUDBEDR\n${data},4.00\n`;

function mockFontes(f: Fontes) {
  const ok = (body: string) => ({ ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) });
  const falha = { ok: false, status: 503, text: async () => '', json: async () => ({}) };
  global.fetch = jest.fn(async (url: string) => {
    if (url.includes('stats.bis.org')) return f.bis === null ? falha : ok(f.bis);
    if (url.includes('data-api.ecb.europa.eu')) return f.bce ? ok(f.bce) : falha;
    if (url.includes('newyorkfed')) {
      return ok(JSON.stringify({ refRates: [{ effectiveDate: f.nyFed, targetRateFrom: 4, targetRateTo: 4.25 }] }));
    }
    if (url.includes('bankofengland')) return f.boe === null ? falha : ok(boeCsv(f.boe));
    const valor = url.includes('DFEDTARL') ? '4.00' : url.includes('DFEDTARU') ? '4.25' : '2.00';
    return ok(JSON.stringify({ observations: [{ date: f.fred, value: valor }] }));
  }) as any;
}

let cabecalhos: Record<string, string> = {};

async function chamarApi() {
  let corpo: any;
  cabecalhos = {};
  const res: any = {
    setHeader: jest.fn((k: string, v: string) => { cabecalhos[k] = v; }),
    status: jest.fn(() => res),
    json: jest.fn((b) => { corpo = b; return res; }),
  };
  await handler({} as any, res);
  return corpo.bancos as Array<{ pais: string; banco: string; taxa_str: string | null; data: string | null; tipo: string; status: string }>;
}

const original = global.fetch;
const chaveOriginal = process.env.FRED_API_KEY;
beforeEach(() => {
  jest.useFakeTimers({ now: HOJE, doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
  process.env.FRED_API_KEY = 'k';
});
afterEach(() => {
  jest.useRealTimers();
  global.fetch = original;
  process.env.FRED_API_KEY = chaveOriginal;
});

describe('GET /api/bancos-centrais', () => {
  test('Japão e China vêm do BIS, diários e sem selo proxy', async () => {
    mockFontes({ fred: '2026-12-10', nyFed: '2026-12-10', boe: '10 Dec 2026', bis: CSV_BIS });
    const bancos = await chamarApi();
    const jp = bancos.find((b) => b.pais === 'Japão')!;
    const cn = bancos.find((b) => b.pais === 'China')!;
    expect(jp).toMatchObject({ banco: 'Bank of Japan', taxa_str: '1,25%', data: '2026-12-08', tipo: 'oficial_diaria', status: 'live' });
    expect(cn).toMatchObject({ banco: 'PBoC (LPR 1 ano)', taxa_str: '3,00%', data: '2026-12-08', tipo: 'oficial_diaria', status: 'live' });
    expect(bancos.every((b) => b.tipo === 'oficial_diaria')).toBe(true);
    expect(bancos.every((b) => b.status === 'live')).toBe(true);
    // As séries congeladas da OCDE não são mais consultadas.
    const urls = (global.fetch as jest.Mock).mock.calls.map((c) => c[0] as string);
    expect(urls.some((u) => u.includes('IRSTCB01'))).toBe(false);
  });

  test('qualquer banco com dado antigo demais vira desatualizado, não live', async () => {
    const bisAntigo = 'FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\nD,JP,2026-12-08,1.25\nD,CN,2026-10-20,3\n';
    mockFontes({ fred: '2026-09-01', nyFed: '2026-09-01', boe: '20 Nov 2026', bis: bisAntigo });
    const status = Object.fromEntries((await chamarApi()).map((b) => [b.pais, b.status]));
    expect(status).toEqual({
      EUA: 'desatualizado',
      'Zona do Euro': 'desatualizado',
      'Reino Unido': 'desatualizado',
      Japão: 'live',
      China: 'desatualizado',
    });
  });

  test('BIS fora do ar: Japão e China ficam offline, sem valor', async () => {
    mockFontes({ fred: '2026-12-10', nyFed: '2026-12-10', boe: '10 Dec 2026', bis: null });
    const bancos = await chamarApi();
    for (const pais of ['Japão', 'China']) {
      expect(bancos.find((b) => b.pais === pais)).toMatchObject({ taxa_str: null, status: 'offline' });
    }
  });

  test('sem FRED_API_KEY e com o BCE fora do ar: só o BCE fica offline', async () => {
    delete process.env.FRED_API_KEY;
    mockFontes({ fred: '2026-12-10', nyFed: '2026-12-10', boe: '10 Dec 2026', bis: CSV_BIS, bce: null });
    const status = Object.fromEntries((await chamarApi()).map((b) => [b.pais, b.status]));
    expect(status).toEqual({ EUA: 'live', 'Zona do Euro': 'offline', 'Reino Unido': 'live', Japão: 'live', China: 'live' });
  });

  test('BCE vem do ECB Data Portal, sem precisar da FRED_API_KEY', async () => {
    delete process.env.FRED_API_KEY;
    mockFontes({ fred: '2026-12-10', nyFed: '2026-12-10', boe: '10 Dec 2026', bis: CSV_BIS, bce: CSV_BCE });
    const bce = (await chamarApi()).find((b) => b.pais === 'Zona do Euro')!;
    expect(bce).toMatchObject({ banco: 'BCE (depósito)', taxa_str: '2,00%', data: '2026-12-11', status: 'live' });
  });

  test('BCE fora do ar: usa a FRED como reserva', async () => {
    mockFontes({ fred: '2026-12-10', nyFed: '2026-12-10', boe: '10 Dec 2026', bis: CSV_BIS, bce: null });
    const bce = (await chamarApi()).find((b) => b.pais === 'Zona do Euro')!;
    expect(bce).toMatchObject({ taxa_str: '2,00%', data: '2026-12-10', status: 'live' });
  });

  test('BoE fora do ar: Reino Unido usa a Bank Rate do BIS como reserva', async () => {
    const bisComGb = `${CSV_BIS}D,GB,2026-12-08,4\n`;
    mockFontes({ fred: '2026-12-10', nyFed: '2026-12-10', boe: null, bis: bisComGb });
    const uk = (await chamarApi()).find((b) => b.pais === 'Reino Unido')!;
    expect(uk).toMatchObject({ banco: 'Bank of England', taxa_str: '4,00%', data: '2026-12-08', status: 'live' });
  });

  test('BoE oficial tem prioridade sobre o BIS', async () => {
    const bisComGb = `${CSV_BIS}D,GB,2026-12-08,3.75\n`;
    mockFontes({ fred: '2026-12-10', nyFed: '2026-12-10', boe: '10 Dec 2026', bis: bisComGb });
    const uk = (await chamarApi()).find((b) => b.pais === 'Reino Unido')!;
    expect(uk).toMatchObject({ taxa_str: '4,00%', data: '2026-12-10' });
  });

  test('BoE e BIS fora do ar: Reino Unido offline e cache curto no CDN', async () => {
    mockFontes({ fred: '2026-12-10', nyFed: '2026-12-10', boe: null, bis: null });
    const uk = (await chamarApi()).find((b) => b.pais === 'Reino Unido')!;
    expect(uk).toMatchObject({ taxa_str: null, status: 'offline' });
    expect(cabecalhos['Cache-Control']).toContain('s-maxage=60');
  });

  test('todas as fontes no ar: cache de 5 min no CDN', async () => {
    mockFontes({ fred: '2026-12-10', nyFed: '2026-12-10', boe: '10 Dec 2026', bis: CSV_BIS });
    await chamarApi();
    expect(cabecalhos['Cache-Control']).toContain('s-maxage=300');
  });
});
