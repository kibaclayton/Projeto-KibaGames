import type { TrophySyncResult } from '../services/api';
import { STEAM_PRIVACY_URL, summarizeSync } from '../services/syncSummary';

/** Resultado de "Sincronizar agora", usado na página Troféus e nos Ajustes. */
export function SyncResult({ result, emptyText }: { result: TrophySyncResult; emptyText: string }) {
  const { headline, blocked, others, changed, levelsNote } = summarizeSync(result, emptyText);
  return <div className="trophy-result">
    <p role="status">{headline}</p>
    {levelsNote && <p role="status" className="muted">{levelsNote}</p>}
    {blocked.map(group => <div key={group.message} className="confirm-box" role="alert">
      <p>{group.message}</p>
      <p className="muted">{group.count === 1 ? '1 jogo ficou' : `${group.count} jogos ficaram`} sem atualização por esse motivo.</p>
      {group.privacyLink && <p className="muted"><a href={STEAM_PRIVACY_URL} target="_blank" rel="noreferrer noopener">Abrir a privacidade da Steam</a>. O link abre a conta que estiver conectada no navegador: confira se é a certa.</p>}
    </div>)}
    {changed.length > 0 && <ul>{changed.map(game => <li key={game.id}>{game.nome}: {game.antes.obtidos}/{game.antes.total} → {game.obtidos}/{game.total}</li>)}</ul>}
    {others.length > 0 && <details className="trophy-own-key"><summary>{others.length === 1 ? '1 jogo ficou' : `${others.length} jogos ficaram`} de fora (ver quais)</summary>
      <ul>{others.map(game => <li key={game.id}>{game.nome}: {game.motivo}</li>)}</ul></details>}
  </div>;
}
