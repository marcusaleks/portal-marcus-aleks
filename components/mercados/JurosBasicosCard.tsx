// Juros básicos: Selic e as taxas dos principais bancos centrais numa tabela só,
// com a próxima reunião ao lado. Cada taxa aparece uma vez no layout em colunas.

type BancoCentralItem = {
  pais: string;
  banco: string;
  taxa_str: string | null;
  data: string | null;
  status?: 'live' | 'desatualizado' | 'offline';
};

type JurosBasicosCardProps = {
  selic: string | null;
  selicStatus: 'loading' | 'live' | 'offline';
  nextCopom: string;
  fedFunds: string | null;
  nextFomc: string;
  bancos: BancoCentralItem[] | null;
  loading: boolean;
};

type Linha = {
  banco: string;
  pais: string;
  taxa: string;
  proxima: string;
  destaque?: boolean;
  data?: string | null;
};

const BANCOS_PADRAO: BancoCentralItem[] = [
  { pais: 'EUA', banco: 'Federal Reserve', taxa_str: null, data: null },
  { pais: 'Zona do Euro', banco: 'BCE (depósito)', taxa_str: null, data: null },
  { pais: 'Reino Unido', banco: 'Bank of England', taxa_str: null, data: null },
  { pais: 'Japão', banco: 'Bank of Japan', taxa_str: null, data: null },
  { pais: 'China', banco: 'PBoC (LPR 1 ano)', taxa_str: null, data: null },
];

function fmtData(iso: string | null | undefined): string | undefined {
  if (!iso) return undefined;
  const [a, m, d] = iso.split('-');
  return `Dado de ${d}/${m}/${a}`;
}

export default function JurosBasicosCard({
  selic,
  selicStatus,
  nextCopom,
  fedFunds,
  nextFomc,
  bancos,
  loading,
}: JurosBasicosCardProps) {
  const lista = bancos ?? BANCOS_PADRAO;
  const carregando = '...';

  const linhas: Linha[] = [
    {
      banco: 'Banco Central do Brasil',
      pais: 'Selic meta',
      taxa: selicStatus === 'loading' ? carregando : selic ?? '—',
      proxima: nextCopom,
      destaque: true,
    },
    ...lista.map((b) => {
      const ehFed = b.banco === 'Federal Reserve';
      const taxa = ehFed && fedFunds ? fedFunds : b.taxa_str ?? (loading ? carregando : '—');
      return {
        banco: b.banco,
        pais: b.pais,
        taxa,
        proxima: ehFed ? nextFomc : '—',
        data: b.data,
      };
    }),
  ];

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#004ac6]/16 dark:border-slate-800 rounded-lg p-3.5 flex flex-col font-sans tabular-nums shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <span className="text-[11px] uppercase text-[#4a6a8e] dark:text-slate-400 flex items-center gap-1.5 font-bold">
          <span className="inline-block w-2.5 h-[2px] bg-[#004ac6] dark:bg-blue-500 rounded-sm"></span>
          Juros básicos · Bancos centrais
        </span>
      </div>

      <table className="w-full border-collapse table-fixed">
        <thead>
          <tr className="border-b border-[#004ac6]/12 dark:border-slate-800">
            <th className="text-[11px] text-[#4a6a8e] dark:text-slate-400 font-bold uppercase tracking-wider text-left pb-1.5 w-[44%]">
              Banco central
            </th>
            <th className="text-[11px] text-[#4a6a8e] dark:text-slate-400 font-bold uppercase tracking-wider text-right pb-1.5 pl-2 w-[28%]">
              Taxa
            </th>
            <th className="text-[11px] text-[#4a6a8e] dark:text-slate-400 font-bold uppercase tracking-wider text-right pb-1.5 pl-2 w-[28%]">
              Reunião
            </th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr
              key={l.banco}
              className={`border-b border-[#004ac6]/08 dark:border-slate-800/40 last:border-none ${
                l.destaque ? 'bg-[#f5f9ff] dark:bg-slate-950/60' : ''
              }`}
            >
              <td className="py-2 pl-1 text-left">
                <span className="block text-sm font-bold text-[#04101e] dark:text-slate-200 truncate">{l.banco}</span>
                <span className="block text-[11px] text-[#4a6a8e] dark:text-slate-400 font-semibold">{l.pais}</span>
              </td>
              <td
                className={`py-2 pl-2 text-right text-sm font-bold whitespace-nowrap ${
                  l.destaque ? 'text-[#004ac6] dark:text-blue-400' : 'text-[#04101e] dark:text-slate-200'
                }`}
                title={l.destaque && selicStatus === 'offline' ? 'Fonte do Banco Central indisponível no momento' : fmtData(l.data)}
              >
                {l.taxa}
              </td>
              <td className="py-2 pl-2 pr-1 text-right text-sm whitespace-nowrap text-[#294c72] dark:text-slate-300">{l.proxima}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
