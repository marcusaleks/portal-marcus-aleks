// Decisões de juros já anunciadas pelos bancos centrais, com a data em que
// passam a valer.
//
// Por que existe: as fontes do portal mostram a taxa em vigor em cada dia,
// e só depois que ela vale.
// - BCE (ECB Data Portal): a nova taxa aparece no próprio dia em que passa a
//   valer, mas não antes. Entre o anúncio e a vigência o portal não avisava
//   que a taxa ia mudar.
// - Japão (BIS WS_CBPOL): o BIS publica com uns 3 dias úteis de atraso. Depois
//   que a nova taxa passa a valer, o portal seguia com a antiga até o BIS
//   alcançar.
//
// Esta tabela é mantida à mão, a cada decisão que mude a taxa, com o
// comunicado oficial como fonte. Com `validaAte` (a próxima decisão marcada no
// calendário oficial, de public/*.md), a entrada também serve de reserva
// enquanto a fonte estiver fora do ar: até a véspera dessa data a taxa não
// tem como ter mudado. Sem `validaAte`, a reserva dura só IDADE_MAXIMA_DIAS. Ela nunca substitui uma fonte que já tenha
// dado igual ou mais novo que a vigência: assim que a fonte alcança, vale a
// fonte. Entradas antigas podem ficar aqui sem efeito.

import { IDADE_MAXIMA_DIAS, idadeEmDias, type Observacao } from './bancosCentrais';

export type BancoDecisao = 'BCE' | 'BOE' | 'JP' | 'CN';

export type Decisao = {
  banco: BancoDecisao;
  valor: number; // % ao ano
  anunciada: string; // ISO "YYYY-MM-DD"
  vigencia: string; // ISO "YYYY-MM-DD", primeiro dia em que vale
  fonte: string; // comunicado oficial
  // Próxima decisão marcada no calendário oficial. Com a fonte fora do ar, a
  // taxa vale como reserva até a véspera dessa data.
  validaAte?: string; // ISO "YYYY-MM-DD"
};

export const DECISOES: readonly Decisao[] = [
  {
    banco: 'BCE',
    valor: 2.75,
    anunciada: '2026-12-17',
    vigencia: '2026-12-23',
    fonte: 'BCE, decisões de política monetária de 17/12/2026 (taxa de depósito)',
  },
  {
    banco: 'JP',
    valor: 1.5,
    anunciada: '2026-12-18',
    vigencia: '2026-12-21',
    fonte: 'BoJ, Change in the Guideline for Money Market Operations, 18/12/2026',
    validaAte: '2027-01-22', // 1ª reunião de 2027 (public/boj.md)
  },
  {
    banco: 'CN',
    valor: 3.0,
    anunciada: '2026-12-21',
    vigencia: '2026-12-21',
    fonte: 'LPR de 1 ano de dez/2026, National Interbank Funding Center, 21/12/2026 (mantida em 3,0%)',
    validaAte: '2027-01-20', // LPR jan/2027 (public/pboc.md)
  },
];

export type TaxaComDecisao = {
  atual: Observacao | null; // taxa em vigor hoje (da fonte ou da decisão)
  origem: 'fonte' | 'decisao' | null;
  proxima: { valor: number; vigencia: string } | null; // anunciada, ainda não vale
  // Só quando a fonte está fora e a taxa vem da reserva até a próxima decisão.
  reservaAte?: string;
};

/** Data de hoje em UTC, "YYYY-MM-DD". */
export function hojeIso(agora: Date): string {
  return agora.toISOString().slice(0, 10);
}

/**
 * Junta a observação da fonte com as decisões anunciadas de um banco.
 * - Se uma decisão já vale e a fonte ainda não chegou à data de vigência,
 *   a taxa em vigor é a da decisão.
 * - Se uma decisão já foi anunciada e ainda não vale, ela vem em `proxima`.
 */
export function aplicarDecisoes(
  banco: BancoDecisao,
  obs: Observacao | null,
  agora: Date,
  decisoes: readonly Decisao[] = DECISOES,
): TaxaComDecisao {
  const hoje = hojeIso(agora);
  const doBanco = decisoes.filter((d) => d.banco === banco && d.anunciada <= hoje);

  const vigentes = doBanco.filter((d) => d.vigencia <= hoje).sort((a, b) => (a.vigencia < b.vigencia ? 1 : -1));
  const ultimaVigente = vigentes[0];

  let atual = obs;
  let origem: TaxaComDecisao['origem'] = obs ? 'fonte' : null;
  // Só substitui a fonte quando ela ainda tem dado de antes da vigência.
  if (obs && ultimaVigente && obs.data < ultimaVigente.vigencia) {
    atual = { data: ultimaVigente.vigencia, valor: ultimaVigente.valor };
    origem = 'decisao';
  }
  // Fonte fora do ar (obs null):
  // - com `validaAte`, a decisão vale até a véspera da próxima decisão marcada,
  //   porque antes dela a taxa não muda;
  // - sem `validaAte`, só se ela passou a valer há poucos dias (mesmo limite
  //   de um dado "live"), porque uma decisão antiga pode já ter sido trocada
  //   por outra que não está na tabela.
  // Fora disso o banco fica offline como antes.
  let reservaAte: string | undefined;
  if (!obs && ultimaVigente) {
    const { validaAte } = ultimaVigente;
    const vale = validaAte ? hoje < validaAte : idadeEmDias(ultimaVigente.vigencia, agora) <= IDADE_MAXIMA_DIAS;
    if (vale) {
      atual = { data: ultimaVigente.vigencia, valor: ultimaVigente.valor };
      origem = 'decisao';
      if (validaAte) reservaAte = validaAte;
    }
  }

  const futuras = doBanco.filter((d) => d.vigencia > hoje).sort((a, b) => (a.vigencia < b.vigencia ? -1 : 1));
  const futura = futuras[0];
  const proxima =
    futura && (!atual || futura.valor !== atual.valor) ? { valor: futura.valor, vigencia: futura.vigencia } : null;

  return reservaAte ? { atual, origem, proxima, reservaAte } : { atual, origem, proxima };
}
