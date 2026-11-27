import { useEffect, useState } from 'react';
import { ChevronRight, Dices, Download, Gamepad2, Plus } from 'lucide-react';
import { Button, Panel } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import { ON_THIS_COMPUTER, type Game, type Suggestion, type SuggestionTime } from '../../services/api';
import { BackendPanel } from '../../components/BackendPanel';
import { CoverImage } from '../library/CoverImage';
import { formatDuration } from '../library/model';
import { SHELVES, type Shelf } from '../library/status';

const TIMES: [SuggestionTime, string][] = [['qualquer', 'Qualquer duração'], ['curto', 'Curto (até 10 h)'], ['medio', 'Médio (10 a 30 h)'], ['longo', 'Longo (mais de 30 h)']];

function Row({ title, games, onOpen }: { title: string; games: Game[]; onOpen: (id: number) => void }) {
  return <section className="home-row" aria-label={title}>
    <h2>{title}</h2>
    <ul>{games.map(game => <li key={game.id}><button type="button" onClick={() => onOpen(game.id)} aria-label={`Abrir ${game.nome}`}>
      <div className="home-cover"><CoverImage imageId={game.capa_id} name={game.nome} /></div>
      <strong>{game.nome}</strong>
      <small>{game.progresso ? `${game.progresso}%` : game.plataforma}</small>
      <progress className="trophy-progress" max={100} value={game.progresso} aria-label={`Progresso de ${game.nome}`} />
    </button></li>)}</ul>
  </section>;
}

/**
 * Início: o que a pessoa mais quer ao abrir o app. Continuar o que está jogando, ver os números por prateleira (cada
 * um leva à lista filtrada) e, na dúvida, sortear o próximo jogo entre os que estão esperando.
 */
export function HomeView({ onOpenGame, onShelf, onAdd, onImport, onLogin }: { onOpenGame: (id: number) => void; onShelf: (shelf: Shelf | '') => void; onAdd: () => void; onImport: () => void; onLogin: () => void }) {
  const { session, api, summary, restoring } = useBackend();
  const [playing, setPlaying] = useState<Game[] | null>(null);
  const [recent, setRecent] = useState<Game[]>([]);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [time, setTime] = useState<SuggestionTime>('qualquer');
  const [drawn, setDrawn] = useState<Suggestion | null>(null);
  const [drawing, setDrawing] = useState(false);
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    Promise.all([api.games({ situacao: 'jogando', ordenacao: 'recentes', limite: 12 }, controller.signal), api.games({ ordenacao: 'recentes', limite: 12 }, controller.signal)])
      .then(([current, latest]) => { if (!controller.signal.aborted) { setPlaying(current.itens); setRecent(latest.itens); setError(''); } })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar o Início.'); });
    return () => controller.abort();
  }, [api, session, attempt]);

  // De outro aparelho não há perfil para escolher: o Início já é a própria entrada, com usuário, senha e cadastro.
  if (!session && !ON_THIS_COMPUTER && !restoring) return <Panel className="home-entry"><BackendPanel /></Panel>;
  if (!session) return <Panel className="empty-state"><div className="empty-icon"><Gamepad2 size={30} /></div><h2>{restoring ? 'Entrando…' : 'Quem vai jogar?'}</h2><p>{restoring ? 'Reconhecendo o perfil lembrado neste aparelho.' : 'Escolha o seu perfil para ver os seus jogos.'}</p>{!restoring && <Button variant="primary" onClick={onLogin}>Escolher meu perfil</Button>}</Panel>;

  async function draw(chosen = time) {
    setDrawing(true);
    try { setDrawn(await api.suggestion(chosen, drawn?.jogo?.id ?? null)); setError(''); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível sortear um jogo.'); }
    finally { setDrawing(false); }
  }
  if (summary && summary.total === 0) return <Panel className="empty-state"><div className="empty-icon"><Gamepad2 size={30} /></div><h2>Comece a sua biblioteca</h2><p>Adicione um jogo pelo nome (a capa e a ficha vêm sozinhas) ou traga os jogos da sua conta Steam.</p><div className="control-row"><Button variant="primary" onClick={onAdd}><Plus size={16} /> Adicionar jogo</Button>{summary.acesso.permissoes.importar && <Button onClick={onImport}><Download size={16} /> Importar da Steam</Button>}</div></Panel>;

  return <div className="home-view">
    {error && <p role="alert" className="form-error">{error} <Button onClick={() => setAttempt(n => n + 1)}>Tentar novamente</Button></p>}
    {summary && <div className="home-shelves" role="group" aria-label="Seus jogos por situação">
      <button type="button" onClick={() => onShelf('')}><strong>{summary.total}</strong><span>Todos os jogos</span></button>
      {SHELVES.map(shelf => <button key={shelf.key} type="button" className={`shelf-${shelf.key}`} onClick={() => onShelf(shelf.key)}><strong>{summary.situacoes[shelf.key] ?? 0}</strong><span>{shelf.label}</span></button>)}
    </div>}
    {playing === null ? <p role="status">Carregando…</p> : playing.length > 0 ? <Row title="Continuar jogando" games={playing} onOpen={onOpenGame} />
      : <Panel className="home-hint"><p>Nada em <strong>Jogando</strong> agora. Sorteie abaixo o próximo jogo ou mude a situação de um jogo da sua lista.</p></Panel>}
    <section className="home-picker" aria-labelledby="picker-title">
      <div><h2 id="picker-title"><Dices size={20} /> O que jogar agora?</h2><p className="muted">Sorteia um jogo de <strong>Quero jogar</strong> ou <strong>Pausado</strong>.</p></div>
      <div className="home-picker-controls">
        {drawn && drawn.com_tempo > 0 && <select className="input" aria-label="Quanto tempo você quer investir" value={time} onChange={e => { const next = e.target.value as SuggestionTime; setTime(next); void draw(next); }}>{TIMES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}
        <Button variant="primary" disabled={drawing} onClick={() => void draw()}><Dices size={16} /> {drawing ? 'Sorteando…' : drawn ? 'Sortear outro' : 'Sortear um jogo'}</Button>
      </div>
      {drawn && (drawn.jogo ? <button type="button" className="home-pick" onClick={() => onOpenGame(drawn.jogo!.id)}>
        <div className="home-cover"><CoverImage imageId={drawn.jogo.capa_id} name={drawn.jogo.nome} /></div>
        <span><strong>{drawn.jogo.nome}</strong><small>{[drawn.jogo.plataforma, drawn.jogo.genero].filter(Boolean).join(' · ')}</small><small>{drawn.candidatos === 1 ? 'É o único esperando.' : `Sorteado entre ${drawn.candidatos} jogos.`}</small></span><ChevronRight size={18} />
      </button> : <p className="muted" role="status">{time === 'qualquer' ? 'Nenhum jogo está esperando. Marque jogos como "Quero jogar".' : 'Nenhum jogo esperando com essa duração. Escolha outra.'}</p>)}
    </section>
    {recent.length > 0 && <Row title="Atualizados recentemente" games={recent} onOpen={onOpenGame} />}
    {summary && <p className="muted home-numbers">{formatDuration(summary.minutos) || '0 h'} jogadas · {summary.trofeus_obtidos} de {summary.trofeus_total} troféus · {summary.platinados} platinado{summary.platinados === 1 ? '' : 's'}</p>}
  </div>;
}
