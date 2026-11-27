import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Check, PencilLine, Plus, Search } from 'lucide-react';
import { Button, Modal } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import { SOURCE_NAMES, type ApplyResult, type CoverCandidate, type GameDetails, type GameInput } from '../../services/api';
import { CoverImage } from './CoverImage';
import { CoverSearch } from './CoverSearch';
import { mergeDetails } from './coverModel';
import { blankGame, gamePayload } from './model';
import { SHELVES, shelfPatch, type Shelf } from './status';

const PLATFORMS = ['PC', 'PS5', 'PS4', 'Xbox', 'Switch', 'Outro'];

/**
 * Adicionar em dois toques: buscar pelo nome e tocar no jogo; escolher a prateleira e a plataforma; pronto. A capa e a
 * ficha vêm da fonte escolhida. "Cadastrar à mão" pede só o nome. Todo o resto fica para a página do jogo.
 */
export function QuickAdd({ onClose, onAdded }: { onClose: () => void; onAdded: (game: GameDetails, open: boolean) => void }) {
  const { api } = useBackend();
  const [step, setStep] = useState<'buscar' | 'confirmar'>('buscar');
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<{ candidate: CoverCandidate; result: ApplyResult } | null>(null);
  const [draft, setDraft] = useState<GameInput>(blankGame);
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [shelf, setShelf] = useState<Shelf>('quero');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState<GameDetails | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { nameInput.current?.focus(); }, [step]);

  async function pick(candidate: CoverCandidate): Promise<string> {
    setBusy(true); setError('');
    try {
      const result = await api.applyCandidate(candidate.fonte, candidate.id, null);
      const merged = mergeDetails(blankGame, result.detalhes, { isNew: true, touched: new Set() });
      const next = { ...merged.form, capa_id: result.imagem?.id ?? null, fundo_id: result.fundo?.id ?? null };
      if (!next.nome) next.nome = candidate.titulo.slice(0, 150);
      const options = merged.platformChoices;
      if (options.length && !options.includes(next.plataforma)) next.plataforma = options[0];
      setDraft(next); setPlatforms(options); setChosen({ candidate, result }); setStep('confirmar');
      return '';
    } catch (cause) { return cause instanceof Error ? cause.message : 'Não foi possível obter os dados deste jogo.'; }
    finally { setBusy(false); }
  }
  function manual() { setChosen(null); setPlatforms([]); setDraft({ ...blankGame, nome: name.trim() }); setError(''); setStep('confirmar'); }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { setAdded(await api.createGame(gamePayload({ ...draft, ...shelfPatch(shelf) }))); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível adicionar o jogo.'); }
    finally { setBusy(false); }
  }
  function another() { if (added) onAdded(added, false); setAdded(null); setChosen(null); setDraft(blankGame); setName(''); setShelf('quero'); setStep('buscar'); }
  const close = () => { if (busy) return; if (added) onAdded(added, false); onClose(); };

  return <Modal open onClose={close} title="Adicionar jogo" wide>
    {error && <p role="alert" className="form-error">{error}</p>}
    {added ? <div className="quick-done" role="status">
      <div className="quick-cover"><CoverImage imageId={added.capa_id} name={added.nome} /></div>
      <h3><Check size={18} /> {added.nome} entrou na sua biblioteca</h3>
      <div className="control-row"><Button variant="primary" onClick={() => { onAdded(added, true); onClose(); }}>Ver o jogo</Button><Button onClick={another}><Plus size={16} /> Adicionar outro</Button><Button variant="ghost" onClick={close}>Fechar</Button></div>
    </div> : step === 'buscar' ? <div className="quick-search">
      <label htmlFor="quick-name" className="field-label">Qual jogo?</label>
      <input ref={nameInput} id="quick-name" className="input quick-name" value={name} onChange={e => setName(e.target.value)} placeholder="Digite o nome, por exemplo: Hollow Knight" maxLength={120} autoComplete="off" onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} />
      {name.trim().length >= 3 && <CoverSearch compact query={name} auto busy={busy} selectedKey={null} onPick={pick} onResults={() => { /* aqui nada é aplicado sem o toque da pessoa */ }} />}
      {busy && <p role="status" className="muted"><Search size={14} /> Trazendo capa e ficha…</p>}
      <Button variant="ghost" disabled={busy || !name.trim()} onClick={manual}><PencilLine size={16} /> Não achei: cadastrar “{name.trim() || '…'}” à mão</Button>
    </div> : <form onSubmit={save} className="quick-confirm">
      <div className="quick-cover"><CoverImage imageId={draft.capa_id} name={draft.nome} full /></div>
      <div>
        <label htmlFor="quick-title" className="field-label">Nome</label><input id="quick-title" className="input" value={draft.nome} onChange={e => setDraft({ ...draft, nome: e.target.value })} required maxLength={150} />
        <span className="field-label" id="quick-shelf">Em que situação ele está?</span>
        <div className="shelf-choices" role="radiogroup" aria-labelledby="quick-shelf">{SHELVES.map(option => <button key={option.key} type="button" role="radio" aria-checked={shelf === option.key} className={`shelf-choice ${shelf === option.key ? 'selected' : ''}`} onClick={() => setShelf(option.key)}><strong>{option.label}</strong><small>{option.hint}</small></button>)}</div>
        <label htmlFor="quick-platform" className="field-label">Plataforma{platforms.length > 1 ? ' (saiu em várias)' : ''}</label>
        <select id="quick-platform" className="input" value={draft.plataforma} onChange={e => setDraft({ ...draft, plataforma: e.target.value })}>{Array.from(new Set([...platforms, ...PLATFORMS, draft.plataforma])).map(platform => <option key={platform}>{platform}</option>)}</select>
        {chosen && <p className="muted fill-source">Capa e ficha de {SOURCE_NAMES[chosen.candidate.fonte]}.{chosen.result.erro_capa ? ` ${chosen.result.erro_capa}` : ''}</p>}
        {chosen?.result.duplicado_em && <p role="status" className="muted fill-duplicate">Você já tem “{chosen.result.duplicado_em.nome}” ({chosen.result.duplicado_em.plataforma}). Só continue se for outra edição ou plataforma.</p>}
        <div className="control-row"><Button type="submit" variant="primary" disabled={busy || !draft.nome.trim()}><Plus size={16} /> {busy ? 'Adicionando…' : 'Adicionar à biblioteca'}</Button><Button disabled={busy} onClick={() => setStep('buscar')}><ArrowLeft size={16} /> Voltar à busca</Button></div>
      </div>
    </form>}
  </Modal>;
}
