import { useEffect, useState } from 'react';
import { Award, Link2, RefreshCw, Settings2, Trophy } from 'lucide-react';
import { SyncResult } from '../../components/SyncResult';
import { Button, Panel } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import { SOURCE_NAMES, type Collection, type TrophyOverview, type TrophyOverviewItem, type TrophySyncResult } from '../../services/api';
import { GameEditor } from './GameEditor';
import { TrophyGameRow } from './TrophyGameRow';
import { TrophyLevels } from './TrophyLevels';
import { TrophyViewer } from './TrophyViewer';

type Filter = 'todos' | 'ligados' | 'platinados' | 'andamento' | 'manuais';
const FILTERS: [Filter, string][] = [['todos', 'Todos'], ['ligados', 'Com fonte'], ['andamento', 'Em andamento'], ['platinados', 'Platinados'], ['manuais', 'Manuais']];

function keep(item: TrophyOverviewItem, filter: Filter) {
  if (filter === 'ligados') return Boolean(item.fonte);
  if (filter === 'platinados') return item.platinado;
  if (filter === 'andamento') return item.trofeus_total > 0 && !item.platinado;
  if (filter === 'manuais') return !item.fonte;
  return true;
}

/**
 * Página Troféus: a coleção inteira vista pelas conquistas. Totais do perfil, sincronização com as fontes vinculadas e um
 * cartão por jogo com a barra obtidos/total; tocar no jogo abre o menu dele (abrir, editar, troféus, excluir).
 */
export function TrophyHub({ onLogin, onOpenSettings, onOpenGame, onOpenGuide }: { onLogin: () => void; onOpenSettings: () => void; onOpenGame: (gameId: number) => void; onOpenGuide: (gameId: number) => void }) {
  const { api, session, restoring, refreshSummary } = useBackend();
  const [data, setData] = useState<TrophyOverview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState<Filter>('todos');
  const [viewing, setViewing] = useState<number | null>(null);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  useEffect(() => {
    if (!session) return;
    let active = true;
    api.collections().then(list => { if (active) setCollections(list); }).catch(() => { /* sem coleções o editor continua útil */ });
    return () => { active = false; };
  }, [api, session, revision]);
  const [syncing, setSyncing] = useState(false);
  const [sync, setSync] = useState<TrophySyncResult | null>(null);
  const [syncError, setSyncError] = useState('');
  const [syncFrom, setSyncFrom] = useState<'nivel' | 'biblioteca'>('nivel');
  useEffect(() => {
    if (!session) { setData(null); setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    api.trophyOverview(controller.signal).then(result => { if (!controller.signal.aborted) { setData(result); setError(''); setLoading(false); } })
      .catch(cause => { if (!controller.signal.aborted) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os troféus.'); setLoading(false); } });
    return () => controller.abort();
  }, [api, session, revision]);
  if (!session) return <Panel className="empty-state"><div className="empty-icon"><Trophy size={28} /></div><h3>Seus troféus, todos num só lugar</h3><p>{restoring ? 'Restaurando sua sessão…' : 'Entre no seu perfil para ver as conquistas de cada jogo.'}</p>{!restoring && <Button variant="primary" onClick={onLogin}>Entrar</Button>}</Panel>;

  // Depois de editar, excluir ou ver troféus: a lista, os níveis e os totais do menu são lidos de novo.
  const reload = () => { setRevision(n => n + 1); void refreshSummary(); };

  async function syncNow(from: 'nivel' | 'biblioteca') {
    setSyncing(true); setSync(null); setSyncError(''); setSyncFrom(from);
    try { const result = await api.syncTrophies(); setSync(result); setRevision(n => n + 1); void refreshSummary(); }
    catch (cause) { setSyncError(cause instanceof Error ? cause.message : 'Não foi possível sincronizar.'); }
    finally { setSyncing(false); }
  }
  const items = data ? data.itens.filter(item => keep(item, filter)) : [];
  const totals = data?.totais;
  const percent = totals && totals.total ? Math.round(totals.obtidos * 100 / totals.total) : 0;
  // O resultado fica junto do botão que pediu: as duas partes da página ficam longe uma da outra no celular.
  const feedback = <>{syncError && <p role="alert" className="form-error">{syncError}</p>}{sync && <SyncResult result={sync} emptyText="Nenhum jogo ligado a uma fonte vinculada." />}</>;

  return <section className="trophy-hub" aria-labelledby="trophy-hub-title">
    <h2 id="trophy-hub-title" className="visually-hidden">Troféus</h2>
    {error && <p role="alert" className="form-error">{error}</p>}
    <TrophyLevels revision={revision} syncing={syncing} feedback={syncFrom === 'nivel' ? feedback : null} onSync={() => void syncNow('nivel')} onOpenSettings={onOpenSettings} />
    {/* As contagens da biblioteca incluem jogos digitados à mão; as dos níveis, não. O título separa as duas. */}
    <h3 className="level-title">Sua biblioteca</h3>
    {totals && <div className="trophy-stats">
      <div><span className="eyebrow">CONQUISTAS</span><strong>{totals.obtidos}</strong><small>de {totals.total} · {percent}%</small></div>
      <div><span className="eyebrow">PLATINADOS</span><strong>{totals.platinados}</strong><small>de {totals.com_trofeus} com troféus</small></div>
      <div><span className="eyebrow">LIGADOS A UMA FONTE</span><strong>{totals.ligados}</strong><small>de {totals.jogos} jogos</small></div>
      <div className="trophy-stats-actions">
        {data!.fontes_vinculadas.length
          ? <Button variant="primary" disabled={syncing} onClick={() => void syncNow('biblioteca')}><RefreshCw size={16} /> {syncing ? 'Sincronizando…' : 'Sincronizar agora'}</Button>
          : <Button variant="primary" onClick={onOpenSettings}><Link2 size={16} /> Vincular Steam ou RetroAchievements</Button>}
        <Button variant="ghost" onClick={onOpenSettings}><Settings2 size={16} /> Importar jogos da conta</Button>
      </div>
    </div>}
    {syncFrom === 'biblioteca' && feedback}
    {data && data.fontes_vinculadas.length > 0 && <p className="muted">Fontes vinculadas: {data.fontes_vinculadas.map(source => SOURCE_NAMES[source]).join(', ')}. Nesta lista, troféus de PlayStation, Xbox e Nintendo são manuais; o nível PlayStation usa os totais digitados na aba PlayStation.</p>}
    <div className="family-chips" role="group" aria-label="Filtro">{FILTERS.map(([value, label]) => <button key={value} type="button" className={`chip ${filter === value ? 'selected' : ''}`} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
    {loading && !data ? <p role="status">Carregando troféus…</p>
      : items.length === 0 ? <Panel className="empty-state"><div className="empty-icon"><Award size={28} /></div><h3>{data && data.itens.length === 0 ? 'Nenhum jogo ainda' : 'Nada neste filtro'}</h3><p>{data && data.itens.length === 0 ? 'Importe os jogos da sua conta Steam em Conta e preferências ou adicione um jogo na Biblioteca.' : 'Escolha outro filtro acima.'}</p></Panel>
      : <ul className="trophy-games">{items.map(item => <TrophyGameRow key={item.id} item={item} menuOpen={menuFor === item.id} onMenu={open => setMenuFor(open ? item.id : null)}
        onOpenGame={() => onOpenGame(item.id)} onGuide={() => onOpenGuide(item.id)} onEdit={() => setEditing(item.id)} onTrophies={() => setViewing(item.id)} onDeleted={reload} />)}</ul>}
    {editing !== null && <GameEditor gameId={editing} collections={collections} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    {viewing !== null && <TrophyViewer gameId={viewing} onClose={changed => { setViewing(null); if (changed) reload(); }} />}
  </section>;
}
