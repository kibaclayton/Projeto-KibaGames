import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Check, ChevronRight, ExternalLink, Gamepad2, Globe2, ImagePlus, LoaderCircle, Pencil, Plus, Search, Sparkles, Star, Trash2 } from 'lucide-react';
import { useBackend } from '../../services/BackendProvider';
import type { AvatarArtPage, AvatarCategory, AvatarGameArt, AvatarSlot, CommonsImage } from '../../services/api';
import { AvatarCropper } from '../../components/AvatarCropper';
import { AvatarImage } from '../../components/AvatarImage';
import { Button, Modal } from '../../components/ui';
import { validateAvatarFile, type CropRect } from './model';
import './profile-avatars.css';

const CATEGORIES: { id: AvatarCategory; label: string }[] = [
  { id: 'todos', label: 'Todos os jogos' }, { id: 'biblioteca', label: 'Minha biblioteca' },
  { id: 'quero', label: 'Quero jogar' }, { id: 'favoritos', label: 'Favoritos' },
];

/** Só requisita miniaturas quando entram na área visível. URLs de blob são liberadas ao desmontar. */
function AvatarArtwork({ imageId, remote }: { imageId?: string | null; remote?: string }) {
  const { api } = useBackend();
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); } }, { rootMargin: '160px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setUrl(''); setFailed(false);
    if (!visible || (!imageId && !remote)) return;
    const controller = new AbortController();
    let created = '';
    const promise = imageId ? api.image(imageId, true, controller.signal) : api.coverPreview(remote!, controller.signal);
    promise.then(blob => { if (!controller.signal.aborted) { created = URL.createObjectURL(blob); setUrl(created); } })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (created) URL.revokeObjectURL(created); };
  }, [api, imageId, remote, visible]);
  return <span ref={ref} className={`avatar-artwork ${failed ? 'artwork-failed' : ''}`}>
    {url ? <img src={url} alt="" decoding="async" onError={() => { setUrl(''); setFailed(true); }} /> : <Gamepad2 size={30} aria-hidden="true" />}
    {failed && <small>Prévia indisponível</small>}
  </span>;
}

export function ProfileAvatars() {
  const { session, api, updateProfile } = useBackend();
  const [gallery, setGallery] = useState<AvatarSlot[] | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState<AvatarCategory>('todos');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [art, setArt] = useState<AvatarArtPage | null>(null);
  const [artError, setArtError] = useState('');
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [artRefresh, setArtRefresh] = useState(0);
  const [slot, setSlot] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState('');
  const [gameSource, setGameSource] = useState<AvatarGameArt | null>(null);
  const [artKind, setArtKind] = useState<'capa' | 'fundo'>('capa');
  const [cropOpen, setCropOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [removeSlot, setRemoveSlot] = useState<AvatarSlot | null>(null);
  const [internetOpen, setInternetOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<CommonsImage[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const uploadInput = useRef<HTMLInputElement>(null);

  const profileId = session?.perfil.id;
  useEffect(() => {
    if (!profileId) return;
    const controller = new AbortController();
    setGallery(null); setError('');
    api.avatarGallery(controller.signal).then(list => { if (!controller.signal.aborted) setGallery(list); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar seus avatares.'); });
    return () => controller.abort();
  }, [api, profileId, refresh]);
  useEffect(() => {
    const timer = window.setTimeout(() => { setDebounced(query.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    if (!profileId || !pickerOpen || internetOpen) return;
    const controller = new AbortController();
    setLoading(true); setArtError('');
    if (page === 1) setArt(null);
    api.avatarGameArt(category, debounced, page, controller.signal).then(result => {
      if (!controller.signal.aborted) setArt(current => ({ ...result, itens: page === 1 ? result.itens : [...(current?.itens ?? []), ...result.itens] }));
    }).catch(cause => { if (!controller.signal.aborted) setArtError(cause instanceof Error ? cause.message : 'Não foi possível carregar os jogos.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [api, profileId, category, debounced, page, artRefresh, pickerOpen, internetOpen]);

  if (!session) return null;
  const slots = gallery ?? [];
  const count = slots.filter(item => item.imagem_id).length;
  const disabled = busy || !gallery;
  function sync(list: AvatarSlot[]) {
    setGallery(list);
    updateProfile({ avatar_id: list.find(item => item.ativo)?.imagem_id ?? null });
  }
  function defaultSlot() { return slot ?? slots.find(item => !item.imagem_id)?.posicao ?? null; }
  function openPicker(position: number | null = null, internet = false) {
    setSlot(position ?? slots.find(item => !item.imagem_id)?.posicao ?? null);
    setInternetOpen(internet); setError(''); setMessage(''); setPickerOpen(true);
  }
  function closePicker() {
    if (busy) return;
    setPickerOpen(false); setCropOpen(false); setFile(null); setSlot(null); setGameSource(null); setError('');
    setArt(null); setPage(1); setCategory('todos'); setQuery(''); setDebounced('');
  }
  function start(selected: File | undefined, title: string) {
    if (!selected) return;
    const problem = validateAvatarFile(selected);
    if (problem) { setError(problem); return; }
    setError(''); setMessage(''); setSlot(defaultSlot()); setSource(title); setFile(selected); setCropOpen(true);
  }
  async function chooseGame(game: AvatarGameArt, kind: 'capa' | 'fundo' = game.capa_id ? 'capa' : 'fundo') {
    setBusy(true); setError('');
    try {
      const blob = await api.image((kind === 'capa' ? game.capa_id : game.fundo_id)!, false);
      start(new File([blob], `${game.nome}.webp`, { type: blob.type }), game.nome);
      setGameSource(game); setArtKind(kind);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível abrir esta arte.'); }
    finally { setBusy(false); }
  }
  function closeCrop() {
    if (busy) return;
    setCropOpen(false); setFile(null); setGameSource(null); setError('');
    if (!pickerOpen) setSlot(null);
  }
  async function save(crop: CropRect) {
    if (!file || slot === null) return;
    setBusy(true); setError('');
    try {
      const stored = await api.uploadImage(file, 'avatar', crop);
      const list = await api.setAvatarSlot(slot, stored.id);
      // Sincroniza mesmo se a ativação falhar: a posição já foi salva no serviço.
      sync(list);
      await api.avatar(stored.id);
      sync(list.map(item => ({ ...item, ativo: item.imagem_id === stored.id })));
      setMessage('Seu novo avatar está em uso. Ele também aparece na escolha de perfis.');
      setPickerOpen(false); setCropOpen(false); setFile(null); setSlot(null); setGameSource(null);
      setArt(null); setPage(1); setCategory('todos'); setQuery(''); setDebounced('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar o avatar.'); }
    finally { setBusy(false); }
  }
  async function activate(item: AvatarSlot) {
    if (!item.imagem_id || item.ativo) return;
    setBusy(true); setError(''); setMessage('');
    try { await api.avatar(item.imagem_id); sync(slots.map(other => ({ ...other, ativo: other.posicao === item.posicao }))); setMessage('Avatar atualizado. Pronto para a próxima aventura.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível trocar o avatar.'); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!removeSlot) return;
    setBusy(true); setError('');
    try { sync(await api.removeAvatarSlot(removeSlot.posicao)); setRemoveSlot(null); setSlot(null); setMessage('Avatar removido dos seus salvos.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível remover o avatar.'); }
    finally { setBusy(false); }
  }
  async function search(event: FormEvent) {
    event.preventDefault();
    if (term.trim().length < 2) { setSearchError('Digite pelo menos 2 caracteres.'); return; }
    setSearching(true); setSearchError(''); setResults(null);
    try { setResults((await api.searchAvatars(term.trim())).itens); }
    catch (cause) { setSearchError(cause instanceof Error ? cause.message : 'Não foi possível buscar imagens.'); }
    finally { setSearching(false); }
  }
  async function chooseRemote(item: CommonsImage) {
    setBusy(true); setError('');
    try {
      const blob = await api.coverPreview(item.imagem);
      setGameSource(null);
      start(new File([blob], 'avatar-internet', { type: blob.type }), item.titulo);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível abrir esta imagem.'); }
    finally { setBusy(false); }
  }

  return <section className="profile-avatars" aria-labelledby="profile-avatar-title" aria-busy={busy}>
    <header className="avatar-studio-hero">
      <div className="avatar-studio-intro"><span className="avatar-eyebrow"><Sparkles size={14} /> SEU PERFIL, SEU UNIVERSO</span>
        <h2 id="profile-avatar-title">Qual é a sua próxima identidade?</h2>
        <p>Guarde até cinco avatares para trocar quando quiser. Toque no + de um espaço para escolher uma arte dos seus jogos.</p>
        <div className="avatar-studio-actions"><Button disabled={disabled} onClick={() => uploadInput.current?.click()}><ImagePlus size={16} /> Enviar foto do PC</Button><input ref={uploadInput} hidden type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled} onChange={event => { setGameSource(null); start(event.target.files?.[0], 'Sua foto'); event.target.value = ''; }} />
          <Button variant="ghost" disabled={disabled} onClick={() => openPicker(null, true)}><Globe2 size={16} /> Buscar na internet</Button></div>
      </div>
      <div className="avatar-current"><div className="avatar-current-ring"><AvatarImage profileId={session.perfil.id} avatarId={session.perfil.avatar_id} name={session.perfil.nome} size="lg" /><span className="avatar-current-check"><Check size={13} /></span></div><strong>{session.perfil.nome}</strong><span>Avatar atual</span></div>
    </header>

    {error && !cropOpen && !pickerOpen && <div role="alert" className="form-error">{error}{!gallery && <Button onClick={() => setRefresh(value => value + 1)}>Tentar novamente</Button>}</div>}
    {message && <p role="status" className="form-success avatar-feedback"><Check size={16} /> {message}</p>}
    <div className="avatar-saved-heading"><div><h3>Troca rápida de avatares</h3><p>Clique em uma foto salva para usar. No +, escolha um novo avatar.</p></div><span className="avatar-count">{count} / 5 salvos</span></div>
    {!gallery && !error && <p className="muted" role="status">Carregando seus avatares…</p>}
    <ul className="avatar-saved-grid" aria-label="Seus cinco avatares salvos">{slots.map(item => <li key={item.posicao} className={`avatar-saved-item ${item.ativo ? 'is-active' : ''} ${slot === item.posicao ? 'is-target' : ''}`}>
      <button className="avatar-saved-choice" disabled={disabled} aria-pressed={item.ativo} aria-label={item.imagem_id ? `${item.ativo ? 'Avatar atual' : 'Usar avatar'} ${item.posicao}` : `Escolher avatar para o espaço ${item.posicao}`} onClick={() => {
        if (item.imagem_id) void activate(item);
        else openPicker(item.posicao);
      }}>{item.imagem_id ? <AvatarArtwork imageId={item.imagem_id} /> : <span className="avatar-slot-placeholder"><Plus size={25} /><span>Adicionar avatar</span></span>}
        {item.ativo && <span className="avatar-active-badge"><Check size={13} /> Em uso</span>}
      </button>
      <div className="avatar-saved-caption"><span>{item.imagem_id ? `Avatar ${String(item.posicao).padStart(2, '0')}` : `Espaço ${String(item.posicao).padStart(2, '0')}`}</span>{item.imagem_id && <div>
        <Button variant="ghost" disabled={disabled} aria-label={`Substituir avatar ${item.posicao}`} onClick={() => openPicker(item.posicao)}><Pencil size={13} /></Button>
        <Button variant="ghost" disabled={disabled} aria-label={`Remover avatar ${item.posicao}`} onClick={() => setRemoveSlot(item)}><Trash2 size={13} /></Button></div>}</div>
    </li>)}</ul>

    <Modal open={pickerOpen || cropOpen} onClose={closePicker} title={cropOpen ? 'Personalizar avatar' : 'Escolher avatar'} wide>
      {(pickerOpen || cropOpen) && <>
      <div className="avatar-picker" hidden={cropOpen}>
        {slot !== null && <div className="avatar-picker-target"><span className="avatar-eyebrow">ESPAÇO {String(slot).padStart(2, '0')}</span><p>{slots.find(item => item.posicao === slot)?.imagem_id ? 'Escolha um novo avatar para substituir esta foto.' : 'Escolha o avatar que vai ficar neste espaço.'} A troca só acontece ao salvar.</p></div>}
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="avatar-picker-toolbar"><div className="avatar-picker-tabs" role="tablist" aria-label="Origem do avatar"><button type="button" id="avatar-source-games" role="tab" aria-selected={!internetOpen} aria-controls="avatar-games-panel" onClick={() => setInternetOpen(false)}><Gamepad2 size={16} /> Dos meus jogos</button><button type="button" id="avatar-source-internet" role="tab" aria-selected={internetOpen} aria-controls="avatar-internet" onClick={() => setInternetOpen(true)}><Globe2 size={16} /> Na internet</button></div><Button disabled={disabled} onClick={() => uploadInput.current?.click()}><ImagePlus size={16} /> Foto do PC</Button></div>
    {!internetOpen && <div id="avatar-games-panel" role="tabpanel" aria-labelledby="avatar-source-games" className="avatar-catalog">
      <div className="avatar-catalog-heading"><div><span className="avatar-eyebrow">INSPIRADOS NA SUA JORNADA</span><h3>Avatares dos seus jogos</h3><p>Artes da sua biblioteca e dos jogos que ainda quer jogar.</p></div><span className="avatar-catalog-icon"><Gamepad2 size={24} /></span></div>
      <div className="avatar-catalog-toolbar"><div className="avatar-category-tabs" role="group" aria-label="Filtrar avatares por jogos">{CATEGORIES.map(item => <button key={item.id} type="button" aria-pressed={category === item.id} className={category === item.id ? 'is-selected' : ''} onClick={() => { setCategory(item.id); setPage(1); }}>{item.id === 'favoritos' && <Star size={13} />}{item.label}</button>)}</div>
        <label className="avatar-game-search"><Search size={15} /><input aria-label="Buscar jogo para avatar" placeholder="Buscar jogo…" value={query} maxLength={150} onChange={event => setQuery(event.target.value)} /></label></div>
      {artError && <div role="alert" className="form-error">{artError}<Button onClick={() => setArtRefresh(value => value + 1)}>Tentar novamente</Button></div>}
      <div className="avatar-art-grid" aria-label="Artes dos jogos para usar como avatar">{art?.itens.map(game => <button className="avatar-game-card" key={game.id} type="button" disabled={disabled || loading} onClick={() => void chooseGame(game)} aria-label={`Criar avatar de ${game.nome}`}>
        <span className="avatar-game-frame"><AvatarArtwork imageId={game.capa_id ?? game.fundo_id} /><span className="avatar-game-hover"><Plus size={24} /> Escolher avatar</span>{game.favorito && <span className="avatar-game-favorite"><Star size={12} fill="currentColor" /></span>}</span>
        <strong>{game.nome}</strong><small>{game.plataforma} <span>·</span> {game.situacao === 'desejo' || game.situacao === 'quero' ? 'Quero jogar' : 'Na biblioteca'}</small>
      </button>)}</div>
      {loading && <p className="avatar-loading" role="status"><LoaderCircle size={17} /> Carregando suas artes…</p>}
      {!loading && !artError && art?.total === 0 && <div className="avatar-catalog-empty"><Gamepad2 size={30} /><h4>{query ? 'Nenhum jogo encontrado' : 'Sua próxima identidade começa na biblioteca'}</h4><p>{query ? 'Tente outro nome ou filtro.' : 'Jogos com capa ou arte de fundo aparecem aqui. Adicione uma capa ao jogo ou envie uma foto do PC.'}</p></div>}
      {art && art.itens.length < art.total && <div className="avatar-load-more"><Button disabled={loading} onClick={() => setPage(value => value + 1)}>Ver mais jogos <ChevronRight size={15} /></Button><small>{art.itens.length} de {art.total} jogos</small></div>}
      <p className="avatar-local-note">As artes vêm dos jogos cadastrados neste perfil. O recorte é salvo como uma nova imagem; a capa original do jogo é preservada.</p>
    </div>}

    {internetOpen && <section id="avatar-internet" role="tabpanel" aria-labelledby="avatar-source-internet" className="avatar-internet"><h3><Globe2 size={17} /> Explore outras imagens</h3><p className="muted">Busque no Wikimedia Commons ou envie uma foto do seu computador.</p><form onSubmit={search} role="search" aria-label="Buscar avatar na internet"><div className="url-field"><input className="input" aria-label="Nome, personagem ou tema" value={term} maxLength={80} placeholder="Nome, personagem ou tema" onChange={event => setTerm(event.target.value)} /><Button type="submit" disabled={searching || disabled}><Search size={15} /> {searching ? 'Buscando…' : 'Buscar'}</Button></div></form>
      {searchError && <p role="alert" className="form-error">{searchError}</p>}{results?.length === 0 && <p className="muted">Nenhuma imagem encontrada. Tente outro termo.</p>}
      {results && <ul className="avatar-remote-results">{results.map(item => <li key={item.origem}><button type="button" className="avatar-game-card" disabled={disabled} onClick={() => void chooseRemote(item)}><span className="avatar-game-frame"><AvatarArtwork remote={item.previa} /></span><strong>{item.titulo}</strong><small>{item.licenca}</small></button><a href={item.origem} target="_blank" rel="noreferrer noopener"><ExternalLink size={12} /> Origem{item.autor ? ` · ${item.autor}` : ''}</a></li>)}</ul>}
      <p className="avatar-local-note">Os resultados informam a licença e a origem. JPEG, PNG ou WebP até 10 MB. A imagem escolhida passa pelo mesmo recorte das suas fotos.</p></section>}

      </div>
      {cropOpen && <div className="avatar-crop-dialog">{pickerOpen && <Button variant="ghost" className="avatar-back" disabled={busy} onClick={closeCrop}><ArrowLeft size={15} /> Voltar aos avatares</Button>}<span className="avatar-eyebrow">DO SEU JOGO PARA O SEU PERFIL</span><h3>{source}</h3><p className="muted">Enquadre o personagem ou o detalhe da arte que mais combina com você.</p>
        {gameSource?.capa_id && gameSource.fundo_id && <div className="avatar-source-options" role="group" aria-label="Escolher arte do jogo"><Button disabled={busy} aria-pressed={artKind === 'capa'} onClick={() => void chooseGame(gameSource, 'capa')}>Capa do jogo</Button><Button disabled={busy} aria-pressed={artKind === 'fundo'} onClick={() => void chooseGame(gameSource, 'fundo')}>Arte de fundo</Button></div>}
        <fieldset className="avatar-destination" disabled={busy}><legend>Salvar em qual espaço?</legend><div>{slots.map(item => <button key={item.posicao} type="button" className={slot === item.posicao ? 'is-selected' : ''} aria-pressed={slot === item.posicao} onClick={() => setSlot(item.posicao)}>{item.imagem_id ? <AvatarArtwork imageId={item.imagem_id} /> : <Plus size={18} />}<span>{item.posicao}{item.imagem_id ? ' · substituir' : ' · livre'}</span></button>)}</div></fieldset>
        {slot === null && <p className="muted">Você já tem cinco avatares. Escolha acima qual deseja substituir.</p>}
        {error && <p role="alert" className="form-error">{error}</p>}
        {file && <AvatarCropper file={file} busy={busy} confirmDisabled={slot === null} onConfirm={crop => void save(crop)} onCancel={closeCrop} />}
      </div>}
      </>}
    </Modal>
    <Modal open={Boolean(removeSlot)} onClose={() => { if (!busy) setRemoveSlot(null); }} title="Remover avatar salvo?">
      <p className="muted">Este avatar sairá dos seus cinco salvos. Se estiver em uso, outro avatar salvo será ativado. A imagem original do jogo continua na biblioteca.</p><div className="control-row"><Button disabled={busy} onClick={() => void remove()}>Remover avatar</Button><Button variant="ghost" disabled={busy} onClick={() => setRemoveSlot(null)}>Manter avatar</Button></div>{error && <p role="alert" className="form-error">{error}</p>}
    </Modal>
  </section>;
}
