import { ExternalLink, RefreshCw } from 'lucide-react';
import { Button } from '../../components/ui';
import type { Game } from '../../services/api';
import { AchievementIcon, rarityLabel } from '../library/TrophyViewer';
import type { TrophySource } from './GuideView';
import { GuideVideos } from './GuideVideos';
import { effectiveList, hasSourceList, linkHost, mergeTrophies, originOf, progress, searchLinks, SOURCE_LIST_LABEL, type Guide } from './model';

export const SECTIONS = [['resumo', 'Resumo'], ['links', 'Guias na internet'], ['videos', 'Vídeos'], ['introducao', 'Introdução'], ['roteiro', 'Roteiro'], ['trofeus', 'Troféus'], ['coletaveis', 'Colecionáveis']] as const;

export function GuideIndex() {
  return <nav className="guide-index" aria-label="Partes do guia">{SECTIONS.map(([id, label]) =>
    <button key={id} type="button" className="chip" onClick={() => document.getElementById(`guia-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{label}</button>)}</nav>;
}

/** Qual lista o guia usa. Só aparece em jogo ligado à Steam ou ao RetroAchievements; trocar não apaga nada. */
export function ListChoice({ game, guide, onChoose }: { game: Game; guide: Guide; onChoose: ((value: 'fonte' | 'propria') => void) | null }) {
  if (!hasSourceList(game)) return null;
  const current = effectiveList(guide, game);
  return <div className="control-row" role="group" aria-label="Qual lista de troféus usar">
    {([['fonte', SOURCE_LIST_LABEL[game.fonte_externa]], ['propria', 'Minha lista']] as const).map(([value, label]) =>
      <button key={value} type="button" className={`chip ${current === value ? 'selected' : ''}`} aria-pressed={current === value} disabled={!onChoose} onClick={() => onChoose?.(value)}>{label}</button>)}
  </div>;
}

export function LoadAchievements({ source }: { source: TrophySource }) {
  return <>
    <div className="control-row"><Button disabled={source.loading} onClick={source.load}><RefreshCw size={16} /> {source.loading ? 'Consultando…' : source.items ? 'Atualizar conquistas' : 'Carregar conquistas'}</Button></div>
    <p className="muted">Consulta a sua conta e atualiza a contagem deste jogo na biblioteca.</p>
    {source.error && <p role="alert" className="form-error">{source.error}</p>}
    {source.items?.length === 0 && <p className="muted">A fonte não listou conquistas para este jogo. Você pode escolher "Minha lista".</p>}
  </>;
}

const Empty = ({ text }: { text: string }) => <p className="muted">{text}</p>;

/** Guia em leitura. `onMark` nulo (há um rascunho esperando decisão) deixa as marcas travadas. */
export function GuideRead({ game, guide, onMark, source }: { game: Game; guide: Guide; onMark: ((change: (current: Guide) => Guide) => void) | null; source: TrophySource }) {
  const list = effectiveList(guide, game);
  const trophies = mergeTrophies(source.items, guide, originOf(game));
  const done = progress(guide);
  const { resumo } = guide;
  const count = list === 'propria' ? guide.propria.length : source.items?.length;
  const facts: [string, string][] = [
    ['Dificuldade', resumo.dificuldade ? `${resumo.dificuldade}/10` : ''], ['Tempo até a platina', resumo.horas !== null ? `${resumo.horas} h` : ''],
    ['Jogadas mínimas', resumo.jogadas ? String(resumo.jogadas) : ''], ['Troféus no guia', count ? String(count) : ''],
    ['Troféus perdíveis', resumo.perdiveis],
    ['A dificuldade afeta os troféus?', [resumo.dificuldade_afeta === 'sim' ? 'Sim.' : resumo.dificuldade_afeta === 'nao' ? 'Não.' : '', resumo.dificuldade_nota].filter(Boolean).join(' ')],
    ['Troféus com defeito', resumo.defeitos],
  ];
  const shownFacts = facts.filter(([, value]) => value);

  return <div className="guide-body">
    <GuideIndex />
    <section id="guia-resumo" className="guide-section"><h3>Resumo do jogo</h3>
      {shownFacts.length ? <dl className="guide-facts">{shownFacts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        : <Empty text='Toque em "Editar guia" para anotar a dificuldade, o tempo até a platina e os troféus perdíveis.' />}
    </section>
    <section id="guia-links" className="guide-section"><h3>Guias na internet</h3>
      {guide.link && <p><a className="guide-link is-saved" href={guide.link} target="_blank" rel="noreferrer noopener">Abrir meu guia salvo · {linkHost(guide.link)} <ExternalLink size={14} /></a></p>}
      <div className="control-row">{searchLinks(game).map(link => <a key={link.rotulo} className="guide-link" href={link.url} target="_blank" rel="noreferrer noopener">{link.rotulo} <ExternalLink size={14} /></a>)}</div>
      <Empty text="Os botões abrem no navegador. myPSt e PSNProfiles abrem uma busca limitada ao site. O Nexus não copia nada de lá." />
    </section>
    <GuideVideos gameId={game.id} gameName={game.nome} guide={guide} editing={false} onChange={onMark} />
    <section id="guia-introducao" className="guide-section"><h3>Introdução</h3>
      {guide.introducao ? <p className="guide-text">{guide.introducao}</p> : <Empty text="Escreva o que saber antes de começar." />}
    </section>
    <section id="guia-roteiro" className="guide-section"><h3>Roteiro {done.etapas.total > 0 && <small>{done.etapas.feitas} de {done.etapas.total} etapas</small>}</h3>
      {guide.etapas.length === 0 && <Empty text="Divida o caminho até a platina em etapas." />}
      <ol className="guide-steps">{guide.etapas.map((step, index) => <li key={step.id} className={step.feita ? 'is-done' : ''}>
        <h4><span className="guide-number">{index + 1}</span>{step.titulo || `Etapa ${index + 1}`}</h4>
        {step.trofeus.length > 0 && <ul className="guide-refs">{step.trofeus.map(ref => <li key={`${ref.origem}:${ref.id}`}>{ref.nome || ref.id}</li>)}</ul>}
        {step.texto && <p className="guide-text">{step.texto}</p>}
        <label className="guide-check"><input type="checkbox" checked={step.feita} disabled={!onMark} onChange={event => { const feita = event.target.checked; onMark?.(current => ({ ...current, etapas: current.etapas.map(item => item.id === step.id ? { ...item, feita } : item) })); }} /> Etapa feita</label>
      </li>)}</ol>
    </section>
    <section id="guia-trofeus" className="guide-section"><h3>Troféus</h3>
      <ListChoice game={game} guide={guide} onChoose={onMark ? value => onMark(current => ({ ...current, lista: value })) : null} />
      {list === 'fonte' ? <>
        <LoadAchievements source={source} />
        {!source.items && trophies.atuais.length > 0 && <Empty text="Suas dicas salvas. Carregue as conquistas para ver o restante." />}
        <ul className="guide-trophies">{trophies.atuais.map(row => <li key={row.id}>
          {row.carregada && <AchievementIcon item={source.items!.find(item => item.id === row.id)!} />}
          <div><strong>{row.nome}</strong>{row.perdivel && <span className="guide-tag">Perdível</span>}
            {row.descricao && <p className="muted">{row.descricao}</p>}
            {row.carregada && <p className="muted">{row.obtida ? 'Obtida' : 'Falta'}{typeof row.raridade === 'number' ? ` · ${rarityLabel(row.raridade)} (${row.raridade.toLocaleString('pt-BR')}%)` : ''}</p>}
            {row.dica && <p className="guide-text guide-tip">{row.dica}</p>}</div>
        </li>)}</ul>
      </> : <>
        {guide.propria.length === 0 && <Empty text='Em "Editar guia", crie a sua lista de troféus com uma dica para cada um.' />}
        <ul className="guide-trophies">{guide.propria.map(item => <li key={item.id}>
          <input type="checkbox" aria-label={`Obtido: ${item.nome}`} checked={item.obtida} disabled={!onMark} onChange={event => { const obtida = event.target.checked; onMark?.(current => ({ ...current, propria: current.propria.map(row => row.id === item.id ? { ...row, obtida } : row) })); }} />
          <div><strong>{item.nome}</strong>{item.perdivel && <span className="guide-tag">Perdível</span>}
            {item.descricao && <p className="muted">{item.descricao}</p>}
            {item.dica && <p className="guide-text guide-tip">{item.dica}</p>}</div>
        </li>)}</ul>
      </>}
      {trophies.anteriores.length > 0 && <details className="guide-old"><summary>Anotações de uma ligação anterior ({trophies.anteriores.length})</summary>
        <ul>{trophies.anteriores.map(tip => <li key={`${tip.origem}:${tip.id}`}><strong>{tip.nome || tip.id}</strong>{tip.perdivel ? ' · perdível' : ''}<p className="guide-text">{tip.dica}</p></li>)}</ul></details>}
    </section>
    <section id="guia-coletaveis" className="guide-section"><h3>Colecionáveis {done.coletaveis.total > 0 && <small>{done.coletaveis.pegos} de {done.coletaveis.total}</small>}</h3>
      {done.coletaveis.total === 0 && <Empty text="Liste os colecionáveis, onde está cada um, e marque os que já pegou." />}
      {done.coletaveis.grupos.map(group => <details key={group.grupo} className="guide-group" open>
        <summary>{group.grupo} <small>{group.pegos} de {group.itens.length}</small></summary>
        <ul>{group.itens.map(item => <li key={item.id}><label className="guide-check">
          <input type="checkbox" checked={item.pego} disabled={!onMark} onChange={event => { const pego = event.target.checked; onMark?.(current => ({ ...current, coletaveis: current.coletaveis.map(row => row.id === item.id ? { ...row, pego } : row) })); }} />
          <span><strong>{item.nome}</strong>{item.onde && <span className="guide-text">{item.onde}</span>}</span></label></li>)}</ul>
      </details>)}
    </section>
  </div>;
}
