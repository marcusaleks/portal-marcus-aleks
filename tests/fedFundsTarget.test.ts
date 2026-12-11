import { fetchFaixaFedFunds } from '../lib/fedFundsTarget';

type Obs = { date: string; value: string };
const ANTIGA = { data: '2026-12-09', inferior: 3.75, superior: 4 };
const NOVA = { data: '2026-12-10', inferior: 4, superior: 4.25 };
type Faixa = typeof ANTIGA;

const fred = (f: Faixa): [Obs, Obs] => [
  { date: f.data, value: f.inferior.toFixed(2) },
  { date: f.data, value: f.superior.toFixed(2) },
];
const ny = (f: Faixa) => ({ effectiveDate: f.data, targetRateFrom: f.inferior, targetRateTo: f.superior });

// null simula HTTP 503 na fonte.
function mockFontes(fredObs: [Obs, Obs] | null, nyItem: object | null) {
  const resp = (body: unknown) => ({ ok: body !== null, status: body === null ? 503 : 200, json: async () => body });
  global.fetch = jest.fn(async (url: string) => {
    if (url.includes('newyorkfed')) return resp(nyItem && { refRates: [nyItem] });
    return resp(fredObs && { observations: [fredObs[url.includes('DFEDTARL') ? 0 : 1]] });
  }) as any;
}

const original = global.fetch;
afterEach(() => { global.fetch = original; });

describe('fetchFaixaFedFunds', () => {
  test('FRED atrasada: usa o NY Fed (caso de 10/12/2026)', async () => {
    mockFontes(fred(ANTIGA), ny(NOVA));
    expect(await fetchFaixaFedFunds('k')).toEqual(NOVA);
  });
  test('NY Fed atrasado: usa a FRED', async () => {
    mockFontes(fred(NOVA), ny(ANTIGA));
    expect(await fetchFaixaFedFunds('k')).toEqual(NOVA);
  });
  test('FRED fora do ar: usa o NY Fed', async () => {
    mockFontes(null, ny(NOVA));
    expect(await fetchFaixaFedFunds('k')).toEqual(NOVA);
  });
  test('NY Fed fora do ar: usa a FRED', async () => {
    mockFontes(fred(NOVA), null);
    expect(await fetchFaixaFedFunds('k')).toEqual(NOVA);
  });
  test('sem chave da FRED: usa o NY Fed', async () => {
    mockFontes(fred(ANTIGA), ny(NOVA));
    expect(await fetchFaixaFedFunds(undefined)).toEqual(NOVA);
  });
  test('não mistura limites da FRED de datas diferentes', async () => {
    mockFontes([fred(ANTIGA)[0], fred(NOVA)[1]], ny(ANTIGA));
    expect(await fetchFaixaFedFunds('k')).toEqual(ANTIGA);
  });
  test('ignora payload inválido do NY Fed', async () => {
    mockFontes(fred(ANTIGA), { effectiveDate: '2026-12-10', targetRateFrom: 'NA', targetRateTo: 'NA' });
    expect(await fetchFaixaFedFunds('k')).toEqual(ANTIGA);
  });
  test('as duas fontes falham: lança erro', async () => {
    mockFontes(null, null);
    await expect(fetchFaixaFedFunds('k')).rejects.toThrow('FRED HTTP 503; NY Fed HTTP 503');
  });
});
