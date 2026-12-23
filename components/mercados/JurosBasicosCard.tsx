// Juros básicos: Selic e as taxas dos principais bancos centrais numa tabela só,
// com a próxima reunião ao lado. Cada taxa aparece uma vez no layout em colunas.
//
// Reúne o que antes ficava em três lugares (rodapé da Curva DI, rodapé dos
// Treasuries e o card Bancos Centrais) e preserva os avisos de cada um:
// "..." pulsando ao carregar, traço âmbar com ponto quando a fonte cai,
// hora da última leitura da Selic e do Fed Funds, e cinza com selo "desat."
// quando a observação é antiga demais.

type StatusFonte = 'loading' | 'live' | 'offline';
type StatusBanco = 'live' | 'desatualizado' | 'offline';

type BancoCentralItem = {
  pais: string;
  banco: string;
  taxa_str: string | null;
  data: string | null;
  status?: StatusBanco;
  origem?: 'fonte' | 'decisao';
  proxima_str?: string;
  proxima_vigencia?: string;
};

type JurosBasicosCardProps = {
  selic: string | null;
  selicStatus: StatusFonte;
  selicFetchedAt?: string | null;
  nextCopom: string;
  fedFunds: string | null;
  fedFundsStatus?: StatusFonte;
  fedFundsFetchedAt?: string | null;
  nextFomc: string;
  nextBce?: string;
  nextBoe?: string;
  nextBoj?: string;
  nextPboc?: string;
  bancos: BancoCentralItem[] | null;
  loading: boolean;
};

type Estado = 'carregando' | 'ok' | 'offline' | 'desatualizado';

type Linha = {
  banco: string;
  pais: string;
  taxa: string | null;
  estado: Estado;
  proxima: string;
  dicaProxima?: string;
  hora?: string | null;
  dica?: string;
  destaque?: boolean;
  anunciada?: string; // ex.: "→ 2,75% em 23/12"
};

const BANCOS_PADRAO: BancoCentralItem[] = [
  { pais: 'EUA', banco: 'Federal Reserve', taxa_str: null, data: null, status: 'offline' },
  { pais: 'Zona do Euro', banco: 'BCE (depósito)', taxa_str: null, data: null, status: 'offline' },
  { pais: 'Reino Unido', banco: 'Bank of England', taxa_str: null, data: null, status: 'offline' },
  { pais: 'Japão', banco: 'Bank of Japan', taxa_str: null, data: null, status: 'offline' },
  { pais: 'China', banco: 'PBoC (LPR 1 ano)', taxa_str: null, data: null, status: 'offline' },
];

// "2026-12-08" → "08/12/2026"
function fmtData(iso: string | null | undefined): string {
  if (!iso) return 'data desconhecida';
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

// "2026-12-23" → "23/12"
function fmtDiaMes(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

function fmtHora(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
}

function estadoFonte(status: StatusFonte, valor: string | null): Estado {
  if (status === 'loading') return 'carregando';
  if (status === 'offline' || !valor) return 'offline';
  return 'ok';
}

export default function JurosBasicosCard({
  selic,
  selicStatus,
  selicFetchedAt = null,
  nextCopom,
  fedFunds,
  fedFundsStatus,
  fedFundsFetchedAt = null,
  nextFomc,
  nextBce = '—',
  nextBoe = '—',
  nextBoj = '—',
  nextPboc = '—',
  bancos,
  loading,
}: JurosBasicosCardProps) {
  const lista = bancos ?? BANCOS_PADRAO;

  const linhas: Linha[] = [
    {
      banco: 'BCB (Selic meta)',
      pais: 'Brasil',
      taxa: selic,
      estado: estadoFonte(selicStatus, selic),
      proxima: nextCopom,
      hora: fmtHora(selicFetchedAt),
      dica: selicStatus === 'offline' ? 'Indisponível: última cotação não pôde ser obtida do BCB' : 'Banco Central do Brasil',
      destaque: true,
    },
    ...lista.map((b): Linha => {
      const ehFed = b.banco === 'Federal Reserve';
      const ehPboc = b.banco.startsWith('PBoC');
      // Próxima data de decisão de cada banco, dos calendários oficiais em public/*.md
      const proxima = ehFed
        ? nextFomc
        : b.banco.startsWith('BCE')
          ? nextBce
          : b.banco === 'Bank of England'
            ? nextBoe
            : b.banco === 'Bank of Japan'
              ? nextBoj
              : ehPboc
                ? nextPboc
                : '—';
      const dicaProxima = ehPboc
        ? 'O PBoC não divulga reuniões: a LPR sai todo dia 20 (adiada se cair em fim de semana ou feriado na China)'
        : 'Próxima decisão de juros, pelo calendário oficial do banco central';

      // O Fed usa a mesma fonte do antigo rodapé dos Treasuries (faixa-alvo
      // oficial, com hora da leitura). Se ela cair, vale o que veio da API
      // de bancos centrais, que tem fonte própria (NY Fed).
      if (ehFed && fedFundsStatus && (fedFundsStatus !== 'offline' || !b.taxa_str)) {
        return {
          banco: b.banco,
          pais: b.pais,
          taxa: fedFunds,
          estado: estadoFonte(fedFundsStatus, fedFunds),
          proxima,
          dicaProxima,
          hora: fmtHora(fedFundsFetchedAt),
          dica: fedFundsStatus === 'offline' ? 'Indisponível: última cotação não pôde ser obtida da FRED' : 'Faixa-alvo oficial do Fed',
        };
      }

      let estado: Estado;
      if (loading) estado = 'carregando';
      else if (b.status === 'offline' || !b.taxa_str) estado = 'offline';
      else if (b.status === 'desatualizado') estado = 'desatualizado';
      else estado = 'ok';

      // Decisão já anunciada que ainda não vale (lib/decisoesAnunciadas.ts).
      const anunciada =
        b.proxima_str && b.proxima_vigencia ? `→ ${b.proxima_str} em ${fmtDiaMes(b.proxima_vigencia)}` : undefined;
      const dicaAnunciada = anunciada
        ? ` · decisão anunciada: ${b.proxima_str} a partir de ${fmtData(b.proxima_vigencia)}`
        : '';

      return {
        banco: b.banco,
        pais: b.pais,
        taxa: b.taxa_str,
        estado,
        proxima,
        dicaProxima,
        anunciada,
        dica:
          (estado === 'desatualizado'
            ? `Desatualizado: última observação em ${fmtData(b.data)}`
            : estado === 'offline'
              ? 'Indisponível'
              : b.origem === 'decisao'
                ? `Comunicado oficial do banco central · vale desde ${fmtData(b.data)} (a série diária ainda não mostra esta taxa ou está fora do ar)`
                : `Série diária oficial · dado de ${fmtData(b.data)}`) + dicaAnunciada,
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
                <span className="flex items-center gap-1 min-w-0 text-sm font-bold text-[#04101e] dark:text-slate-200">
                  <span className="truncate">{l.banco}</span>
                  {l.estado === 'offline' && (
                    <span
                      title={l.dica}
                      className="inline-block shrink-0 w-1.5 h-1.5 rounded-full bg-amber-500 dark:bg-amber-400"
                    />
                  )}
                </span>
                <span className="block text-[11px] text-[#4a6a8e] dark:text-slate-400 font-semibold">{l.pais}</span>
              </td>
              <td className="py-2 pl-2 text-right text-sm font-bold whitespace-nowrap" title={l.dica}>
                {l.estado === 'carregando' ? (
                  <span className="text-[#4a6a8e] dark:text-slate-500 animate-pulse">...</span>
                ) : l.estado === 'offline' ? (
                  <span className="text-amber-600 dark:text-amber-400">—</span>
                ) : l.estado === 'desatualizado' ? (
                  <span className="text-[#4a6a8e] dark:text-slate-500">
                    {l.taxa}
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      desat.
                    </span>
                  </span>
                ) : (
                  <span className={l.destaque ? 'text-[#004ac6] dark:text-blue-400' : 'text-[#04101e] dark:text-slate-200'}>
                    {l.taxa}
                    {l.hora && (
                      <span className="block text-[11px] font-semibold text-[#4a6a8e] dark:text-slate-400">{l.hora}</span>
                    )}
                  </span>
                )}
                {l.anunciada && l.estado !== 'carregando' && (
                  <span className="block text-[11px] font-semibold text-[#294c72] dark:text-slate-300">{l.anunciada}</span>
                )}
              </td>
              <td
                className="py-2 pl-2 pr-1 text-right text-sm whitespace-nowrap text-[#294c72] dark:text-slate-300"
                title={l.dicaProxima}
              >
                {l.proxima}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
