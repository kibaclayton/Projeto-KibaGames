/** Organiza o resultado da sincronização: o que vale para a conta inteira aparece uma vez só, com a contagem. */
import type { TrophySyncResult } from './api';

export const STEAM_PRIVACY_URL = 'https://steamcommunity.com/my/edit/settings';
// Depois de um motivo destes o serviço não pergunta pelos outros jogos da fonte: repeti-lo jogo a jogo não informa nada.
const ACCOUNT_WIDE = new Set(['privado', 'credenciais', 'indisponivel', 'nao_vinculada']);

export function summarizeSync(result: TrophySyncResult, emptyText: string) {
  const blocked = new Map<string, { message: string; count: number; privacyLink: boolean }>();
  const others: TrophySyncResult['ignorados'] = [];
  for (const game of result.ignorados) {
    if (!ACCOUNT_WIDE.has(game.codigo)) { others.push(game); continue; }
    const group = blocked.get(game.motivo) ?? { message: game.motivo, count: 0, privacyLink: game.codigo === 'privado' };
    group.count += 1;
    blocked.set(game.motivo, group);
  }
  const updated = result.atualizados.length;
  const changed = result.atualizados.filter(game => game.mudou);
  let headline = emptyText;
  if (result.total > 0 && updated === 0) headline = result.total === 1 ? 'O jogo não foi atualizado.' : `Nenhum dos ${result.total} jogos foi atualizado.`;
  else if (result.total > 0) headline = `${updated} de ${result.total} jogos atualizados; ${changed.length === 1 ? '1 mudou' : `${changed.length} mudaram`}.`;
  const pending = result.sem_classificacao ?? 0;
  const levelsNote = pending ? `${pending === 1 ? '1 jogo ficou' : `${pending} jogos ficaram`} sem classificação nova nos níveis, porque a Steam não informou a raridade. A anterior continua valendo; sincronize de novo mais tarde.` : '';
  return { headline, blocked: [...blocked.values()], others, changed, levelsNote };
}
