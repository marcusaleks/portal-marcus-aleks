import type { NextApiRequest, NextApiResponse } from 'next';

type SuccessPayload = {
  status: 'live';
  banda: string;        // ex: "4,25%–4,50%"
  limite_inferior: string;
  limite_superior: string;
  data: string;         // ISO "YYYY-MM-DD" (data de vigência)
  fetched_at: string;   // ISO timestamp do fetch server-side
};

type ErrorPayload = {
  status: 'offline';
  error: string;
  fetched_at: string;
};

type Payload = SuccessPayload | ErrorPayload;

const FRED_API_KEY = process.env.FRED_API_KEY;

// OVERRIDE PROVISÓRIO — remover quando a FRED publicar a observação real.
// Decisão do FOMC em 09/12/2026 (14h EST) subiu a faixa-alvo para
// 4,00%–4,25% (confirmado via texto literal do comunicado oficial,
// federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm —
// ver backlog_tecnico). A série FRED (DFEDTARL/DFEDTARU) ficou parada
// em 3,75%–4,00% por mais de 2 dias após a decisão, sem nenhuma
// observação nova — atraso anormal de publicação, causa não confirmada
// (não é a defasagem normal de "data de vigência" já esperada, que
// seria de só 1 dia). Usuário decidiu em 11/12/2026: aplicar manualmente
// por enquanto, acompanhar a FRED, e remover este override tão logo ela
// publique uma observação com `date >= FRED_OVERRIDE_VALID_FROM` —
// nesse caso o código abaixo já ignora o override automaticamente.
const FRED_OVERRIDE = {
  limite_inferior: 4.00,
  limite_superior: 4.25,
  data: '2026-12-10', // data de vigência real (dia seguinte ao anúncio)
  validFrom: '2026-12-10', // se a FRED publicar observação >= esta data, usar a FRED, não o override
};

function obsUrl(seriesId: string): string {
  return `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&api_key=${FRED_API_KEY}&file_type=json&sort_order=desc&limit=1`;
}

async function fetchLatest(seriesId: string): Promise<{ data: string; valor: number }> {
  const r = await fetch(obsUrl(seriesId), { signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error(`FRED HTTP ${r.status}`);
  const json = await r.json();
  const entry = json?.observations?.[0];
  if (!entry || entry.value === '.') throw new Error(`payload inesperado para ${seriesId}`);
  return { data: entry.date, valor: parseFloat(entry.value) };
}

function fmtPct(v: number): string {
  return v.toFixed(2).replace('.', ',');
}

export default async function handler(_req: NextApiRequest, res: NextApiResponse<Payload>) {
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');

  const fetched_at = new Date().toISOString();

  if (!FRED_API_KEY) {
    return res.status(200).json({ status: 'offline', error: 'FRED_API_KEY não configurada', fetched_at });
  }

  try {
    const [lower, upper] = await Promise.all([
      fetchLatest('DFEDTARL'),
      fetchLatest('DFEDTARU'),
    ]);

    // Se a FRED ainda não publicou a observação da decisão de 09/12/2026,
    // usa o override provisório em vez do valor desatualizado da série.
    // Se a FRED já tiver publicado (data >= validFrom), ignora o override
    // e usa o dado real — sem precisar de deploy para desativar isso.
    if (upper.data < FRED_OVERRIDE.validFrom) {
      return res.status(200).json({
        status: 'live',
        banda: `${fmtPct(FRED_OVERRIDE.limite_inferior)}%–${fmtPct(FRED_OVERRIDE.limite_superior)}%`,
        limite_inferior: `${fmtPct(FRED_OVERRIDE.limite_inferior)}%`,
        limite_superior: `${fmtPct(FRED_OVERRIDE.limite_superior)}%`,
        data: FRED_OVERRIDE.data,
        fetched_at,
      });
    }

    return res.status(200).json({
      status: 'live',
      banda: `${fmtPct(lower.valor)}%–${fmtPct(upper.valor)}%`,
      limite_inferior: `${fmtPct(lower.valor)}%`,
      limite_superior: `${fmtPct(upper.valor)}%`,
      data: upper.data,
      fetched_at,
    });
  } catch (e: any) {
    return res.status(200).json({
      status: 'offline',
      error: e?.message ?? 'unknown',
      fetched_at,
    });
  }
}
