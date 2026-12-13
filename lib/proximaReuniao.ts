// Próxima reunião a partir de um calendário em Markdown (public/copom.md,
// public/fomc.md, public/bce.md). Cada linha da tabela é "| nome | DD/MM/AAAA |".
// A reunião conta como "próxima" até o fim do dia dela no fuso informado.

export function proximaReuniao(texto: string, fuso: string, agora: number = Date.now()): string {
  for (const linha of texto.split('\n')) {
    const m = linha.match(/\|\s*([^|]+)\s*\|\s*(\d{2}\/\d{2}\/\d{4})\s*\|/);
    if (!m || m[1].includes('Reunião |')) continue;
    const data = m[2].trim();
    const [dia, mes, ano] = data.split('/');
    if (new Date(`${ano}-${mes}-${dia}T23:59:59${fuso}`).getTime() >= agora) return data;
  }
  return 'A definir';
}
