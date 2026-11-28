import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link2, Pencil, RefreshCw, Trophy } from 'lucide-react';
import { Button, Panel } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import type { RankingRow, TrophyCounts, TrophyRanking, TrophySide } from '../../services/api';
import { levelPercent, parseTotals, playHours, tierClass, TROPHY_KINDS } from './levelFormat';

const SIDES: [TrophySide, string][] = [['psn', 'PlayStation'], ['steam', 'Steam']];
const number = (value: number) => value.toLocaleString('pt-BR');
const day = (iso: string) => { const date = new Date(iso); return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('pt-BR'); };

function Counters({ counts, total }: { counts: TrophyCounts; total: number }) {
  return <dl className="level-counts">
    {TROPHY_KINDS.map(([kind, label]) => <div key={kind} className={`tier-${kind}`}><dt><Trophy size={14} aria-hidden="true" /> {label}</dt><dd>{number(counts[kind])}</dd></div>)}
    <div><dt>Total</dt><dd>{number(total)}</dd></div>
  </dl>;
}

/** A foto vem da rota própria do ranking; sem foto, a inicial do nome. */
function RankPhoto({ row }: { row: RankingRow }) {
  const { api } = useBackend();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!row.tem_avatar) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    api.rankingAvatar(row.id, controller.signal).then(blob => { if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); } }).catch(() => {});
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [api, row.id, row.tem_avatar]);
  return <span className="avatar" aria-hidden="true">{url ? <img src={url} alt="" /> : row.nome.slice(0, 1).toUpperCase()}</span>;
}

function TotalsForm({ current, onSaved, onCancel }: { current: TrophyCounts | null; onSaved: () => void; onCancel: () => void }) {
  const { api } = useBackend();
  const [fields, setFields] = useState(() => Object.fromEntries(TROPHY_KINDS.map(([kind]) => [kind, current ? String(current[kind]) : ''])) as Record<keyof TrophyCounts, string>);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    const totals = parseTotals(fields);
    if (typeof totals === 'string') { setError(totals); return; }
    setSaving(true); setError('');
    try { await api.savePsnTotals(totals); onSaved(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.'); setSaving(false); }
  }
  return <form className="level-form" onSubmit={save} noValidate>
    <p className="muted">No console ou no aplicativo da PlayStation, abra o seu perfil e a área de troféus: lá aparecem os totais de platina, ouro, prata e bronze. O Nexus não pede senha nem consulta a PlayStation. Os quatro em zero tiram você do ranking.</p>
    <div className="level-fields">{TROPHY_KINDS.map(([kind, label]) => <label key={kind}>{label}<input className="input" inputMode="numeric" autoComplete="off" value={fields[kind]} onChange={event => setFields({ ...fields, [kind]: event.target.value })} /></label>)}</div>
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="level-actions"><Button type="submit" variant="primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar totais'}</Button><Button type="button" variant="ghost" onClick={onCancel}>Cancelar</Button></div>
  </form>;
}

function Ranking({ side, rows }: { side: TrophySide; rows: RankingRow[] }) {
  if (!rows.length) return <p className="muted">{side === 'psn' ? 'Ninguém digitou os totais da PlayStation ainda.' : 'Ninguém tem troféus da Steam classificados ainda.'}</p>;
  return <table className="ranking">
    <thead><tr><th scope="col">#</th><th scope="col">Perfil</th><th scope="col">Nível</th><th scope="col">Pontos</th>{TROPHY_KINDS.map(([kind, label]) => <th scope="col" key={kind}>{label}</th>)}<th scope="col">Total</th>
      {side === 'steam' ? <><th scope="col">Completude</th><th scope="col">Horas jogadas</th></> : <th scope="col">Digitado em</th>}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.id} className={row.eu ? 'is-me' : ''}>
      <td className="ranking-position">{row.posicao}º</td>
      <td className="ranking-who"><RankPhoto row={row} /><strong>{row.nome}{row.eu && <span className="muted"> (você)</span>}</strong></td>
      <td data-label="Nível" className={tierClass(row.faixa)}><b>{row.nivel}</b> <small>{row.faixa}</small></td>
      <td data-label="Pontos">{number(row.pontos)}</td>
      {TROPHY_KINDS.map(([kind, label]) => <td key={kind} data-label={label} className={`tier-${kind}`}>{number(row[kind])}</td>)}
      <td data-label="Total">{number(row.total)}</td>
      {side === 'steam' ? <><td data-label="Completude">{(row.completude ?? 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</td><td data-label="Horas jogadas">{playHours(row.minutos ?? 0)}</td></>
        : <td data-label="Digitado em">{day(row.atualizado)}</td>}
    </tr>)}</tbody>
  </table>;
}

/** Níveis e ranking: PlayStation (totais digitados) e Steam (classificada pela raridade), sem somar uma na outra. */
export function TrophyLevels({ revision, syncing, feedback, onSync, onOpenSettings }: { revision: number; syncing: boolean; feedback: ReactNode; onSync: () => void; onOpenSettings: () => void }) {
  const { api, session } = useBackend();
  const [side, setSide] = useState<TrophySide>('psn');
  const [data, setData] = useState<TrophyRanking | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(0);
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    api.trophyRanking(side, controller.signal).then(result => { if (!controller.signal.aborted) { setData(result); setError(''); } })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os níveis.'); });
    return () => controller.abort();
  }, [api, session, side, revision, saved]);
  // Enquanto o outro lado carrega, nada do anterior fica na tela com o título errado.
  const shown = data?.lado === side ? data : null;
  const card = shown?.meu;
  const steam = shown?.steam;

  return <section className="level-block" aria-label="Níveis de troféu">
    <div className="family-chips" role="group" aria-label="Plataforma do nível">{SIDES.map(([value, label]) => <button key={value} type="button" className={`chip ${side === value ? 'selected' : ''}`} aria-pressed={side === value} onClick={() => { setSide(value); setEditing(false); }}>{label}</button>)}</div>
    {error && <p role="alert" className="form-error">{error}</p>}
    {!shown && !error && <p role="status">Carregando níveis…</p>}
    {card && <Panel className={`level-card ${tierClass(card.faixa)}`}>
      <div className="level-head">
        <div className="level-medal" aria-hidden="true"><Trophy size={30} /></div>
        <div><span className="eyebrow">NÍVEL {side === 'psn' ? 'PLAYSTATION' : 'STEAM'}</span><p className="level-number"><strong>{card.nivel}</strong> <span>{card.faixa}</span></p></div>
        <p className="level-points"><strong>{number(card.pontos)}</strong> <span className="muted">pontos</span></p>
      </div>
      <progress className="level-progress" max={100} value={levelPercent(card)} aria-label="Progresso até o próximo nível" />
      <p className="muted level-next">{card.proximo ? `${number(card.no_nivel)} de ${number(card.proximo)} pontos para o nível ${card.nivel + 1}` : 'Nível máximo'}</p>
      <Counters counts={card} total={card.total} />
      {side === 'psn' && (editing
        ? <TotalsForm current={shown!.meus_totais} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); setSaved(n => n + 1); }} />
        : <div className="level-actions"><Button variant="primary" onClick={() => setEditing(true)}><Pencil size={15} /> {shown!.meus_totais ? 'Editar meus totais' : 'Digitar meus totais'}</Button>
          {shown!.meus_totais && <span className="muted">digitado em {day(shown!.meus_totais.atualizado)}</span>}</div>)}
      {steam && <>
        <p className="muted">Classificação calculada pelo Nexus pela raridade, não é um nível oficial da Steam: ouro quando até 10% dos jogadores têm a conquista, prata até 30%, bronze acima disso; platina ao obter todas as de um jogo.</p>
        {steam.pendentes > 0 && <p role="status">{steam.pendentes === 1 ? '1 jogo da Steam ainda não foi verificado.' : `${number(steam.pendentes)} jogos da Steam ainda não foram verificados.`} {steam.vinculada && steam.pode_sincronizar ? 'Sincronize para que entrem no nível.' : ''}</p>}
        {!steam.pode_sincronizar ? <p className="muted">Para ligar a Steam ou sincronizar, peça ao administrador a permissão de importar. Abrir "Ver troféus" de um jogo continua atualizando aquele jogo.</p>
          : <div className="level-actions">{steam.vinculada
            ? <Button variant="primary" disabled={syncing} onClick={onSync}><RefreshCw size={15} /> {syncing ? 'Sincronizando…' : 'Sincronizar agora'}</Button>
            : <Button variant="primary" onClick={onOpenSettings}><Link2 size={15} /> Ligar a Steam</Button>}</div>}
        {feedback}
      </>}
    </Panel>}
    {shown && <><h3 className="level-title">Ranking {side === 'psn' ? 'PlayStation' : 'Steam'}</h3><Ranking side={side} rows={shown.itens} /></>}
  </section>;
}
