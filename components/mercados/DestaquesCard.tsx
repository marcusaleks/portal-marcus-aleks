import React from 'react';

// Faixa de destaques (proposta de layout, 12/12/2026): os cinco números que
// mais se consultam, grandes e no topo, antes das tabelas detalhadas.

type DestaquesProps = {
  data: any;
  selic: string | null;
  fedFunds: string | null;
};

type Tile = {
  label: string;
  value: string;
  sub?: string;
  pct?: number | null;
};

function pctLabel(pct: number) {
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(2).replace('.', ',')}%`;
}

function pctPorcento(v: string | null | undefined) {
  if (!v || v === '--') return '--';
  return v.endsWith('%') ? v.replace('.', ',') : `${v.replace('.', ',')}%`;
}

export default function DestaquesCard({ data, selic, fedFunds }: DestaquesProps) {
  const ibov = data?.stocks?.find((s: any) => s.symbol === '^BVSP');
  const usd = data?.currencies?.USD;
  const di1 = data?.diCurve?.items?.[0];

  const tiles: Tile[] = [
    {
      label: 'Ibovespa',
      value: ibov ? Math.round(ibov.regularMarketPrice).toLocaleString('pt-BR') : '--',
      sub: 'pontos',
      pct: ibov ? ibov.regularMarketChangePercent : null,
    },
    {
      label: 'Dólar',
      value: usd ? `R$ ${parseFloat(usd.bid).toFixed(2).replace('.', ',')}` : '--',
      sub: 'USD / BRL',
      pct: usd ? parseFloat(usd.pctChange) : null,
    },
    { label: 'Selic meta', value: pctPorcento(selic), sub: 'Copom' },
    { label: 'Fed Funds', value: pctPorcento(fedFunds), sub: 'FOMC' },
    { label: 'DI 1 ano', value: pctPorcento(di1?.taxa_str), sub: 'juros futuros' },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 px-2 pt-2">
      {tiles.map((t) => (
        <div
          key={t.label}
          className="bg-white dark:bg-slate-900 border border-[#004ac6]/16 dark:border-slate-800 rounded-lg px-3.5 py-3 shadow-sm"
        >
          <div className="text-[11px] uppercase font-bold text-[#4a6a8e] dark:text-slate-400">{t.label}</div>
          <div className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-[#04101e] dark:text-white leading-none">
            {t.value}
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-[13px]">
            {typeof t.pct === 'number' && !Number.isNaN(t.pct) && (
              <span className={`font-semibold ${t.pct >= 0 ? 'text-emerald-700 dark:text-emerald-500' : 'text-red-700 dark:text-red-500'}`}>
                {pctLabel(t.pct)}
              </span>
            )}
            {t.sub && <span className="text-[#4a6a8e] dark:text-slate-400">{t.sub}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
