import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'fs';
import path from 'path';
import { parseHolidaysMarkdown, type MarketHoliday } from '../../lib/marketHolidays';
import { cacheControlB3, cotacaoDoYahoo, simboloYahoo } from '../../lib/cotacoesB3';

const YAHOO_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
};

// result.meta.previousClose vem null no endpoint v8/chart; chartPreviousClose
// não é "fechamento de ontem" quando range=5d — é o fechamento anterior ao
// INÍCIO da janela de 5 dias (ou seja, de ~6 dias atrás), o que infla a
// variação calculada em várias vezes. O fechamento de ontem confiável é a
// penúltima barra de close[] da própria série retornada.
function previousCloseFromSeries(result: any): number | undefined {
  const closes: (number | null)[] = result?.indicators?.quote?.[0]?.close ?? [];
  const valid = closes.filter((c): c is number => c !== null && c !== undefined);
  if (valid.length < 2) return undefined;
  return valid[valid.length - 2];
}

async function fetchYahooIndex(symbol: string, defaultPrice: number, defaultChange: number) {
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`, {
      headers: YAHOO_HEADERS,
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) throw new Error();
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const meta = result?.meta;
    if (!meta) throw new Error();
    const price = meta.regularMarketPrice ?? defaultPrice;
    const previousClose = previousCloseFromSeries(result) ?? meta.previousClose ?? (price / (1 + defaultChange / 100));
    const pctChange = previousClose ? ((price - previousClose) / previousClose) * 100 : defaultChange;
    return { price, pctChange };
  } catch {
    return { price: defaultPrice, pctChange: defaultChange, status: 'offline' };
  }
}

// Busca histórico de ~3 meses e calcula um score de momentum (0-100,
// mesma escala do vixToScore) a partir da distância do preço atual à
// média móvel de 50 pregões. Usado SÓ para o Brasil (ver comentário em
// vixToScore sobre a decisão de 10/12/2026): o VIX_BR (^BVSPVIX) tem
// histórico curto demais no Yahoo Finance (só 5 dias, índice lançado em
// 2024) para qualquer tentativa de MM125, mas o Ibovespa em si tem
// histórico de sobra — por isso MM50 sozinha, não MM50+MM125 como seria
// o ideal.
async function fetchYahooMomentumScore(symbol: string): Promise<number | null> {
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=3mo&interval=1d`, {
      headers: YAHOO_HEADERS,
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const closes: (number | null)[] = data?.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? [];
    const valid = closes.filter((c): c is number => c !== null && c !== undefined);
    if (valid.length < 40) return null; // MM50 pouco confiável com menos de ~40 pregões
    const price = valid[valid.length - 1];
    const window = valid.slice(-50);
    const mm50 = window.reduce((a, b) => a + b, 0) / window.length;
    const dist = (price - mm50) / mm50;
    const clamped = Math.max(-0.10, Math.min(0.10, dist));
    return Math.round(((clamped + 0.10) / 0.20) * 100);
  } catch {
    return null;
  }
}

async function fetchYahooCurrency(symbol: string, defaultBid: number, defaultChange: number) {
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`, {
      headers: YAHOO_HEADERS,
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) throw new Error();
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const meta = result?.meta;
    if (!meta) throw new Error();
    const bid = meta.regularMarketPrice ?? defaultBid;
    const previousClose = previousCloseFromSeries(result) ?? meta.previousClose ?? defaultBid;
    const pctChange = previousClose ? ((bid - previousClose) / previousClose) * 100 : defaultChange;
    const high = meta.regularMarketDayHigh ?? bid;
    const low = meta.regularMarketDayLow ?? bid;
    return {
      bid: bid.toFixed(4),
      pctChange: pctChange.toFixed(2),
      high: high.toFixed(4),
      low: low.toFixed(4),
      status: 'live' as const
    };
  } catch {
    return {
      bid: defaultBid.toFixed(2),
      pctChange: defaultChange.toFixed(2),
      high: defaultBid.toFixed(2),
      low: defaultBid.toFixed(2),
      status: 'offline' as const
    };
  }
}

async function fetchYahooIntraday(symbol: string) {
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=15m`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
      },
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    if (!result || !result.indicators?.quote?.[0]?.close) return null;
    
    // Extrai apenas os preços de fechamento, removendo os nulls
    const closeArray = result.indicators.quote[0].close.filter((v: number | null) => v !== null);
    
    // Insere o fechamento anterior no início para que o gráfico reflita a queda/alta desde o D-1
    if (result.meta?.chartPreviousClose) {
      closeArray.unshift(result.meta.chartPreviousClose);
    }
    
    return closeArray;
  } catch {
    return null;
  }
}

function loadFeriadosB3(): MarketHoliday[] {
  try {
    const filePath = path.join(process.cwd(), 'public', 'feriados-b3.md');
    return parseHolidaysMarkdown(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return [];
  }
}

// Cotação de um ativo da B3 pelo Yahoo Finance (`.SA`). null em falha.
async function fetchYahooB3(symbol: string, info: { name: string; logo: string }) {
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simboloYahoo(symbol))}?range=5d&interval=1d`, {
      headers: YAHOO_HEADERS,
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    return cotacaoDoYahoo(symbol, await res.json(), info);
  } catch {
    return null;
  }
}

// Reserva só do Ibovespa pela BRAPI grátis: 1 ativo = 1 requisição, e só
// quando o Yahoo falha. Token só no header Authorization (Lei MAD).
async function fetchBrapiIbovespa(token: string | undefined) {
  if (!token) return null;
  try {
    const res = await fetch('https://brapi.dev/api/quote/%5EBVSP', {
      signal: AbortSignal.timeout(6000),
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) {
      console.error('[B3] BRAPI reserva do Ibovespa:', res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const r = data?.results?.[0];
    if (typeof r?.regularMarketPrice !== 'number') return null;
    return { ...r, status: 'live', fonte: 'brapi' };
  } catch (err) {
    console.error('[B3] BRAPI reserva do Ibovespa falhou:', err);
    return null;
  }
}

function loadCurvaDI() {
  try {
    const filePath = path.join(process.cwd(), 'public', 'data', 'curva_di.json');
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return {
      asOf: null,
      items: [
        { label: 'DI 1 ano', vertice_du: 252, taxa: 0, taxa_str: '--' },
        { label: 'DI 2 anos', vertice_du: 504, taxa: 0, taxa_str: '--' },
        { label: 'DI 5 anos', vertice_du: 1260, taxa: 0, taxa_str: '--' },
        { label: 'DI 10 anos', vertice_du: 2520, taxa: 0, taxa_str: '--' },
      ]
    };
  }
}

function loadTreasuries() {
  try {
    const filePath = path.join(process.cwd(), 'public', 'data', 'treasuries.json');
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return {
      asOf: null,
      items: [
        { series_id: 'DGS1MO', label: 'T-Bill 1 mês', taxa: null, taxa_str: '--' },
        { series_id: 'DGS2', label: 'T-Note 2 anos', taxa: null, taxa_str: '--' },
        { series_id: 'DGS10', label: 'T-Note 10 anos', taxa: null, taxa_str: '--' },
        { series_id: 'DGS30', label: 'T-Bond 30 anos', taxa: null, taxa_str: '--' },
        { series_id: 'T5YIE', label: 'Breakeven 5a (TIPS)', taxa: null, taxa_str: '--' },
        { series_id: 'T10YIE', label: 'Breakeven 10a (TIPS)', taxa: null, taxa_str: '--' },
      ],
      spread_10a_2a_pb: null,
      inflation: [
        { series_id: 'CPIAUCSL', label: 'CPI 12m (realizado)', valor: null, valor_str: '--' },
        { series_id: 'MICH', label: 'Expectativa CPI 12m (Michigan)', valor: null, valor_str: '--' },
      ]
    };
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).end();

  // Cache de borda da Vercel: é a "tabela única" de cotações. Visitantes
  // leem o cache; só quando ele vence esta rota chama as fontes. 5 min
  // durante o pregão da B3, até 60 min fora dele (ver lib/cotacoesB3.ts).
  // Antes era 15 min fixos para poupar a cota da BRAPI, que deixou de ser a
  // fonte principal em 14/12/2026.
  res.setHeader('Cache-Control', cacheControlB3(Date.now(), loadFeriadosB3()));

  const token = process.env.BRAPI_TOKEN;
  const symbols = [
    '^BVSP', 'AXIA3', 'BBAS3', 'BBDC3', 'BBSE3', 'CMIG4', 'CSMG3',
    'ISAE4', 'ITSA4', 'ITUB4', 'MXRF11', 'PETR4', 'PMLL11', 'ROMI3', 
    'VALE3', 'VISC11', 'VIVT3', 'XPML11'
  ];

  const DEFAULT_STOCK_METADATA: Record<string, { name: string; price: number; changePercent: number; logo: string }> = {
    '^BVSP': { name: 'Ibovespa', price: 176453, changePercent: -1.07, logo: '' },
    'AXIA3': { name: 'Axia Value FIP', price: 14.22, changePercent: 0.45, logo: 'https://icons.brapi.dev/icons/AXIA3.svg' },
    'BBAS3': { name: 'Banco do Brasil SA', price: 27.65, changePercent: 1.88, logo: 'https://icons.brapi.dev/icons/BBAS3.svg' },
    'BBDC3': { name: 'Banco Bradesco SA ON', price: 12.45, changePercent: -0.56, logo: 'https://icons.brapi.dev/icons/BBDC3.svg' },
    'BBSE3': { name: 'BB Seguridade ON', price: 33.12, changePercent: 0.12, logo: 'https://icons.brapi.dev/icons/BBSE3.svg' },
    'CMIG4': { name: 'Cemig PN', price: 11.20, changePercent: -1.15, logo: 'https://icons.brapi.dev/icons/CMIG4.svg' },
    'CSMG3': { name: 'Copasa ON', price: 21.80, changePercent: 2.34, logo: 'https://icons.brapi.dev/icons/CSMG3.svg' },
    'ISAE4': { name: 'Isa Energia PN', price: 10.15, changePercent: -0.22, logo: 'https://icons.brapi.dev/icons/ISAE4.svg' },
    'ITSA4': { name: 'Itausa PN', price: 10.45, changePercent: 0.58, logo: 'https://icons.brapi.dev/icons/ITSA4.svg' },
    'ITUB4': { name: 'Itau Unibanco PN', price: 39.70, changePercent: -1.73, logo: 'https://icons.brapi.dev/icons/ITUB4.svg' },
    'MXRF11': { name: 'Maxi Renda FII', price: 10.12, changePercent: 0.10, logo: 'https://icons.brapi.dev/icons/MXRF11.svg' },
    'PETR4': { name: 'Petrobras PN', price: 45.47, changePercent: 1.04, logo: 'https://icons.brapi.dev/icons/PETR4.svg' },
    'PMLL11': { name: 'Polo Malls FII', price: 98.50, changePercent: -0.45, logo: 'https://icons.brapi.dev/icons/PMLL11.svg' },
    'ROMI3': { name: 'Indústrias Romi ON', price: 11.85, changePercent: -2.34, logo: 'https://icons.brapi.dev/icons/ROMI3.svg' },
    'VALE3': { name: 'Vale SA ON', price: 83.50, changePercent: 0.76, logo: 'https://icons.brapi.dev/icons/VALE3.svg' },
    'VISC11': { name: 'Vinci Shopping FII', price: 118.20, changePercent: 0.25, logo: 'https://icons.brapi.dev/icons/VISC11.svg' },
    'VIVT3': { name: 'Telefonica Brasil ON', price: 51.40, changePercent: -0.78, logo: 'https://icons.brapi.dev/icons/VIVT3.svg' },
    'XPML11': { name: 'XP Malls FII', price: 112.45, changePercent: 0.65, logo: 'https://icons.brapi.dev/icons/XPML11.svg' }
  };

  // Fallback por símbolo, usado quando a BRAPI falha (cota mensal excedida,
  // rate limit, timeout etc.) para o lote inteiro ou quando um símbolo
  // específico não vem no payload de retorno.
  function fallbackQuote(symbol: string) {
    const meta = DEFAULT_STOCK_METADATA[symbol];
    if (!meta) return null;
    return {
      symbol,
      shortName: symbol,
      longName: meta.name,
      currency: 'BRL',
      regularMarketPrice: meta.price,
      regularMarketDayHigh: meta.price,
      regularMarketDayLow: meta.price,
      regularMarketDayRange: `${meta.price.toFixed(2)} - ${meta.price.toFixed(2)}`,
      regularMarketChange: meta.price * (meta.changePercent / 100),
      regularMarketChangePercent: meta.changePercent,
      regularMarketTime: null,
      marketCap: 5000000000,
      regularMarketVolume: 120000,
      regularMarketPreviousClose: meta.price / (1 + meta.changePercent / 100),
      regularMarketOpen: meta.price,
      logourl: meta.logo,
      status: 'offline'
    };
  }

  try {
    // Ações, FIIs e Ibovespa pelo Yahoo Finance, 1 chamada por símbolo em
    // paralelo (o Yahoo não tem cota publicada). A BRAPI grátis aceita só
    // 1 ativo por requisição (o lote de 18 do PR #255 passou a voltar 400
    // quando acabou o teste do plano Pro), então fica só de reserva do
    // Ibovespa. Símbolo que falhar cai no fallback estático, marcado
    // 'offline' para os cards mostrarem "Sem Conexão".
    const stocksPromise = Promise.all(symbols.map(async (s) => {
      const meta = DEFAULT_STOCK_METADATA[s];
      const quote = await fetchYahooB3(s, { name: meta?.name ?? s, logo: meta?.logo ?? '' });
      if (quote) return quote;
      if (s === '^BVSP') {
        const reserva = await fetchBrapiIbovespa(token);
        if (reserva) return reserva;
      }
      console.error('[B3] sem cotação, usando fallback:', s);
      return fallbackQuote(s);
    })).then((list) => list.filter(Boolean));

    const coinGeckoPromise = fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,binancecoin,ripple,solana,monero&vs_currencies=usd,brl&include_24hr_change=true',
      { signal: AbortSignal.timeout(8000) }
    ).then(r => r.ok ? r.json() : null).catch(() => null);

    const ibovIntradayPromise = fetchYahooIntraday('^BVSP');

    const yahooPromise = Promise.all([
      fetchYahooIndex('^DJI', 42512.44, 0.45).then(data => ({ key: 'DOW', ...data })),
      fetchYahooIndex('^GSPC', 5812.23, 0.67).then(data => ({ key: 'SP500', ...data })),
      fetchYahooIndex('^IXIC', 18234.55, 1.12).then(data => ({ key: 'NASDAQ', ...data })),
      fetchYahooIndex('^RUT', 2048.11, -0.23).then(data => ({ key: 'RUSSELL', ...data })),
      fetchYahooIndex('^FTSE', 8234.12, 0.23).then(data => ({ key: 'FTSE', ...data })),
      fetchYahooIndex('^GDAXI', 18923.45, 0.45).then(data => ({ key: 'DAX', ...data })),
      fetchYahooIndex('^N225', 38456.22, -1.23).then(data => ({ key: 'NIKKEI', ...data })),
      fetchYahooIndex('^HSI', 22123.88, -0.89).then(data => ({ key: 'HANGSENG', ...data })),
      fetchYahooIndex('EWZ', 28.21, -3.02).then(data => ({ key: 'EWZ', ...data }))
    ]);

    const currencyPromise = Promise.all([
      fetchYahooCurrency('BRL=X', 5.74, 0.41).then(data => ({ key: 'USD', ...data })),
      fetchYahooCurrency('EURBRL=X', 6.52, 0.18).then(data => ({ key: 'EUR', ...data })),
      fetchYahooCurrency('GBPBRL=X', 7.63, 0.23).then(data => ({ key: 'GBP', ...data }))
    ]);

    const metalsPromise = Promise.all([
      fetchYahooIndex('GC=F', 2650.0, 0.35).then(data => ({ key: 'OURO', ...data })),
      fetchYahooIndex('SI=F', 31.2, 0.52).then(data => ({ key: 'PRATA', ...data })),
      fetchYahooIndex('HG=F', 4.25, 0.18).then(data => ({ key: 'COBRE', ...data })),
      fetchYahooIndex('CL=F', 71.5, -0.67).then(data => ({ key: 'PETROLEO_WTI', ...data }))
    ]);

    const lseUsdPromise = Promise.all([
      fetchYahooIndex('IB01.L', 122.68, 0.0).then(data => ({ key: 'IB01', name: 'iShares $ Treasury Bond 0-1yr UCITS ETF', ...data })),
      fetchYahooIndex('VDTA.L', 27.06, 0.0).then(data => ({ key: 'VDTA', name: 'Vanguard USD Treasury Bond UCITS ETF', ...data })),
      fetchYahooIndex('VDPA.L', 60.37, 0.0).then(data => ({ key: 'VDPA', name: 'Vanguard USD Corporate Bond UCITS ETF', ...data })),
      fetchYahooIndex('TIP5.L', 4.75, 0.0).then(data => ({ key: 'TIP5', name: 'iShares $ TIPS 0-5 UCITS ETF', ...data })),
      fetchYahooIndex('IT29.L', 109.46, 0.0).then(data => ({ key: 'IT29', name: 'iShares iBonds Dec 2029 Term $ Treasury UCITS ETF', ...data }))
    ]);

    // VIX (EUA, CBOE) e S&P/B3 Ibovespa VIX oficial (^BVSPVIX — calculado
    // sobre opções do próprio Ibovespa, metodologia CBOE, lançado em 2024).
    // Substituiu ^VXEWZ (CBOE Brazil ETF Volatility Index, proxy via EWZ) em
    // 26/11/2026: ^VXEWZ ficou travado no Yahoo Finance (parou de publicar
    // novas cotações, mesmo pedindo 1 mês de histórico só retornava 1 ponto
    // antigo) e ^BVSPVIX é, além de mais atual, o índice oficial em vez de
    // um proxy — estritamente melhor nos dois critérios.
    const fearGreedPromise = Promise.all([
      fetchYahooIndex('^VIX', 18.5, 0.0).then(data => ({ key: 'VIX_US', ...data })),
      fetchYahooIndex('^BVSPVIX', 20.0, 0.0).then(data => ({ key: 'VXEWZ_BR', ...data }))
    ]);
    const ibovMomentumPromise = fetchYahooMomentumScore('^BVSP');

    // Resolve all promises
    const [stocks, globalIndices, currencyResults, geckoData, ibovIntraday, metalsResults, lseUsdResults, fearGreedResults, ibovMomentumScore] = await Promise.all([
      stocksPromise,
      yahooPromise,
      currencyPromise,
      coinGeckoPromise,
      ibovIntradayPromise,
      metalsPromise,
      lseUsdPromise,
      fearGreedPromise,
      ibovMomentumPromise
    ]);

    // Build consolidated globalIndices map
    const globalMap = globalIndices.reduce((acc: any, cur: any) => {
      acc[cur.key] = { price: cur.price, pctChange: cur.pctChange, status: cur.status };
      return acc;
    }, {});

    // Build consolidated currency map
    const currencyMap = currencyResults.reduce((acc: any, cur: any) => {
      const { key, ...rest } = cur;
      acc[key] = rest;
      return acc;
    }, {});

    const currenciesOffline = currencyResults.every(c => c.status === 'offline');

    // Build consolidated metals map
    const metalsMap = metalsResults.reduce((acc: any, cur: any) => {
      acc[cur.key] = { price: cur.price, pctChange: cur.pctChange, status: cur.status };
      return acc;
    }, {});
    const metalsOffline = metalsResults.every((m: any) => m.status === 'offline');

    // Build consolidated LSE/USD watchlist map
    const lseUsdMap = lseUsdResults.reduce((acc: any, cur: any) => {
      acc[cur.key] = { name: cur.name, price: cur.price, pctChange: cur.pctChange, status: cur.status };
      return acc;
    }, {});
    const lseUsdOffline = lseUsdResults.every((m: any) => m.status === 'offline');

    // Classifica um score 0-100 (não o VIX diretamente) no estágio
    // correspondente. CRÍTICO: estas faixas devem bater exatamente com
    // GAUGE_ZONES em components/mercados/FearGreedCard.tsx — stage (texto)
    // e score (posição do ponteiro) vêm de fórmulas diferentes
    // (classifyVix vs. vixToScore), então se as faixas usadas aqui não
    // forem as MESMAS zonas que o gauge desenha, texto e ponteiro podem
    // apontar para estágios diferentes. Bug real encontrado em 03/12/2026:
    // VIX 18,89 classificava como "Neutral" por uma escala de VIX direta,
    // mas o score correspondente (67) caía visualmente em "Euforia" no
    // gauge — ponteiro e rótulo discordavam. Fix: derivar sempre o stage
    // do score, nunca do VIX bruto em uma escala separada.
    function classifyScore(score: number | null): string | null {
      if (score === null) return null;
      if (score < 24) return 'Extreme Fear';
      if (score < 44) return 'Fear';
      if (score < 56) return 'Neutral';
      if (score < 76) return 'Greed';
      return 'Extreme Greed';
    }

    // Converte VIX num score contínuo 0-100 (estilo CNN) para alimentar o
    // ponteiro do gauge — não só a zona categórica. Mapeamento linear por
    // trecho, com âncoras calibradas em 2 pares reais VIX↔CNN:
    //   - VIX 18,84 → CNN 67 em 24/04/2026 (ponto central, mais confiável)
    //   - VIX 35,89 → CNN 10 em 20/11/2026 (score aproximado: 13)
    // Extremos (VIX 5 e 45) são teóricos/não verificados com data exata,
    // mantidos como limites plausíveis de faixa histórica do indicador.
    //
    // LIMITAÇÃO CONHECIDA (investigada em 07/12/2026, ver backlog_tecnico):
    // este score é um proxy de volatilidade implícita, NÃO uma réplica do
    // CNN Fear & Greed Index (que combina 7 fatores: momentum de preço,
    // amplitude, força de preço, put/call, crédito high-yield, VIX e
    // demanda por safe haven). Testado contra 7 datas reais de 2026 com
    // leitura documentada do CNN: erro médio absoluto de ~24 pontos.
    // Duas tentativas de reduzir esse erro foram simuladas com dados reais
    // e descartadas por não melhorarem o resultado:
    //   1. VIX + momentum de preço (S&P vs médias móveis 50/125d) — nos
    //      dias de maior divergência (out/2026), preço e VIX concordavam
    //      entre si e discordavam do CNN real, então momentum não ajuda.
    //   2. VIX + spread de crédito high-yield (FRED BAMLH0A0HYM2 menos
    //      BAMLC0A0CM) — direção do sinal correta e adiantada (capturou o
    //      estresse de crédito de "AI debt fears" de out/2026 antes do
    //      VIX reagir), mas a normalização min-max testada (range de 1
    //      ano) piorou o MAE em todos os pesos testados (0,1 a 0,5) por
    //      amortecer os picos de pânico de novembro. Não descarta o
    //      componente em definitivo — só a normalização ingênua testada.
    // Decisão do usuário em 07/12/2026: não perseguir mais proxies
    // caseiros; manter VIX puro e deixar a limitação explícita na UI
    // (ver texto do rodapé em FearGreedCard.tsx) em vez de aparentar
    // precisão que os dados não sustentam.
    function vixToScore(vix: number | null): number | null {
      if (vix === null) return null;
      const anchors: [number, number][] = [
        [5, 100],
        [13, 80],
        [18.84, 67],
        [21, 50],
        [28, 24],
        [45, 0],
      ];
      const clamped = Math.max(anchors[0][0], Math.min(anchors[anchors.length - 1][0], vix));
      for (let i = 0; i < anchors.length - 1; i++) {
        const [v0, s0] = anchors[i];
        const [v1, s1] = anchors[i + 1];
        if (clamped >= v0 && clamped <= v1) {
          const t = (clamped - v0) / (v1 - v0);
          return Math.round(s0 + t * (s1 - s0));
        }
      }
      return null;
    }

    // Combina VIX_BR + momentum de preço do Ibovespa (50/50) SÓ para o
    // Brasil. Decisão de 10/12/2026: usuário observou o Ibovespa em queda
    // de ~9% vs. MM50 (correção real e sustentada) enquanto o VIX_BR
    // sozinho ainda classificava "Neutral" — o indicador puramente de
    // volatilidade não vê direção/magnitude de movimento de preço.
    // Testado numericamente antes de aplicar: (a) cenário de queda real
    // (10/12/2026, Ibovespa -9% vs MM50): score so-VIX 55 "Neutral" →
    // combinado 30 "Fear"; (b) cenário simétrico de alta forte (05/10/2026,
    // Ibovespa +15,3% vs MM50, maior do ano): combinado puxa para
    // "Greed"/"Extreme Greed" mesmo supondo VIX moderado — não há viés
    // unilateral para só capturar quedas. Diferente da tentativa de
    // momentum já testada e descartada para os EUA em 07/12/2026 (ver
    // comentário em vixToScore): lá, preço e VIX já concordavam entre si
    // e discordavam do CNN por outro fator (crédito) — aqui é o VIX_BR
    // sozinho que diverge do preço, cenário onde momentum ajuda por
    // construção. EUA mantido só-VIX (sem mudança) por não ter essa
    // divergência observada e já ter sido testado sem ganho.
    const fearGreedMap = fearGreedResults.reduce((acc: any, cur: any) => {
      const vix = cur.status === 'offline' ? null : cur.price;
      const vixScore = vixToScore(vix);
      let score = vixScore;
      if (cur.key === 'VXEWZ_BR' && vixScore !== null && ibovMomentumScore !== null) {
        score = Math.round(0.5 * vixScore + 0.5 * ibovMomentumScore);
      }
      acc[cur.key] = {
        vix,
        stage: classifyScore(score),
        score,
        status: cur.status,
      };
      return acc;
    }, {});
    const fearGreedOffline = fearGreedResults.every((m: any) => m.status === 'offline');

    // Build cripto payload from CoinGecko
    const fmt = (n: number | undefined, fallback: string) => n != null ? Math.round(n).toString() : fallback;
    const fmtSmall = (n: number | undefined, fallback: string) => n != null ? n.toFixed(4) : fallback;
    const fmtPct = (n: number | undefined, fallback: string) => n != null ? n.toFixed(2) : fallback;

    const cryptos = {
      BTC: {
        usd: fmt(geckoData?.bitcoin?.usd, '76000'),
        brl: fmt(geckoData?.bitcoin?.brl, '379000'),
        pctChange: fmtPct(geckoData?.bitcoin?.usd_24h_change, '0.00'),
        status: geckoData?.bitcoin ? 'live' : 'offline'
      },
      ETH: {
        usd: fmt(geckoData?.ethereum?.usd, '2100'),
        brl: fmt(geckoData?.ethereum?.brl, '10500'),
        pctChange: fmtPct(geckoData?.ethereum?.usd_24h_change, '0.00'),
        status: geckoData?.ethereum ? 'live' : 'offline'
      },
      BNB: {
        usd: fmt(geckoData?.binancecoin?.usd, '635'),
        brl: fmt(geckoData?.binancecoin?.brl, '3175'),
        pctChange: fmtPct(geckoData?.binancecoin?.usd_24h_change, '0.00'),
        status: geckoData?.binancecoin ? 'live' : 'offline'
      },
      XRP: {
        usd: fmtSmall(geckoData?.ripple?.usd, '1.35'),
        brl: fmtSmall(geckoData?.ripple?.brl, '6.75'),
        pctChange: fmtPct(geckoData?.ripple?.usd_24h_change, '0.00'),
        status: geckoData?.ripple ? 'live' : 'offline'
      },
      SOL: {
        usd: fmt(geckoData?.solana?.usd, '85'),
        brl: fmt(geckoData?.solana?.brl, '425'),
        pctChange: fmtPct(geckoData?.solana?.usd_24h_change, '0.00'),
        status: geckoData?.solana ? 'live' : 'offline'
      },
      XMR: {
        usd: fmtSmall(geckoData?.monero?.usd, '170.00'),
        brl: fmt(geckoData?.monero?.brl, '850'),
        pctChange: fmtPct(geckoData?.monero?.usd_24h_change, '0.00'),
        status: geckoData?.monero ? 'live' : 'offline'
      }
    };

    const cryptosOffline = Object.values(cryptos).every(c => c.status === 'offline');

    const responseData = {
      timestamp: new Date().toISOString(),
      ibovIntraday,
      stocks,
      globalIndices: globalMap,
      currenciesOffline,
      cryptosOffline,
      currencies: currencyMap,
      cryptos,
      metals: metalsMap,
      metalsOffline,
      lseUsd: lseUsdMap,
      lseUsdOffline,
      fearGreed: fearGreedMap,
      fearGreedOffline,
      diCurve: loadCurvaDI(),
      treasuries: loadTreasuries()
    };

    res.status(200).json(responseData);
  } catch {
    res.status(502).json({ error: 'Upstream error' });
  }
}
