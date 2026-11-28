import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '../../components/ui';
import type { GameDetails } from '../../services/api';
import { GuideIndex, ListChoice, LoadAchievements } from './GuideRead';
import type { TrophySource } from './GuideView';
import { GuideVideos } from './GuideVideos';
import { effectiveList, linkProblem, mergeTrophies, newId, originOf, OWN, sameRef, setTip, type Guide, type GuideCollectible, type GuideItem, type GuideRef, type GuideStep, type GuideSummary } from './model';

const sure = (question: string) => window.confirm(question);

export function GuideEditor({ game, guide, onChange, source }: { game: GameDetails;guide: Guide; onChange: (next: Guide) => void; source: TrophySource }) {
  const list = effectiveList(guide, game);
  const origin = originOf(game);
  const trophies = mergeTrophies(source.items, guide, origin);
  const summary = (change: Partial<GuideSummary>) => onChange({ ...guide, resumo: { ...guide.resumo, ...change } });
  const step = (id: string, change: Partial<GuideStep>) => onChange({ ...guide, etapas: guide.etapas.map(item => item.id === id ? { ...item, ...change } : item) });
  const own = (id: string, change: Partial<GuideItem>) => onChange({ ...guide, propria: guide.propria.map(item => item.id === id ? { ...item, ...change } : item) });
  const piece = (id: string, change: Partial<GuideCollectible>) => onChange({ ...guide, coletaveis: guide.coletaveis.map(item => item.id === id ? { ...item, ...change } : item) });
  const move = (index: number, by: number) => {
    const next = [...guide.etapas];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange({ ...guide, etapas: next });
  };
  const choices: GuideRef[] = list === 'propria'
    ? guide.propria.filter(item => item.nome.trim()).map(item => ({ origem: OWN, id: item.id, nome: item.nome.trim().slice(0, 150) }))
    : (source.items ?? []).map(item => ({ origem: origin, id: item.id, nome: item.nome.slice(0, 150) }));
  const number = (value: string) => value === '' ? null : Math.trunc(Number(value));
  const suggested = game.ficha?.tempo_completo ? Math.round(game.ficha.tempo_completo / 60) : 0;
  const groups = [...new Set(guide.coletaveis.map(item => item.grupo.trim()).filter(Boolean))];

  return <div className="guide-body">
    <GuideIndex />
    <section id="guia-resumo" className="guide-section"><h3>Resumo do jogo</h3>
      <div className="guide-grid">
        <label>Dificuldade (1 a 10)<input className="input" type="number" min={1} max={10} value={guide.resumo.dificuldade ?? ''} onChange={e => summary({ dificuldade: number(e.target.value) })} /></label>
        <label>Horas até a platina<input className="input" type="number" min={0} max={10000} value={guide.resumo.horas ?? ''} onChange={e => summary({ horas: number(e.target.value) })} /></label>
        <label>Jogadas mínimas<input className="input" type="number" min={1} max={100} value={guide.resumo.jogadas ?? ''} onChange={e => summary({ jogadas: number(e.target.value) })} /></label>
        <label>A dificuldade afeta os troféus?<select className="input" value={guide.resumo.dificuldade_afeta} onChange={e => summary({ dificuldade_afeta: e.target.value as GuideSummary['dificuldade_afeta'] })}><option value="">Não sei</option><option value="sim">Sim</option><option value="nao">Não</option></select></label>
      </div>
      {suggested > 0 && guide.resumo.horas !== suggested && <p className="muted">A ficha do jogo informa {suggested} h para 100%. <Button variant="ghost" onClick={() => summary({ horas: suggested })}>Usar esse tempo</Button></p>}
      <label>Observação sobre a dificuldade<input className="input" maxLength={500} value={guide.resumo.dificuldade_nota} onChange={e => summary({ dificuldade_nota: e.target.value })} /></label>
      <label>Troféus perdíveis<textarea className="input" rows={2} maxLength={2000} value={guide.resumo.perdiveis} onChange={e => summary({ perdiveis: e.target.value })} /></label>
      <label>Troféus com defeito<textarea className="input" rows={2} maxLength={2000} value={guide.resumo.defeitos} onChange={e => summary({ defeitos: e.target.value })} /></label>
    </section>
    <section id="guia-links" className="guide-section"><h3>Guias na internet</h3>
      <label>Link do meu guia (https)<input className="input" inputMode="url" maxLength={500} placeholder="https://…" value={guide.link} onChange={e => onChange({ ...guide, link: e.target.value })} /></label>
      {linkProblem(guide.link) && <p className="form-error">{linkProblem(guide.link)}</p>}
    </section>
    <GuideVideos gameId={game.id} gameName={game.nome} guide={guide} editing onChange={change => onChange(change(guide))} />
    <section id="guia-introducao" className="guide-section"><h3>Introdução</h3>
      <textarea className="input" rows={6} maxLength={5000} aria-label="Introdução" value={guide.introducao} onChange={e => onChange({ ...guide, introducao: e.target.value })} />
    </section>
    <section id="guia-roteiro" className="guide-section"><h3>Roteiro</h3>
      {guide.etapas.map((item, index) => <fieldset key={item.id} className="guide-edit-card"><legend>Etapa {index + 1}</legend>
        <label>Título<input className="input" maxLength={120} value={item.titulo} onChange={e => step(item.id, { titulo: e.target.value })} /></label>
        <label>Como fazer<textarea className="input" rows={5} maxLength={5000} value={item.texto} onChange={e => step(item.id, { texto: e.target.value })} /></label>
        {item.trofeus.length > 0 && <ul className="guide-refs">{item.trofeus.map(ref => <li key={`${ref.origem}:${ref.id}`}><button type="button" aria-label={`Tirar ${ref.nome || ref.id} da etapa`} onClick={() => step(item.id, { trofeus: item.trofeus.filter(other => !sameRef(other, ref)) })}>{ref.nome || ref.id} ×</button></li>)}</ul>}
        {choices.length > 0
          ? <label>Adicionar troféu a esta etapa<select className="input" value="" disabled={item.trofeus.length >= 200} onChange={e => { const chosen = choices.find(ref => ref.id === e.target.value); if (chosen && !item.trofeus.some(ref => sameRef(ref, chosen))) step(item.id, { trofeus: [...item.trofeus, chosen] }); }}><option value="">Escolha…</option>{choices.filter(ref => !item.trofeus.some(other => sameRef(other, ref))).map(ref => <option key={ref.id} value={ref.id}>{ref.nome}</option>)}</select></label>
          : <p className="muted">{list === 'fonte' ? 'Carregue as conquistas, na parte Troféus, para escolher as desta etapa.' : 'Crie troféus na sua lista para escolher os desta etapa.'}</p>}
        <div className="control-row">
          <Button variant="ghost" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={15} /> Subir</Button>
          <Button variant="ghost" disabled={index === guide.etapas.length - 1} onClick={() => move(index, 1)}><ArrowDown size={15} /> Descer</Button>
          <Button variant="ghost" onClick={() => { if (sure(`Apagar a etapa ${index + 1}?`)) onChange({ ...guide, etapas: guide.etapas.filter(other => other.id !== item.id) }); }}><Trash2 size={15} /> Apagar etapa</Button>
        </div>
      </fieldset>)}
      <Button disabled={guide.etapas.length >= 40} onClick={() => onChange({ ...guide, etapas: [...guide.etapas, { id: newId('e'), titulo: '', texto: '', trofeus: [], feita: false }] })}><Plus size={16} /> Adicionar etapa</Button>
    </section>
    <section id="guia-trofeus" className="guide-section"><h3>Troféus</h3>
      <ListChoice game={game} guide={guide} onChoose={value => onChange({ ...guide, lista: value })} />
      {list === 'fonte' ? <>
        <LoadAchievements source={source} />
        {trophies.atuais.map(row => <fieldset key={row.id} className="guide-edit-card"><legend>{row.nome}</legend>
          {row.descricao && <p className="muted">{row.descricao}</p>}
          <label>Dica<textarea className="input" rows={2} maxLength={2000} value={row.dica} onChange={e => onChange(setTip(guide, { origem: origin, id: row.id, nome: row.nome }, { dica: e.target.value }))} /></label>
          <label className="guide-check"><input type="checkbox" checked={row.perdivel} onChange={e => onChange(setTip(guide, { origem: origin, id: row.id, nome: row.nome }, { perdivel: e.target.checked }))} /> Perdível</label>
        </fieldset>)}
      </> : <>
        {guide.propria.map(item => <fieldset key={item.id} className="guide-edit-card"><legend>{item.nome || 'Novo troféu'}</legend>
          <label>Nome<input className="input" maxLength={150} value={item.nome} onChange={e => own(item.id, { nome: e.target.value })} /></label>
          <label>O que pede<input className="input" maxLength={500} value={item.descricao} onChange={e => own(item.id, { descricao: e.target.value })} /></label>
          <label>Dica<textarea className="input" rows={2} maxLength={2000} value={item.dica} onChange={e => own(item.id, { dica: e.target.value })} /></label>
          <div className="control-row">
            <label className="guide-check"><input type="checkbox" checked={item.perdivel} onChange={e => own(item.id, { perdivel: e.target.checked })} /> Perdível</label>
            <label className="guide-check"><input type="checkbox" checked={item.obtida} onChange={e => own(item.id, { obtida: e.target.checked })} /> Já obtido</label>
            <Button variant="ghost" onClick={() => { if (sure(`Apagar o troféu "${item.nome || 'sem nome'}" da sua lista?`)) onChange({ ...guide, propria: guide.propria.filter(other => other.id !== item.id) }); }}><Trash2 size={15} /> Apagar</Button>
          </div>
        </fieldset>)}
        <Button disabled={guide.propria.length >= 300} onClick={() => onChange({ ...guide, propria: [...guide.propria, { id: newId('t'), nome: '', descricao: '', obtida: false, perdivel: false, dica: '' }] })}><Plus size={16} /> Adicionar troféu</Button>
      </>}
      {trophies.anteriores.length > 0 && <details className="guide-old"><summary>Anotações de uma ligação anterior ({trophies.anteriores.length})</summary>
        <ul>{trophies.anteriores.map(tip => <li key={`${tip.origem}:${tip.id}`}><strong>{tip.nome || tip.id}</strong><p className="guide-text">{tip.dica}</p>
          <Button variant="ghost" onClick={() => { if (sure('Apagar esta anotação antiga?')) onChange({ ...guide, dicas: guide.dicas.filter(other => !sameRef(other, tip)) }); }}><Trash2 size={15} /> Apagar</Button></li>)}</ul></details>}
    </section>
    <section id="guia-coletaveis" className="guide-section"><h3>Colecionáveis</h3>
      <datalist id="guia-grupos">{groups.map(group => <option key={group} value={group} />)}</datalist>
      {guide.coletaveis.map(item => <fieldset key={item.id} className="guide-edit-card"><legend>{item.nome || 'Novo colecionável'}</legend>
        <div className="guide-grid">
          <label>Grupo (capítulo, área…)<input className="input" list="guia-grupos" maxLength={80} value={item.grupo} onChange={e => piece(item.id, { grupo: e.target.value })} /></label>
          <label>Nome<input className="input" maxLength={120} value={item.nome} onChange={e => piece(item.id, { nome: e.target.value })} /></label>
        </div>
        <label>Onde está<textarea className="input" rows={2} maxLength={500} value={item.onde} onChange={e => piece(item.id, { onde: e.target.value })} /></label>
        <Button variant="ghost" onClick={() => { if (sure('Apagar este colecionável?')) onChange({ ...guide, coletaveis: guide.coletaveis.filter(other => other.id !== item.id) }); }}><Trash2 size={15} /> Apagar</Button>
      </fieldset>)}
      <div className="control-row">
        <Button disabled={guide.coletaveis.length >= 1000} onClick={() => onChange({ ...guide, coletaveis: [...guide.coletaveis, { id: newId('c'), grupo: guide.coletaveis.at(-1)?.grupo ?? '', nome: '', onde: '', pego: false }] })}><Plus size={16} /> Adicionar colecionável</Button>
        {groups.map(group => <Button key={group} variant="ghost" onClick={() => { if (sure(`Apagar o grupo "${group}" e todos os itens dele?`)) onChange({ ...guide, coletaveis: guide.coletaveis.filter(item => item.grupo.trim() !== group) }); }}><Trash2 size={15} /> Apagar grupo {group}</Button>)}
      </div>
    </section>
  </div>;
}
