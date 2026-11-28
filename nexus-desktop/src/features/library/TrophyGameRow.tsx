import { useEffect, useState } from 'react';
import { Award, BookOpen, ExternalLink,MoreHorizontal, Pencil, Trash2, Trophy, X } from 'lucide-react';
import { Button } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import { SOURCE_NAMES, type TrophyOverviewItem } from '../../services/api';
import { CoverImage } from './CoverImage';

function formatMoment(iso: string | null) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Um jogo na lista da página Troféus. Tocar na capa ou no nome (ou em "…") abre o menu do jogo. */
export function TrophyGameRow({ item, menuOpen, onMenu, onOpenGame, onGuide, onEdit, onTrophies, onDeleted }: {
  item: TrophyOverviewItem; menuOpen: boolean; onMenu: (open: boolean) => void;
  onOpenGame: () => void; onGuide: () => void; onEdit: () => void; onTrophies: () => void; onDeleted: () => void;
}) {
  const { api } = useBackend();
  const [confirming, setConfirming] = useState(false);
  // A confirmação só fala do guia quando há um; sem resposta do serviço, avisa por segurança.
  const [hasGuide, setHasGuide] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    let active = true;
    api.guide(item.id).then(result => { if (active) setHasGuide(result.versao > 0); }).catch(() => { if (active) setHasGuide(true); });
    return () => { active = false; };
  }, [api, confirming, item.id]);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const choose = (action: () => void) => { onMenu(false); action(); };
  const toggle = () => { setConfirming(false); setError(''); onMenu(!menuOpen); };

  async function remove() {
    setDeleting(true); setError('');
    try { await api.deleteGame(item.id); onDeleted(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível excluir o jogo.'); setDeleting(false); }
  }

  return <li className={item.platinado ? 'is-platinum' : ''} onKeyDown={event => { if (event.key === 'Escape') onMenu(false); }}>
    {/* A capa repete o botão do nome; fica fora da ordem do teclado para o leitor de tela não ouvir o mesmo duas vezes. */}
    <button type="button" className="trophy-game-cover trophy-open" onClick={toggle} tabIndex={-1} aria-hidden="true"><CoverImage imageId={item.capa_id} name={item.nome} /></button>
    <div className="trophy-game-body">
      <div className="trophy-game-head">
        <button type="button" className="trophy-open trophy-name" aria-haspopup="menu" aria-expanded={menuOpen} onClick={toggle}><strong>{item.nome}</strong></button>
        <span className="muted">{item.plataforma}{item.fonte ? ` · ${SOURCE_NAMES[item.fonte]}` : ' · manual'}</span>
        <button type="button" className="trophy-menu-button" aria-label={`Ações de ${item.nome}`} aria-haspopup="menu" aria-expanded={menuOpen} onClick={toggle}>{menuOpen ? <X size={16} /> : <MoreHorizontal size={18} />}</button>
      </div>
      {menuOpen && <div className="card-menu trophy-menu" role="menu" aria-label={`Ações de ${item.nome}`}>
        <button role="menuitem" type="button" onClick={() => choose(onOpenGame)}><ExternalLink size={14} /> Abrir página do jogo</button>
        <button role="menuitem" type="button" onClick={() => choose(onGuide)}><BookOpen size={14} /> Guia</button>
        <button role="menuitem" type="button" onClick={() => choose(onEdit)}><Pencil size={14} /> Editar</button>
        {item.fonte && <button role="menuitem" type="button" onClick={() => choose(onTrophies)}><Trophy size={14} /> Ver troféus</button>}
        <button role="menuitem" type="button" className="trophy-menu-delete" onClick={() => choose(() => setConfirming(true))}><Trash2 size={14} /> Excluir</button>
      </div>}
      <progress className="trophy-progress" max={100} value={item.percentual} aria-label={`Troféus de ${item.nome}`} />
      <div className="trophy-game-foot">
        <span>{item.platinado ? <><Award size={14} /> Platinado · {item.trofeus_total} troféus</> : item.trofeus_total ? `${item.trofeus_obtidos} de ${item.trofeus_total} · ${Math.round(item.percentual)}%` : 'Total não informado'}</span>
        <span className="muted">{item.trofeus_consultado_em ? `atualizado ${formatMoment(item.trofeus_consultado_em)}` : ''}</span>
        <Button variant="ghost" onClick={onGuide}><BookOpen size={15} /> Guia</Button>
        {item.fonte && <Button variant="ghost" onClick={onTrophies}><Trophy size={15} /> Ver troféus</Button>}
      </div>
      {confirming && <div className="confirm-box" role="alert">
        <p>Excluir “{item.nome}” da sua biblioteca? Esta ação não pode ser desfeita, e os troféus dele saem do nível Steam.{hasGuide ? ' O guia escrito para ele também é apagado.' : ''}</p>
        {error && <p className="form-error">{error}</p>}
        <Button disabled={deleting} onClick={() => void remove()}>{deleting ? 'Excluindo…' : 'Confirmar exclusão'}</Button>
        <Button disabled={deleting} onClick={() => setConfirming(false)}>Manter jogo</Button>
      </div>}
    </div>
  </li>;
}
