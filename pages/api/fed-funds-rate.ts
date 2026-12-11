import type { NextApiRequest, NextApiResponse } from 'next';
import { fetchFaixaFedFunds } from '../../lib/fedFundsTarget';

type SuccessPayload = {
  status: 'live';
  banda: string;        // ex: "4,25%–4,50%"
  limite_inferior: string;
  limite_superior: string;
  data: string;         // ISO "YYYY-MM-DD" (data da observação)
  fetched_at: string;   // ISO timestamp do fetch server-side
};

type ErrorPayload = {
  status: 'offline';
  error: string;
  fetched_at: string;
};

type Payload = SuccessPayload | ErrorPayload;

function fmtPct(v: number): string {
  return v.toFixed(2).replace('.', ',');
}

export default async function handler(_req: NextApiRequest, res: NextApiResponse<Payload>) {
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');

  const fetched_at = new Date().toISOString();

  try {
    const faixa = await fetchFaixaFedFunds(process.env.FRED_API_KEY);

    return res.status(200).json({
      status: 'live',
      banda: `${fmtPct(faixa.inferior)}%–${fmtPct(faixa.superior)}%`,
      limite_inferior: `${fmtPct(faixa.inferior)}%`,
      limite_superior: `${fmtPct(faixa.superior)}%`,
      data: faixa.data,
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
