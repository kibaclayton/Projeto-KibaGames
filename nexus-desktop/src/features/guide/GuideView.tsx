import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Pencil } from 'lucide-react';
import { Button, Panel } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import { ApiError, type Achievement, type GameDetails } from '../../services/api';
import { canLeave, setLeaveCheck } from './guard';
import { GuideEditor } from './GuideEditor';
import { GuideRead } from './GuideRead';
import { cleanForSave, draftKey, keepMarks, readDraft, saveQueue, type Draft, type Guide, type StoredGuide } from './model';

export interface TrophySource { items: Achievement[] | null; loading: boolean; error: string; load: () => void }

const message = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;
const forget = (key: string) => { try { localStorage.removeItem(key); } catch { /* sem armazenamento não há rascunho */ } };

/**
 * Aba Guia de um jogo. Em leitura, as marcas salvam na hora (uma de cada vez). Em edição, o texto vira rascunho no
 * aparelho a cada mudança e só vai ao serviço em "Salvar".
 */
export function GuideView({ gameId, onBack, onCountsChanged }: { gameId: number; onBack: () => void; onCountsChanged: () => void }) {
  const { api, session } = useBackend();
  const [game, setGame] = useState<GameDetails | null>(null);
  const [stored, setStored] = useState<StoredGuide | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<Guide | null>(null);
  const [base, setBase] = useState(0);
  const [offer, setOffer] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [achievements, setAchievements] = useState<Achievement[] | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState('');
  const queue = useRef<ReturnType<typeof saveQueue> | null>(null);
  const pending = useRef(0);
  const [pendingMarks, setPendingMarks] = useState(0);
  const original = useRef<Guide | null>(null);
  const [conflict, setConflict] = useState(false);
  // A sessão pode renovar o cliente do serviço no meio de uma edição: isso não pode recarregar a aba nem mexer no rascunho.
  const client = useRef(api);
  client.current = api;
  const key = draftKey(session?.perfil.id ?? 0, gameId);

  useEffect(() => {
    let active = true;
    setLoadError('');
    Promise.all([client.current.game(gameId), client.current.guide(gameId)]).then(([loadedGame, loaded]) => {
      if (!active) return;
      queue.current = saveQueue(loaded, (versao, guia) => client.current.saveGuide(gameId, versao, guia));
      setGame(loadedGame); setStored(loaded);
      let draft: Draft | null = null;
      try { draft = readDraft(window.localStorage, key); } catch { /* armazenamento bloqueado: sem rascunho */ }
      if (draft && JSON.stringify(draft.guia) !== JSON.stringify(loaded.guia)) setOffer(draft);
      else forget(key);
    }).catch(cause => { if (active) setLoadError(message(cause, 'Não foi possível abrir o guia.')); });
    return () => { active = false; };
  }, [gameId, key, attempt]);

  const changed = Boolean(editing && stored && JSON.stringify(editing) !== JSON.stringify(stored.guia));
  useEffect(() => {
    setLeaveCheck(() => changed);
    const warn = (event: BeforeUnloadEvent) => { if (changed) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => { setLeaveCheck(null); window.removeEventListener('beforeunload', warn); };
  }, [changed]);
  useEffect(() => {
    if (!editing) return;
    if (!changed) { forget(key); return; }
    try { localStorage.setItem(key, JSON.stringify({ versao: base, guia: editing })); } catch { /* sem armazenamento, vale o aviso ao sair */ }
  }, [editing, changed, base, key]);

  const reload = useCallback(async () => {
    const latest = await client.current.guide(gameId);
    queue.current?.reset(latest);
    setStored(latest);
  }, [gameId]);

  /** Marca rápida: aparece na hora e é gravada na fila; se o serviço recusar, a tela volta ao que está salvo. */
  function mark(change: (guide: Guide) => Guide) {
    if (!queue.current) return;
    setError('');
    pending.current += 1;
    setPendingMarks(pending.current);
    const settle = () => { pending.current -= 1; setPendingMarks(pending.current); };
    setStored(current => current ? { ...current, guia: change(current.guia) } : current);
    queue.current.push(change)
      .then(result => { settle(); if (pending.current === 0) setStored(result); })
      .catch(async cause => {
        settle();
        setError(message(cause, 'Não foi possível salvar a marca.'));
        try { await reload(); } catch { /* o erro original já está na tela */ }
      });
  }

  function startEditing(from: Guide, version: number) {
    // Um rascunho antigo não guarda de onde partiu: nesse caso valem as marcas salvas.
    original.current = structuredClone(from);
    setError(''); setConflict(false); setOffer(null); setBase(version); setEditing(structuredClone(from));
  }

  /** Mostra o que está salvo sem perder o texto digitado: ele vira o rascunho oferecido no topo. */
  function seeSaved() {
    if (!editing) return;
    setOffer({ versao: base, guia: editing }); setEditing(null); setError(''); setConflict(false);
  }

  async function save() {
    if (!editing || !queue.current) return;
    const { guide, problems } = cleanForSave(editing);
    if (problems.length) { setError(problems.join(' ')); return; }
    const latest = queue.current.current();
    const replacing = base !== latest.versao;
    if (replacing && !window.confirm('O guia foi salvo em outro aparelho depois que esta edição começou. Substituir os textos e as listas salvos pelos seus? As marcas feitas lá são mantidas.')) return;
    const toSend = replacing ? keepMarks(guide, original.current ?? guide, latest.guia) : guide;
    setSaving(true); setError('');
    try {
      const result = await queue.current.push(() => toSend);
      setStored(result); setEditing(null); setConflict(false); forget(key);
    } catch (cause) {
      setError(message(cause, 'Não foi possível salvar o guia.'));
      // Recusa por versão: busca o que está salvo, sem tocar no que foi digitado, e oferece olhar antes de substituir.
      if (cause instanceof ApiError && cause.status === 409) { try { await reload(); setConflict(true); } catch { /* fica o erro na tela */ } }
    } finally { setSaving(false); }
  }

  function cancel() {
    if (changed && !window.confirm('Descartar as alterações deste guia?')) return;
    setEditing(null); setError(''); forget(key);
  }

  async function loadAchievements() {
    setLoadingList(true); setListError('');
    try { const result = await api.gameAchievements(gameId); setAchievements(result.itens); onCountsChanged(); }
    catch (cause) { setListError(message(cause, 'Não foi possível consultar as conquistas.')); }
    finally { setLoadingList(false); }
  }

  const back = <Button variant="ghost" onClick={() => { if (canLeave()) onBack(); }}><ArrowLeft size={16} /> Voltar</Button>;
  if (loadError) return <Panel><p role="alert" className="form-error">{loadError}</p><div className="control-row">{back}<Button onClick={() => setAttempt(n => n + 1)}>Tentar novamente</Button></div></Panel>;
  if (!game || !stored) return <p role="status">Abrindo o guia…</p>;
  const source: TrophySource = { items: achievements, loading: loadingList, error: listError, load: () => void loadAchievements() };

  return <div className="guide-view">
    <div className="guide-top">{back}<h2>Guia de {game.nome}</h2>
      {!editing && !offer && <Button variant="primary" disabled={pendingMarks > 0} onClick={() => startEditing(stored.guia, stored.versao)}><Pencil size={16} /> Editar guia</Button>}
    </div>
    {offer && <div className="confirm-box" role="alert">
      <p>Há um rascunho deste guia que não foi salvo.{offer.versao !== stored.versao ? ' O guia foi salvo em outro aparelho depois dele: se recuperar e salvar, o que está salvo será substituído.' : ''}</p>
      <Button variant="primary" onClick={() => startEditing(offer.guia, offer.versao)}>Recuperar rascunho</Button>
      <Button onClick={() => { if (window.confirm('Apagar o rascunho deste aparelho?')) { forget(key); setOffer(null); } }}>Descartar</Button>
    </div>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {conflict && editing && <div className="confirm-box" role="alert"><p>Veja a versão salva antes de decidir: o seu texto fica guardado como rascunho e pode ser recuperado. Se tocar em Salvar direto, os textos e as listas salvos no outro aparelho são substituídos pelos seus.</p><Button onClick={seeSaved}>Ver a versão salva</Button></div>}
    {editing
      ? <><GuideEditor game={game} guide={editing} onChange={setEditing} source={source} />
        <div className="guide-save"><Button variant="primary" disabled={saving} onClick={() => void save()}>{saving ? 'Salvando…' : 'Salvar'}</Button><Button disabled={saving} onClick={cancel}>Cancelar</Button></div></>
      : <GuideRead game={game} guide={stored.guia} onMark={offer ? null : mark} source={source} />}
  </div>;
}
