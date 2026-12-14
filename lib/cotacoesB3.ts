import type { MarketHoliday } from './marketHolidays';

// Cotações B3 (ações, FIIs e Ibovespa) — decisão de 14/12/2026.
//
// O plano grátis da BRAPI aceita só 1 ativo por requisição (1.000 req/mês,
// cotação renovada a cada ~30 min). O lote de 18 símbolos do PR #255 só
// funcionou durante o teste de 100 requisições do plano Pro; depois disso
// toda chamada voltava 400 (QUOTES_PER_REQUEST_EXCEEDED) e o portal mostrava
// o fallback estático. Com 18 requisições por atualização, a BRAPI grátis
// só comportaria 2 atualizações por dia.
//
// Fonte principal passa a ser o Yahoo Finance (`.SA`), sem chave, com atraso
// típico de ~15 min na B3. A BRAPI fica só como reserva do Ibovespa
// (1 requisição, só quando o Yahoo falha). O cache de borda da Vercel em
// /api/market é a "tabela única": 5 min durante o pregão, até 60 min fora.

export type EstadoPregao = 'aberto' | 'fechado';

// Brasília é UTC-3 fixo (sem horário de verão desde 2019).
const OFFSET_BRASILIA_MS = 3 * 60 * 60 * 1000;

// Janela tratada como pregão: 10h00–18h30 de Brasília. Cobre as duas grades
// da B3 (fechamento às 17h ou às 18h, conforme o horário de verão dos EUA)
// e o leilão de fechamento.
const ABERTURA_MIN = 10 * 60;
const FECHAMENTO_MIN = 18 * 60 + 30;

const CACHE_PREGAO_S = 300; // 5 min
const CACHE_FORA_S = 3600; // 60 min
const CACHE_MINIMO_S = 60;

function partesBrasilia(agora: number) {
  const d = new Date(agora - OFFSET_BRASILIA_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    diaSemana: d.getUTCDay(),
    data: `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`,
    minutos: d.getUTCHours() * 60 + d.getUTCMinutes(),
    segundos: d.getUTCSeconds(),
  };
}

// Dia útil da B3: segunda a sexta e fora dos dias "Fechado" de
// public/feriados-b3.md.
function diaDeNegociacao(agora: number, feriadosB3: MarketHoliday[]): boolean {
  const { diaSemana, data } = partesBrasilia(agora);
  if (diaSemana === 0 || diaSemana === 6) return false;
  return !feriadosB3.some((f) => f.date === data && f.tipo.trim().toLowerCase() === 'fechado');
}

export function estadoPregaoB3(agora: number, feriadosB3: MarketHoliday[]): EstadoPregao {
  if (!diaDeNegociacao(agora, feriadosB3)) return 'fechado';
  const { minutos } = partesBrasilia(agora);
  return minutos >= ABERTURA_MIN && minutos < FECHAMENTO_MIN ? 'aberto' : 'fechado';
}

// Segundos de cache de borda para /api/market. Fora do pregão o cache é de
// até 60 min, mas nunca passa da abertura do mesmo dia: às 9h50 de um dia
// útil ele dura só até as 10h, para a primeira cotação do dia não esperar.
export function segundosDeCacheB3(agora: number, feriadosB3: MarketHoliday[]): number {
  if (estadoPregaoB3(agora, feriadosB3) === 'aberto') return CACHE_PREGAO_S;
  const { minutos, segundos } = partesBrasilia(agora);
  if (diaDeNegociacao(agora, feriadosB3) && minutos < ABERTURA_MIN) {
    const ateAbertura = (ABERTURA_MIN - minutos) * 60 - segundos;
    return Math.max(CACHE_MINIMO_S, Math.min(CACHE_FORA_S, ateAbertura));
  }
  return CACHE_FORA_S;
}

export function cacheControlB3(agora: number, feriadosB3: MarketHoliday[]): string {
  const s = segundosDeCacheB3(agora, feriadosB3);
  // stale-while-revalidate curto no pregão, para não servir cotação velha
  // por muito tempo depois que o cache vence.
  const swr = s === CACHE_PREGAO_S ? 60 : s;
  return `s-maxage=${s}, stale-while-revalidate=${swr}`;
}

// Símbolo no Yahoo Finance: ações e FIIs da B3 levam o sufixo `.SA`; o
// Ibovespa é `^BVSP` nas duas fontes.
export function simboloYahoo(simbolo: string): string {
  return simbolo.startsWith('^') ? simbolo : `${simbolo}.SA`;
}

// Mesmo critério de pages/api/market.ts: no endpoint v8/chart com range=5d,
// o fechamento anterior confiável é a penúltima barra de close[].
export function fechamentoAnteriorDaSerie(result: any): number | undefined {
  const closes: (number | null)[] = result?.indicators?.quote?.[0]?.close ?? [];
  const valid = closes.filter((c): c is number => typeof c === 'number');
  if (valid.length < 2) return undefined;
  return valid[valid.length - 2];
}

export type CotacaoB3 = {
  symbol: string;
  shortName: string;
  longName: string;
  currency: string;
  regularMarketPrice: number;
  regularMarketDayHigh: number | null;
  regularMarketDayLow: number | null;
  regularMarketDayRange: string | null;
  regularMarketChange: number;
  regularMarketChangePercent: number;
  regularMarketTime: string | null;
  regularMarketVolume: number | null;
  regularMarketPreviousClose: number;
  regularMarketOpen: number | null;
  logourl: string;
  status: 'live';
  fonte: 'yahoo' | 'brapi';
};

// Converte a resposta do Yahoo (v8/finance/chart) no mesmo formato que a
// BRAPI devolvia, que é o que os cards já leem. Devolve null se faltar
// preço ou fechamento anterior.
export function cotacaoDoYahoo(
  simbolo: string,
  chart: any,
  info: { name: string; logo: string }
): CotacaoB3 | null {
  const result = chart?.chart?.result?.[0];
  const meta = result?.meta;
  const preco = meta?.regularMarketPrice;
  if (typeof preco !== 'number' || !Number.isFinite(preco) || preco <= 0) return null;
  const anterior = fechamentoAnteriorDaSerie(result) ?? meta.chartPreviousClose ?? meta.previousClose;
  if (typeof anterior !== 'number' || anterior <= 0) return null;

  const variacao = preco - anterior;
  // Antes da abertura o Yahoo devolve máxima, mínima e volume do dia como 0
  // (visto na prévia de 14/12/2026). 0 vira null para os cards não
  // mostrarem zero como se fosse dado.
  const positivo = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null);
  const maxima = positivo(meta.regularMarketDayHigh);
  const minima = positivo(meta.regularMarketDayLow);
  const hora = typeof meta.regularMarketTime === 'number'
    ? new Date(meta.regularMarketTime * 1000).toISOString()
    : null;

  return {
    symbol: simbolo,
    shortName: simbolo,
    longName: info.name,
    currency: meta.currency ?? 'BRL',
    regularMarketPrice: preco,
    regularMarketDayHigh: maxima,
    regularMarketDayLow: minima,
    regularMarketDayRange: maxima !== null && minima !== null ? `${minima.toFixed(2)} - ${maxima.toFixed(2)}` : null,
    regularMarketChange: variacao,
    regularMarketChangePercent: (variacao / anterior) * 100,
    regularMarketTime: hora,
    regularMarketVolume: positivo(meta.regularMarketVolume),
    regularMarketPreviousClose: anterior,
    regularMarketOpen: null,
    logourl: info.logo,
    status: 'live',
    fonte: 'yahoo',
  };
}
