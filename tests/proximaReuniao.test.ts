import { readFileSync } from 'fs';
import { join } from 'path';
import { proximaReuniao } from '../lib/proximaReuniao';

const ler = (arq: string) => readFileSync(join(__dirname, '..', 'public', arq), 'utf8');

describe('proximaReuniao', () => {
  test('BCE: em 13/12/2026 a próxima é 17/12/2026', () => {
    expect(proximaReuniao(ler('bce.md'), '+01:00', Date.parse('2026-12-13T12:00:00Z'))).toBe('17/12/2026');
  });
  test('BCE: depois de 17/12/2026 passa para 04/02/2027', () => {
    expect(proximaReuniao(ler('bce.md'), '+01:00', Date.parse('2026-12-18T12:00:00Z'))).toBe('04/02/2027');
  });
  test('Copom e FOMC continuam iguais ao portal atual', () => {
    const agora = Date.parse('2026-12-13T12:00:00Z');
    expect(proximaReuniao(ler('copom.md'), '-03:00', agora)).toBe('27/01/2027');
    expect(proximaReuniao(ler('fomc.md'), '-04:00', agora)).toBe('27/01/2027');
  });
  test('o dia da reunião ainda conta como próxima', () => {
    expect(proximaReuniao(ler('copom.md'), '-03:00', Date.parse('2027-01-27T20:00:00Z'))).toBe('27/01/2027');
  });
  test('sem datas futuras: A definir', () => {
    expect(proximaReuniao(ler('bce.md'), '+01:00', Date.parse('2030-01-01T00:00:00Z'))).toBe('A definir');
  });
});
