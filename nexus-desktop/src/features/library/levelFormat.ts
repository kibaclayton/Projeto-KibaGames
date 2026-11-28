/** Contas e textos dos níveis de troféu que a tela faz sozinha; pontos, nível e ranking vêm prontos do serviço. */
import type { TrophyCounts } from '../../services/api';

export const TROPHY_KINDS: [keyof TrophyCounts, string][] = [['platina', 'Platina'], ['ouro', 'Ouro'], ['prata', 'Prata'], ['bronze', 'Bronze']];
const MAX_TOTAL = 1_000_000;

export const levelPercent = (card: { no_nivel: number; proximo: number }) => card.proximo ? Math.floor(card.no_nivel * 100 / card.proximo) : 100;

export const playHours = (minutes: number) => minutes > 0 && minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60).toLocaleString('pt-BR')} h`;

export const tierClass = (tier: string) => `tier-${tier.split(' ')[0].toLowerCase()}`;

/** Os quatro campos digitados: devolve os totais ou a explicação do primeiro campo que não serve. */
export function parseTotals(fields: Record<keyof TrophyCounts, string>): TrophyCounts | string {
  const totals = {} as TrophyCounts;
  for (const [kind, label] of TROPHY_KINDS) {
    const typed = fields[kind].trim();
    if (!typed) return `Preencha o campo ${label} (use 0 se não tiver nenhum).`;
    // "1.404" é como o número aparece em português; qualquer outro ponto ou vírgula não é um total.
    if (!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(typed)) return `Em ${label}, digite um número inteiro.`;
    const value = Number(typed.replaceAll('.', ''));
    if (value > MAX_TOTAL) return `Em ${label}, o máximo é ${MAX_TOTAL.toLocaleString('pt-BR')}.`;
    totals[kind] = value;
  }
  return totals;
}
