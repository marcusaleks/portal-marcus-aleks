// Taxas básicas de política monetária: fonte BIS e regra de idade dos dados.
//
// Japão e China vinham das séries mensais da OCDE na FRED
// (IRSTCB01JPM156N / IRSTCB01CNM156N), que pararam em jan/2024. Agora usamos
// a base "Central bank policy rates" (WS_CBPOL) do BIS: diária, pública e
// sem chave.
// - JP: taxa-alvo da call overnight sem garantia do BoJ.
// - CN: o BIS usa a Loan Prime Rate de 1 ano desde 20/08/2019, a taxa que
//   o portal mostra para a China (escolha do Marcus).
// - GB: Bank Rate. Só entra como reserva: a fonte principal do Reino Unido é
//   a série IUDBEDR do próprio Bank of England (pages/api/bancos-centrais.ts).

export type Observacao = { data: string; valor: number }; // data ISO "YYYY-MM-DD"

export type StatusTaxa = 'live' | 'desatualizado' | 'offline';

export type PaisBis = 'JP' | 'CN' | 'GB';

const PAISES_BIS: readonly string[] = ['JP', 'CN', 'GB'];

// O BIS publica com alguns dias úteis de atraso (em 11/12/2026 a última
// observação era de 08/12), e feriados longos somam mais alguns dias.
// Acima disso o dado deixa de ser "live".
export const IDADE_MAXIMA_DIAS = 10;

const BIS_URL =
  'https://stats.bis.org/api/v1/data/WS_CBPOL/D.JP+CN+GB?lastNObservations=5&detail=dataonly&format=csv';
const TIMEOUT_MS = 4000;

/** Dias corridos entre a data da observação e `agora` (UTC). */
export function idadeEmDias(dataIso: string, agora: Date): number {
  const [a, m, d] = dataIso.split('-').map(Number);
  const hoje = Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate());
  return Math.floor((hoje - Date.UTC(a, m - 1, d)) / 86_400_000);
}

/** live se recente, desatualizado se antiga demais, offline se não há dado. */
export function statusPorIdade(dataIso: string | null | undefined, agora: Date): StatusTaxa {
  if (!dataIso || !/^\d{4}-\d{2}-\d{2}$/.test(dataIso)) return 'offline';
  return idadeEmDias(dataIso, agora) > IDADE_MAXIMA_DIAS ? 'desatualizado' : 'live';
}

/**
 * Lê o CSV "dataonly" do BIS (FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE) e devolve
 * a observação válida mais recente de cada país.
 */
export function parseBisCsv(csv: string): Partial<Record<PaisBis, Observacao>> {
  const linhas = csv.trim().split(/\r?\n/);
  const cab = (linhas.shift() ?? '').split(',').map((c) => c.trim());
  const iPais = cab.indexOf('REF_AREA');
  const iData = cab.indexOf('TIME_PERIOD');
  const iValor = cab.indexOf('OBS_VALUE');
  if (iPais < 0 || iData < 0 || iValor < 0) throw new Error('BIS: cabeçalho inesperado');

  const out: Partial<Record<PaisBis, Observacao>> = {};
  for (const linha of linhas) {
    const cols = linha.split(',').map((c) => c.trim());
    const pais = cols[iPais] as PaisBis;
    const data = cols[iData];
    const valor = parseFloat(cols[iValor]);
    if (!PAISES_BIS.includes(pais) || !/^\d{4}-\d{2}-\d{2}$/.test(data) || !Number.isFinite(valor)) {
      continue;
    }
    const atual = out[pais];
    if (!atual || data > atual.data) out[pais] = { data, valor };
  }
  return out;
}

/** Nunca lança: em falha devolve objeto vazio (os países ficam offline). */
export async function fetchTaxasBis(): Promise<Partial<Record<PaisBis, Observacao>>> {
  try {
    const r = await fetch(BIS_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error(`BIS HTTP ${r.status}`);
    return parseBisCsv(await r.text());
  } catch {
    return {};
  }
}

// ---- BCE: taxa da facilidade de depósito, direto do BCE ----
//
// Antes vinha só da FRED (ECBDFR), que exige FRED_API_KEY; sem a chave no
// ambiente da Vercel o BCE aparecia sempre como "—". O ECB Data Portal é a
// fonte oficial, pública e sem chave. A FRED fica como reserva.

const BCE_URL =
  'https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?lastNObservations=1&detail=dataonly&format=csvdata';

function separarCsv(linha: string): string[] {
  return linha.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
}

/** Lê o CSV do ECB Data Portal e devolve a observação mais recente. */
export function parseBceCsv(csv: string): Observacao | null {
  const linhas = csv.trim().split(/\r?\n/);
  const cab = separarCsv(linhas.shift() ?? '');
  const iData = cab.indexOf('TIME_PERIOD');
  const iValor = cab.indexOf('OBS_VALUE');
  if (iData < 0 || iValor < 0) throw new Error('BCE: cabeçalho inesperado');

  let melhor: Observacao | null = null;
  for (const linha of linhas) {
    const cols = separarCsv(linha);
    const data = cols[iData];
    const valor = parseFloat(cols[iValor]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !Number.isFinite(valor)) continue;
    if (!melhor || data > melhor.data) melhor = { data, valor };
  }
  return melhor;
}

/** Nunca lança: em falha devolve null (o chamador tenta a reserva). */
export async function fetchTaxaBce(): Promise<Observacao | null> {
  try {
    const r = await fetch(BCE_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error(`BCE HTTP ${r.status}`);
    return parseBceCsv(await r.text());
  } catch {
    return null;
  }
}
