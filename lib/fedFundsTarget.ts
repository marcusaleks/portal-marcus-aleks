// Faixa-alvo dos Fed Funds vigente, combinando duas fontes oficiais.
//
// Nenhuma delas basta sozinha:
// - FRED (DFEDTARL/DFEDTARU): normalmente publica no próprio dia, mas pode
//   atrasar (em dez/2026 ficou parada em 09/12 após a alta vigente em 10/12).
// - NY Fed (EFFR): traz a faixa-alvo com a data de vigência, mas só publica
//   na manhã do dia útil seguinte.
//
// Consultamos ambas e usamos a observação com a data mais recente. Se uma
// falhar, a outra responde.

export type FaixaFedFunds = {
  data: string; // ISO "YYYY-MM-DD" (data da observação)
  inferior: number;
  superior: number;
};

const NYFED_URL = 'https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json';
const TIMEOUT_MS = 4000;

async function fetchJson(url: string, fonte: string): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`${fonte} HTTP ${r.status}`);
  return r.json();
}

function validar(faixa: FaixaFedFunds, fonte: string): FaixaFedFunds {
  const ok =
    /^\d{4}-\d{2}-\d{2}$/.test(faixa.data) &&
    Number.isFinite(faixa.inferior) &&
    Number.isFinite(faixa.superior) &&
    faixa.inferior <= faixa.superior;
  if (!ok) throw new Error(`payload inesperado de ${fonte}`);
  return faixa;
}

async function fetchFred(apiKey: string | undefined): Promise<FaixaFedFunds> {
  if (!apiKey) throw new Error('FRED_API_KEY não configurada');
  const [lower, upper] = await Promise.all(
    ['DFEDTARL', 'DFEDTARU'].map(async (id) => {
      const json = await fetchJson(
        `https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${apiKey}&file_type=json&sort_order=desc&limit=1`,
        'FRED',
      );
      return json?.observations?.[0];
    }),
  );
  // Limites de datas diferentes formariam uma faixa que nunca existiu.
  if (lower?.date !== upper?.date) throw new Error('FRED: limites com datas divergentes');
  return validar(
    { data: upper?.date, inferior: parseFloat(lower?.value), superior: parseFloat(upper?.value) },
    'FRED',
  );
}

async function fetchNyFed(): Promise<FaixaFedFunds> {
  const item = (await fetchJson(NYFED_URL, 'NY Fed'))?.refRates?.[0];
  return validar(
    { data: item?.effectiveDate, inferior: item?.targetRateFrom, superior: item?.targetRateTo },
    'NY Fed',
  );
}

/** Lança erro apenas se as duas fontes falharem. */
export async function fetchFaixaFedFunds(apiKey: string | undefined): Promise<FaixaFedFunds> {
  const resultados = await Promise.allSettled([fetchFred(apiKey), fetchNyFed()]);
  const faixas = resultados.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (faixas.length === 0) {
    throw new Error(
      resultados
        .map((r) => (r.status === 'rejected' ? r.reason?.message ?? 'erro desconhecido' : ''))
        .join('; '),
    );
  }
  // Datas ISO ordenam lexicograficamente; no empate, prevalece a FRED.
  return faixas.reduce((a, b) => (b.data > a.data ? b : a));
}
