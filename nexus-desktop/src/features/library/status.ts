/**
 * Prateleiras da biblioteca, a forma principal de organizar os jogos. O banco guarda `status_avancado`; vazio é
 * "automático" e segue a mesma regra do serviço (`SHELF_SQL` em service.py): 100% é zerado, jornada em andamento ou
 * progresso é jogando, o resto é "quero jogar".
 */
export type Shelf = 'jogando' | 'quero' | 'pausado' | 'zerado' | 'abandonado' | 'desejo';

export const SHELVES: { key: Shelf; label: string; status: string; hint: string }[] = [
  { key: 'jogando', label: 'Jogando', status: 'Jogando', hint: 'Estou jogando agora' },
  { key: 'quero', label: 'Quero jogar', status: 'Na fila', hint: 'Tenho e ainda vou jogar' },
  { key: 'pausado', label: 'Pausado', status: 'Pausado', hint: 'Parei, mas pretendo voltar' },
  { key: 'zerado', label: 'Zerado', status: 'Concluído', hint: 'Já terminei' },
  { key: 'abandonado', label: 'Abandonado', status: 'Abandonado', hint: 'Não vou continuar' },
  { key: 'desejo', label: 'Lista de desejos', status: 'Desejo', hint: 'Ainda não tenho o jogo' },
];

export function shelfOf(game: { status_avancado: string; progresso: number; ainda_jogando: boolean }): Shelf {
  const explicit = SHELVES.find(shelf => shelf.status === game.status_avancado);
  if (explicit) return explicit.key;
  if (game.progresso >= 100) return 'zerado';
  return game.ainda_jogando || game.progresso > 0 ? 'jogando' : 'quero';
}

export const shelfInfo = (key: Shelf) => SHELVES.find(shelf => shelf.key === key)!;

/** O que muda no jogo ao trocar de prateleira. Zerado completa o progresso; sair de "jogando" encerra o "ainda jogando". */
export function shelfPatch(key: Shelf) {
  return { status_avancado: shelfInfo(key).status, ...(key === 'zerado' ? { progresso: 100 } : {}), ...(key === 'jogando' ? {} : { ainda_jogando: false }) };
}
