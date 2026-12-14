import React from 'react';
import { pctAlertClass } from '../../lib/pctAlert';

type TickerItem = {
  name: string;
  value: string;
  change: string;
  changeVal: number;
  isUp: boolean;
};

type TickerProps = {
  data: {
    stocks: any[];
    currencies: any;
    cryptos: any;
  };
  /** true tira o IBOV da faixa (no layout em colunas o Ibovespa já tem card próprio). */
  semIndice?: boolean;
};

export default function Ticker({ data, semIndice = false }: TickerProps) {
  // 1. Gather all items to showcase in the ticker
  const ibovStock = data.stocks?.find(s => s.symbol === '^BVSP');
  const items: TickerItem[] = [];

  if (semIndice) {
    // Ibovespa aparece só no card dele.
  } else if (ibovStock) {
    const isOffline = ibovStock.status === 'offline';
    items.push({
      name: 'IBOV',
      value: isOffline ? '--' : ibovStock.regularMarketPrice.toLocaleString('pt-BR'),
      change: isOffline ? 'Sem Conexão' : `${ibovStock.regularMarketChangePercent >= 0 ? '+' : ''}${ibovStock.regularMarketChangePercent.toFixed(2).replace('.', ',')}%`,
      changeVal: isOffline ? 0 : ibovStock.regularMarketChangePercent,
      isUp: isOffline ? true : ibovStock.regularMarketChangePercent >= 0
    });
  } else {
    items.push({ name: 'IBOV', value: '176.453', change: '-1,07%', changeVal: -1.07, isUp: false });
  }

  // Apenas as 18 ações e FIIs solicitados serão exibidos no Ticker

  // Append other stocks to make it long
  const otherStocks = data.stocks?.filter(s => s.symbol !== '^BVSP') || [];
  otherStocks.forEach(s => {
    const isOffline = s.status === 'offline';
    items.push({
      name: s.symbol,
      value: isOffline ? '--' : `R$ ${s.regularMarketPrice.toFixed(2).replace('.', ',')}`,
      change: isOffline ? 'Sem Conexão' : `${s.regularMarketChangePercent >= 0 ? '+' : ''}${s.regularMarketChangePercent.toFixed(2).replace('.', ',')}%`,
      changeVal: isOffline ? 0 : s.regularMarketChangePercent,
      isUp: isOffline ? true : s.regularMarketChangePercent >= 0
    });
  });

  // Duplicate items array to make infinite loop smooth
  const repeatedItems = [...items, ...items, ...items];

  return (
    <div className="w-full bg-[#f5f9ff] dark:bg-slate-950 border-b border-[#004ac6]/15 dark:border-slate-800 py-2.5 overflow-hidden relative select-none">
      <div className="animate-marquee flex gap-0 whitespace-nowrap items-center w-max">
        {repeatedItems.map((item, idx) => (
          <div
            key={idx}
            className="inline-flex items-center gap-2 px-6 border-r border-[#004ac6]/15 dark:border-slate-800 font-sans tabular-nums text-sm"
          >
            <span className="text-[#4a6a8e] dark:text-slate-400 font-mono font-bold uppercase tracking-wider text-[11px]">
              {item.name}
            </span>
            <span className="text-[#04101e] dark:text-slate-200 font-bold">
              {item.value}
            </span>
            <span className={`font-semibold ${item.isUp ? 'text-emerald-700 dark:text-emerald-500' : 'text-red-700 dark:text-red-500'} ${pctAlertClass(item.changeVal)}`}>
              {item.change}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
