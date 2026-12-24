import type { NextApiRequest, NextApiResponse } from 'next';
import { fetchFaixaFedFunds } from '../../lib/fedFundsTarget';
import { fetchTaxaBce, fetchTaxasBis, statusPorIdade, type Observacao, type StatusTaxa } from '../../lib/bancosCentrais';
import { aplicarDecisoes, type BancoDecisao } from '../../lib/decisoesAnunciadas';

type BancoCentralItem = {
  pais: string;
  banco: string;
  taxa_str: string | null;  // ex: "4,25%–4,50%" ou "2,00%" ou "--"
  data: string | null;      // ISO da observação
  tipo: 'oficial_diaria';
  status: StatusTaxa;       // 'desatualizado': observação mais antiga que IDADE_MAXIMA_DIAS
  // 'decisao': a fonte ainda não alcançou uma decisão que já vale
  // (lib/decisoesAnunciadas.ts); a taxa mostrada é a do comunicado oficial.
  origem?: 'fonte' | 'decisao';
  // Decisão já anunciada que ainda não vale (ex.: "2,75%" a partir de "2026-12-23").
  proxima_str?: string;
  proxima_vigencia?: string;
};

type Payload = {
  fetched_at: string;
  bancos: BancoCentralItem[];
};

function obsUrl(seriesId: string, apiKey: string): string {
  return `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&api_key=${apiKey}&file_type=json&sort_order=desc&limit=1`;
}

async function fetchLatest(seriesId: string, apiKey: string | undefined): Promise<{ data: string; valor: number } | null> {
  try {
    if (!apiKey) throw new Error('FRED_API_KEY não configurada');
    const r = await fetch(obsUrl(seriesId, apiKey), { signal: AbortSignal.timeout(4000) });
    if (!r.ok) throw new Error(`FRED HTTP ${r.status}`);
    const json = await r.json();
    const entry = json?.observations?.[0];
    if (!entry || entry.value === '.') throw new Error('payload inesperado');
    return { data: entry.date, valor: parseFloat(entry.value) };
  } catch {
    return null;
  }
}

function fmtPct(v: number): string {
  return v.toFixed(2).replace('.', ',') + '%';
}

// FRED BOERUKM (usada anteriormente) é uma série histórica congelada do
// projeto "Three Centuries of Macroeconomic Data" do BoE — não é
// atualizada desde janeiro/2017 (confirmado 26/11/2026: mostrava 0,25%,
// taxa real na data era 4,00%). IUDBEDR, mantida pelo próprio Bank of
// England via IADB (Interactive Statistical Database), é a série diária
// correta do Bank Rate. Não tem API JSON — retorna CSV, sem necessidade
// de chave.
//
// O IADB às vezes demora ou recusa pedidos sem User-Agent.
// Antes, qualquer falha aqui deixava o Reino Unido como "—" e o CDN guardava
// essa resposta por até 15 min. Agora: User-Agent identificado, prazo maior
// e, se ainda falhar, a Bank Rate do BIS como reserva.
const BOE_TIMEOUT_MS = 6000;
const BOE_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; portal-marcus-aleks/1.0; +https://marcus.aleks.nom.br)',
  Accept: 'text/csv,text/plain,*/*',
};

function todayDDMonYYYY(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() - offsetDays);
  const day = String(d.getDate()).padStart(2, '0');
  const month = d.toLocaleDateString('en-GB', { month: 'short' });
  return `${day}/${month}/${d.getFullYear()}`;
}

async function fetchBoeBankRate(): Promise<{ data: string; valor: number } | null> {
  try {
    const dateFrom = todayDDMonYYYY(15);
    const dateTo = todayDDMonYYYY(0);
    const url = `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${dateFrom}&Dateto=${dateTo}&SeriesCodes=IUDBEDR&CSVF=TT&UsingCodes=Y&VPD=Y`;
    const r = await fetch(url, { headers: BOE_HEADERS, signal: AbortSignal.timeout(BOE_TIMEOUT_MS) });
    if (!r.ok) throw new Error(`BoE HTTP ${r.status}`);
    const text = await r.text();

    // Formato: bloco de cabeçalho, linha em branco, "DATE,IUDBEDR", depois
    // linhas "DD Mon YYYY,valor" em ordem crescente — pegamos a última.
    const lines = text.trim().split('\n').map((l) => l.trim()).filter(Boolean);
    const dataLines = lines.filter((l) => /^\d{2} \w{3} \d{4},/.test(l));
    if (dataLines.length === 0) throw new Error('nenhuma observação no CSV');

    const lastLine = dataLines[dataLines.length - 1];
    const [dateStr, valueStr] = lastLine.split(',');
    const valor = parseFloat(valueStr);
    if (isNaN(valor)) throw new Error('valor inválido no CSV');

    const [day, monStr, year] = dateStr.split(' ');
    const monthIndex = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(monStr) + 1;
    const isoDate = `${year}-${String(monthIndex).padStart(2, '0')}-${day.padStart(2, '0')}`;

    return { data: isoDate, valor };
  } catch {
    return null;
  }
}

export default async function handler(_req: NextApiRequest, res: NextApiResponse<Payload>) {
  const agora = new Date();
  const fetched_at = agora.toISOString();
  // Nenhuma fonte depende mais da chave da FRED: Fed (via NY Fed), BCE (ECB
  // Data Portal), BoE e BIS respondem sem ela. A FRED só entra como reserva.
  const fredKey = process.env.FRED_API_KEY;

  const [fed, ecbOficial, boeOficial, bis] = await Promise.all([
    fetchFaixaFedFunds(fredKey).catch(() => null),
    fetchTaxaBce(),
    fetchBoeBankRate(),
    fetchTaxasBis(),
  ]);
  const ecb = ecbOficial ?? (await fetchLatest('ECBDFR', fredKey));
  // Reserva do Reino Unido: Bank Rate do BIS (publica com alguns dias de atraso).
  const boe = boeOficial ?? bis.GB ?? null;

  const item = (pais: string, banco: string, taxa_str: string | null, data: string | null): BancoCentralItem => ({
    pais,
    banco,
    taxa_str,
    data,
    tipo: 'oficial_diaria',
    status: taxa_str ? statusPorIdade(data, agora) : 'offline',
  });

  // Bancos cuja taxa pode ter decisão anunciada ainda não refletida na fonte.
  const comDecisao = (pais: string, banco: string, chave: BancoDecisao, obs: Observacao | null): BancoCentralItem => {
    const { atual, origem, proxima, reservaAte } = aplicarDecisoes(chave, obs, agora);
    const b = item(pais, banco, atual ? fmtPct(atual.valor) : null, atual?.data ?? null);
    if (origem) b.origem = origem;
    // Reserva até a próxima decisão marcada: a taxa segue em vigor mesmo com a
    // data da decisão mais velha que IDADE_MAXIMA_DIAS.
    if (reservaAte) b.status = 'live';
    if (proxima) {
      b.proxima_str = fmtPct(proxima.valor);
      b.proxima_vigencia = proxima.vigencia;
    }
    return b;
  };

  const bancos: BancoCentralItem[] = [
    item('EUA', 'Federal Reserve', fed ? `${fmtPct(fed.inferior)}–${fmtPct(fed.superior)}` : null, fed?.data ?? null),
    comDecisao('Zona do Euro', 'BCE (depósito)', 'BCE', ecb),
    comDecisao('Reino Unido', 'Bank of England', 'BOE', boe),
    comDecisao('Japão', 'Bank of Japan', 'JP', bis.JP ?? null),
    comDecisao('China', 'PBoC (LPR 1 ano)', 'CN', bis.CN ?? null),
  ];

  // Resposta completa fica 5 min no CDN. Se alguma fonte caiu, só 1 min,
  // para a tabela se recuperar logo em vez de mostrar "—" por até 15 min.
  const algumOffline = bancos.some((b) => b.status === 'offline');
  res.setHeader(
    'Cache-Control',
    algumOffline ? 'public, s-maxage=60, stale-while-revalidate=60' : 'public, s-maxage=300, stale-while-revalidate=600',
  );

  return res.status(200).json({ fetched_at, bancos });
}
