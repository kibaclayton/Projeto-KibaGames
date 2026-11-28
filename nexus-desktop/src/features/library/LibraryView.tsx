import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Folder, FolderInput, FolderPlus, Gamepad2, Grid2X2, List, MoreHorizontal, Plus, Search, Star, X } from 'lucide-react';
import { Button, Modal, Panel } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import type { Collection, Game, GameSort } from '../../services/api';
import { CoverImage } from './CoverImage';
import { GameCard } from './GameCard';
import { TrophyViewer } from './TrophyViewer';
import { SHELVES, shelfPatch, type Shelf } from './status';

type Sort = Exclude<GameSort, 'colecao'>;
const SORTS: [Sort, string][] = [['minha', 'Minha ordem'], ['nome', 'Nome'], ['recentes', 'Mais recentes'], ['progresso', 'Progresso']];
const GENRES = ['RPG', 'Ação', 'FPS', 'Aventura', 'Terror', 'Estratégia'];
const FULL_VIEW = 100;
const PAGE_SIZE = 30;
const sortKey = 'nexus-wolfs:ordenacao';
function initialSort(): Sort { try { const saved = localStorage.getItem(sortKey); return SORTS.some(([v]) => v === saved) ? saved as Sort : 'minha'; } catch { return 'minha'; } }

/** O que a pessoa escolheu em "Meus jogos". Fica no App para sobreviver à ida e volta da página de um jogo. */
export interface LibraryFilters {
  view: 'jogos' | 'colecoes'; shelf: Shelf | ''; search: string; platform: string; genre: string; favorite: boolean;
  sort: Sort; layout: 'grid' | 'list'; page: number; collectionId: number | null;
}
export const initialFilters = (): LibraryFilters => ({ view: 'jogos', shelf: '', search: '', platform: '', genre: '', favorite: false, sort: initialSort(), layout: 'grid', page: 1, collectionId: null });

/**
 * Meus jogos: uma tela só. Em cima, as prateleiras (situação); abaixo, busca e filtros; "Coleções" é a outra visão
 * das mesmas capas. Arrastar reordena só em "Minha ordem" sem filtros; soltar sobre uma coleção move o jogo; o menu do
 * card faz tudo isso sem mouse.
 */
export function LibraryView({ filters, onFilters, onOpenGame, onOpenGuide, onAdd, onLogin }: {
  filters: LibraryFilters; onFilters: (change: Partial<LibraryFilters>) => void; onOpenGame: (id: number) => void; onOpenGuide: (id: number) => void; onAdd: () => void; onLogin: () => void;
}) {
  const { session, api, summary, refreshSummary, restoring } = useBackend();
  const { view, shelf, search, platform, genre, favorite: onlyFavorites, sort, layout, page, collectionId } = filters;
  const [query, setQuery] = useState(search.trim());
  const [games, setGames] = useState<Game[]>([]);
  const [total, setTotal] = useState(0);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [trophyGame, setTrophyGame] = useState<number | null>(null);
  const [collectionEditor, setCollectionEditor] = useState<{ id: number | null; name: string; cover: string | null } | null>(null);
  const [deleteCollection, setDeleteCollection] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const [collectionBusy, setCollectionBusy] = useState(false);
  const [collectionError, setCollectionError] = useState('');
  const [dragging, setDragging] = useState<number | null>(null);
  const [dropHint, setDropHint] = useState<{ id: number; where: 'before' | 'after' } | null>(null);
  const [dragOverCollection, setDragOverCollection] = useState<number | null>(null);
  const [orderNote, setOrderNote] = useState('');
  const previousOrder = useRef<Game[] | null>(null);

  const folders = view === 'colecoes' && collectionId === null;
  const inCollection = view === 'colecoes' && collectionId !== null;
  const filtered = Boolean(query || platform || genre || onlyFavorites || shelf);
  const manual = view === 'jogos' && sort === 'minha' && !filtered;
  const limit = manual ? FULL_VIEW : PAGE_SIZE;
  const canReorder = manual && !loading && total <= FULL_VIEW && games.length === total && total > 1;

  const previousSearch = useRef(search);
  useEffect(() => {
    if (previousSearch.current === search) return;
    previousSearch.current = search;
    const timer = setTimeout(() => { setQuery(search.trim()); onFilters({ page: 1 }); }, 300);
    return () => clearTimeout(timer);
  }, [search, onFilters]);
  useEffect(() => { try { localStorage.setItem(sortKey, sort); } catch { /* preferência de dispositivo opcional */ } }, [sort]);
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    setLoading(true); setError(''); setGames([]);
    const listing = folders ? Promise.resolve({ itens: [] as Game[], total: 0 })
      : api.games(inCollection ? { colecao_id: collectionId ?? undefined, pagina: page, limite: PAGE_SIZE, ordenacao: 'colecao' }
        : { busca: query, genero: genre, plataforma: platform, situacao: shelf, ...(onlyFavorites ? { favorito: true } : {}), pagina: page, limite: limit, ordenacao: sort }, controller.signal);
    Promise.all([listing, api.collections()])
      .then(([result, list]) => {
        if (controller.signal.aborted) return;
        setGames(result.itens); setTotal(result.total); setCollections(list);
        const last = Math.max(1, Math.ceil(result.total / limit));
        if (!folders && page > last) onFilters({ page: last });
      })
      .catch(cause => { if (!controller.signal.aborted) setError(cause.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [api, session, query, genre, platform, shelf, onlyFavorites, page, collectionId, revision, sort, limit, folders, inCollection, onFilters]);

  function reload() { setRevision(n => n + 1); void refreshSummary(); }
  async function change(gameId: number, action: () => Promise<unknown>) {
    setPending(gameId); setError('');
    try { await action(); reload(); }
    catch (cause) { setError((cause as Error).message); }
    finally { setPending(null); }
  }
  const moveToCollection = (gameId: number, target: number | null) => { setDragOverCollection(null); return change(gameId, () => api.patchGame(gameId, { colecao_id: target, grupo: '' })); };
  async function reorder(next: Game[]) {
    previousOrder.current = games;
    setGames(next); setOrderNote('');
    try { await api.reorderGames(next.map(game => game.id)); setOrderNote('Ordem salva.'); }
    catch (cause) { setGames(previousOrder.current ?? next); setOrderNote(`A ordem não foi salva: ${(cause as Error).message}`); }
  }
  function move(gameId: number, direction: -1 | 1) {
    const index = games.findIndex(game => game.id === gameId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= games.length) return;
    const next = [...games];
    [next[index], next[target]] = [next[target], next[index]];
    void reorder(next);
  }
  function dropOnCard(event: DragEvent<HTMLElement>, targetId: number) {
    event.preventDefault();
    const hint = dropHint;
    setDropHint(null); setDragging(null);
    const sourceId = Number(event.dataTransfer.getData('application/x-nexus-game'));
    if (!canReorder || !sourceId || sourceId === targetId || !hint) return;
    const without = games.filter(game => game.id !== sourceId);
    const moving = games.find(game => game.id === sourceId);
    const targetIndex = without.findIndex(game => game.id === targetId);
    if (!moving || targetIndex < 0) return;
    without.splice(hint.where === 'after' ? targetIndex + 1 : targetIndex, 0, moving);
    void reorder(without);
  }
  function dragFor(game: Game) {
    return {
      dragging: dragging === game.id,
      hint: dropHint?.id === game.id ? dropHint.where : null,
      onDragStart: () => setDragging(game.id),
      onDragOver: canReorder ? (event: DragEvent<HTMLElement>) => {
        if (dragging === null || dragging === game.id) return;
        event.preventDefault();
        const box = event.currentTarget.getBoundingClientRect();
        const after = layout === 'list' ? event.clientY > box.top + box.height / 2 : event.clientX > box.left + box.width / 2;
        setDropHint({ id: game.id, where: after ? 'after' : 'before' });
      } : undefined,
      onDrop: canReorder ? (event: DragEvent<HTMLElement>) => dropOnCard(event, game.id) : undefined,
      onDragEnd: () => { setDragging(null); setDropHint(null); setDragOverCollection(null); },
    };
  }
  async function saveCollection(event: FormEvent) {
    event.preventDefault(); if (!collectionEditor) return; setCollectionBusy(true); setCollectionError('');
    try {
      if (collectionEditor.id === null) await api.createCollection(collectionEditor.name.trim());
      else await api.updateCollection(collectionEditor.id, collectionEditor.name.trim(), collectionEditor.cover);
      setCollectionEditor(null); reload();
    } catch (cause) { setCollectionError((cause as Error).message); }
    finally { setCollectionBusy(false); }
  }
  const openCollectionEditor = (collection?: Collection) => { setCollectionEditor(collection ? { id: collection.id, name: collection.nome, cover: collection.capa_id } : { id: null, name: '', cover: null }); setDeleteCollection(false); setCollectionError(''); };

  if (!session) return <Panel className="empty-state"><div className="empty-icon"><Gamepad2 size={30} /></div><h2>{restoring ? 'Entrando…' : 'Quem vai jogar?'}</h2><p>{restoring ? 'Reconhecendo o perfil lembrado neste aparelho.' : 'Entre no seu perfil para ver os seus jogos.'}</p>{!restoring && <Button variant="primary" onClick={onLogin}>Entrar</Button>}</Panel>;
  const selectedCollection = collections.find(c => c.id === collectionId);
  const clearFilters = () => { setQuery(''); previousSearch.current = ''; onFilters({ search: '', shelf: '', platform: '', genre: '', favorite: false, page: 1 }); };
  const grid = <div className={layout === 'grid' ? 'game-grid' : 'game-list'}>{games.map((game, index) => <GameCard key={game.id} game={game} list={layout === 'list'} pending={pending !== null}
    onOpen={() => onOpenGame(game.id)} onFavorite={() => void change(game.id, () => api.patchGame(game.id, { favorito: !game.favorito }))}
    menu={{ collections, onShelf: next => void change(game.id, () => api.patchGame(game.id, shelfPatch(next))), onMoveToCollection: target => void moveToCollection(game.id, target), onMove: canReorder ? direction => move(game.id, direction) : undefined, onGuide: () => onOpenGuide(game.id), onTrophies: summary?.acesso.permissoes.trofeus === false ? undefined : () => setTrophyGame(game.id),first: index === 0, last: index === games.length - 1 }}
    drag={dragFor(game)} />)}</div>;
  const skeleton = <div className="game-grid" aria-label="Carregando jogos" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <div className="card-skeleton" key={i} />)}</div>;
  const pages = Math.max(1, Math.ceil(total / limit));
  const pagination = pages > 1 && <nav className="pagination" aria-label="Páginas de jogos"><Button disabled={page <= 1 || loading} onClick={() => onFilters({ page: page - 1 })}><ChevronLeft size={16} /> Anterior</Button><span>Página {page} de {pages}</span><Button disabled={page >= pages || loading} onClick={() => onFilters({ page: page + 1 })}>Próxima <ChevronRight size={16} /></Button></nav>;
  const layoutSwitch = <div className="layout-switch" aria-label="Visualização"><Button variant="ghost" aria-label="Grade de capas" aria-pressed={layout === 'grid'} onClick={() => onFilters({ layout: 'grid' })}><Grid2X2 size={17} /></Button><Button variant="ghost" aria-label="Lista de jogos" aria-pressed={layout === 'list'} onClick={() => onFilters({ layout: 'list' })}><List size={17} /></Button></div>;

  return <div className="library-view">
    <div className="view-switch" role="group" aria-label="Ver como">
      <button type="button" aria-pressed={view === 'jogos'} className={view === 'jogos' ? 'selected' : ''} onClick={() => onFilters({ view: 'jogos', collectionId: null, page: 1 })}><Gamepad2 size={16} /> Jogos</button>
      <button type="button" aria-pressed={view === 'colecoes'} className={view === 'colecoes' ? 'selected' : ''} onClick={() => onFilters({ view: 'colecoes', collectionId: null, page: 1 })}><Folder size={16} /> Coleções</button>
    </div>
    {error && <div role="alert" className="form-error">{error}<Button onClick={() => setRevision(n => n + 1)}>Tentar novamente</Button></div>}

    {view === 'jogos' && <>
      <div className="shelf-tabs" role="group" aria-label="Situação">
        {[{ key: '' as const, label: 'Todos' }, ...SHELVES].map(item => <button key={item.key} type="button" className={`shelf-tab ${shelf === item.key ? 'selected' : ''}`} aria-pressed={shelf === item.key} onClick={() => onFilters({ shelf: item.key, page: 1 })}>
          {item.label} <span>{item.key === '' ? summary?.total ?? '' : summary?.situacoes[item.key] ?? ''}</span></button>)}
      </div>
      <div className="library-toolbar">
        <div className="search-field"><Search size={18} /><input type="search" aria-label="Buscar nos meus jogos" placeholder="Buscar nos meus jogos…" value={search} onChange={e => onFilters({ search: e.target.value })} /></div>
        <select className="input" aria-label="Plataforma" value={platform} onChange={e => onFilters({ platform: e.target.value, page: 1 })}><option value="">Todas as plataformas</option>{(summary?.plataformas ?? []).map(item => <option key={item}>{item}</option>)}</select>
        <select className="input" aria-label="Gênero" value={genre} onChange={e => onFilters({ genre: e.target.value, page: 1 })}><option value="">Todos os gêneros</option>{GENRES.map(item => <option key={item}>{item}</option>)}</select>
        <select className="input" aria-label="Ordenar por" value={sort} onChange={e => onFilters({ sort: e.target.value as Sort, page: 1 })}>{SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        <button type="button" className={`chip favorite-filter ${onlyFavorites ? 'selected' : ''}`} aria-pressed={onlyFavorites} onClick={() => onFilters({ favorite: !onlyFavorites, page: 1 })}><Star size={14} fill={onlyFavorites ? 'currentColor' : 'none'} /> Favoritos</button>
        {layoutSwitch}
      </div>
      <p className="muted result-line" role="status">{loading ? 'Carregando…' : `${total} jogo${total !== 1 ? 's' : ''}`}{canReorder ? ' · arraste uma capa para mudar a ordem' : ''}{orderNote && ` · ${orderNote}`}
        {filtered && <button type="button" className="link-button" onClick={clearFilters}><X size={12} /> Limpar filtros</button>}</p>
      {dragging !== null && collections.length > 0 && <div className="collection-drop-bar" role="group" aria-label="Soltar numa coleção">{collections.map(collection => <div key={collection.id} className={`collection-drop ${dragOverCollection === collection.id ? 'drop-target' : ''}`} onDragOver={event => { event.preventDefault(); setDragOverCollection(collection.id); }} onDragLeave={() => setDragOverCollection(null)} onDrop={event => { event.preventDefault(); const id = Number(event.dataTransfer.getData('application/x-nexus-game')); setDragging(null); setDropHint(null); if (id) void moveToCollection(id, collection.id); }}><FolderInput size={14} /> {collection.nome}</div>)}</div>}
      {loading ? skeleton : games.length ? grid : !error && <Panel className="empty-state"><div className="empty-icon"><Gamepad2 size={28} /></div><h3>{filtered ? 'Nada com esses filtros' : 'Sua biblioteca está vazia'}</h3><p>{filtered ? 'Limpe os filtros ou escolha outra situação.' : 'Adicione um jogo pelo nome; a capa e a ficha vêm sozinhas.'}</p>{filtered ? <Button onClick={clearFilters}>Limpar filtros</Button> : <Button variant="primary" onClick={onAdd}><Plus size={16} /> Adicionar jogo</Button>}</Panel>}
      {pagination}
    </>}

    {folders && <section className="collections-section">
      <div className="section-heading"><h2>Suas coleções</h2><Button variant="primary" onClick={() => openCollectionEditor()}><FolderPlus size={16} /> Criar coleção</Button></div>
      <div className="collection-grid">{collections.map(collection => <article key={collection.id} className="collection-card"><button className="collection-open" onClick={() => onFilters({ collectionId: collection.id, page: 1 })} aria-label={`Abrir coleção ${collection.nome}`}><div className="collection-mosaic">{(collection.capa_id ? [collection.capa_id] : collection.mosaico.length ? collection.mosaico : [null]).map((id, index) => <CoverImage imageId={id} name={collection.nome} key={index} />)}</div><div className="collection-caption"><strong>{collection.nome}</strong><small>{collection.total} jogos</small></div></button><button className="collection-menu" aria-label={`Gerenciar coleção ${collection.nome}`} onClick={() => openCollectionEditor(collection)}><MoreHorizontal size={20} /></button></article>)}</div>
      {!loading && collections.length === 0 && <p className="collection-hint">Coleções juntam jogos de uma série ou de um tema. Crie uma e depois use o menu de um jogo para colocá-lo nela.</p>}
    </section>}

    {inCollection && <>
      <div className="section-heading"><Button variant="ghost" onClick={() => onFilters({ collectionId: null, page: 1 })}><ArrowLeft size={16} /> Todas as coleções</Button><h2>{selectedCollection?.nome ?? 'Coleção'}</h2><div className="header-actions">{layoutSwitch}{selectedCollection && <Button variant="ghost" aria-label={`Gerenciar coleção ${selectedCollection.nome}`} onClick={() => openCollectionEditor(selectedCollection)}><MoreHorizontal size={18} /> Gerenciar</Button>}</div></div>
      {loading ? skeleton : games.length ? grid : <Panel className="empty-state"><div className="empty-icon"><FolderInput size={28} /></div><h3>Coleção vazia</h3><p>Em Jogos, use o menu de um card (os três pontos) para colocá-lo nesta coleção.</p></Panel>}
      {pagination}
    </>}

    {trophyGame !== null && <TrophyViewer gameId={trophyGame} onClose={changed => { setTrophyGame(null); if (changed) reload(); }} />}
    {collectionEditor && <Modal open title={collectionEditor.id === null ? 'Criar coleção' : 'Editar coleção'} onClose={() => { if (!collectionBusy) setCollectionEditor(null); }}><form onSubmit={saveCollection}>{collectionError && <p role="alert" className="form-error">{collectionError}</p>}<label htmlFor="collection-name" className="field-label">Nome da coleção</label><input className="input" id="collection-name" value={collectionEditor.name} maxLength={150} required disabled={collectionBusy} onChange={e => setCollectionEditor({ ...collectionEditor, name: e.target.value })} /><div className="control-row"><Button type="submit" variant="primary" disabled={collectionBusy || !collectionEditor.name.trim()}>Salvar coleção</Button>{collectionEditor.id !== null && <Button disabled={collectionBusy} onClick={() => setDeleteCollection(true)}>Excluir coleção</Button>}</div>{deleteCollection && <div className="confirm-box" role="alert"><p>Excluir esta coleção? Seus jogos serão mantidos na biblioteca.</p><Button disabled={collectionBusy} onClick={async () => { if (collectionEditor.id === null) return; setCollectionBusy(true); try { await api.deleteCollection(collectionEditor.id); if (collectionId === collectionEditor.id) onFilters({ collectionId: null, page: 1 }); setCollectionEditor(null); reload(); } catch (cause) { setCollectionError((cause as Error).message); } finally { setCollectionBusy(false); } }}>Confirmar exclusão</Button><Button disabled={collectionBusy} onClick={() => setDeleteCollection(false)}>Manter coleção</Button></div>}</form></Modal>}
  </div>;
}
