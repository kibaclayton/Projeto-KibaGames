import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BookOpen, CalendarDays, CheckCircle2, ImagePlus, ListChecks, Save, Search, Trash2, Trophy } from 'lucide-react';
import { Button, Modal } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import { SOURCE_NAMES, type Collection, type CoverCandidate, type DuplicateRef, type ExternalDetails, type ExternalSource, type Ficha, type GameInput } from '../../services/api';
import { CoverImage } from './CoverImage';
import { CoverSearch } from './CoverSearch';
import { applyChanges, candidateKey, fillSummary, mergeDetails, safeHttpsUrl, type FillChange } from './coverModel';
import { GameCalendar } from './GameCalendar';
import { StarRating } from './StarRating';
import { FICHA_KEYS, blankGame, fichaCount, gamePayload, trophies } from './model';
import { journeyDays, playedDays, type Schedule } from './schedule';
import { SHELVES, shelfOf, shelfPatch, type Shelf } from './status';

const SOURCE_LABELS = SOURCE_NAMES;
const TIME_FIELDS: { key: 'tempo_historia' | 'tempo_extras' | 'tempo_completo'; label: string }[] = [{ key: 'tempo_historia', label: 'História' }, { key: 'tempo_extras', label: 'Com extras' }, { key: 'tempo_completo', label: '100%' }];
/** "Português - Brasil, Inglês; Francês" → lista limpa; usada nos campos de idiomas e categorias. */
const splitList = (value: string) => value.split(/[,;\n]/).map(part => part.trim()).filter(Boolean);

/** Valor de um campo na caixa de confirmação: datas em pt-BR e textos longos encurtados. */
function shown(field: FillChange['field'], value: string) {
  if (field === 'data_lancamento' && /^\d{4}-\d{2}-\d{2}$/.test(value)) { const [year, month, day] = value.split('-'); return `${day}/${month}/${year}`; }
  return value.length > 140 ? `${value.slice(0, 140).trimEnd()}…` : value;
}
function formatMoment(iso: string | null) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const TABS = [['jogo', 'Jogo'], ['jornada', 'Datas e calendário'], ['trofeus', 'Troféus'], ['ficha', 'Capa e ficha']] as const;
type EditorTab = typeof TABS[number][0];

export function GameEditor({ gameId, collections, onClose, onSaved }: { gameId: number; collections: Collection[]; onClose: () => void; onSaved: (deleted?: boolean) => void }) {
  const { api } = useBackend();
  // As quatro abas ficam sempre montadas (só escondidas): nada do que foi digitado se perde ao trocar de aba.
  const [tab, setTab] = useState<EditorTab>('jogo');
  const [form, setForm] = useState<GameInput>(blankGame);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  // A confirmação só fala do guia quando há um; sem resposta do serviço, avisa por segurança.
  const [hasGuide, setHasGuide] = useState(false);
  useEffect(() => {
    if (!confirmDelete || !gameId) return;
    let active = true;
    api.guide(gameId).then(result => { if (active) setHasGuide(result.versao > 0); }).catch(() => { if (active) setHasGuide(true); });
    return () => { active = false; };
  }, [api, confirmDelete, gameId]);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [jump, setJump] = useState<{ iso: string | null; key: number }>({ iso: null, key: 0 });
  // Campos que a pessoa editou à mão nesta sessão: a ficha externa nunca os substitui em silêncio.
  const touched = useRef(new Set<string>());
  // Capa vinda da busca (automática ou escolhida): `key` identifica o resultado em uso; a automação só troca o que ela mesma colocou.
  const [applied, setApplied] = useState<{ id: string; key: string } | null>(null);
  const [autoOff, setAutoOff] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoNote, setAutoNote] = useState('');
  // Preenchimento pela ficha do jogo escolhido: resumo anunciável, conflitos a confirmar, escolha de plataforma e duplicata.
  const [fillNote, setFillNote] = useState('');
  const [pending, setPending] = useState<FillChange[] | null>(null);
  const [lastDetails, setLastDetails] = useState<ExternalDetails | null>(null);
  const [platformChoices, setPlatformChoices] = useState<string[]>([]);
  const [duplicate, setDuplicate] = useState<DuplicateRef | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true); setLoaded(false); setError('');
    api.game(gameId).then(game => {
      if (active) { const { id: _id, atualizado: _updated, trofeus_percentual: _percent, platinado: _platinum, posicao: _position, ...input } = game; setForm({ ...blankGame, ...input }); setLoaded(true); setLoading(false); }
    }).catch(cause => { if (active) { setError(cause.message); setLoading(false); } });
    return () => { active = false; };
  }, [api, gameId, loadAttempt]);
  function field<K extends keyof GameInput>(key: K, value: GameInput[K]) { touched.current.add(key); setForm(old => ({ ...old, [key]: value })); setDirty(true); }
  // O calendário só guarda sessões marcadas pela pessoa; as datas de início/término definem a jornada, não sessões.
  const schedule: Schedule = form.cronograma;
  const journey = { start: form.data_inicio, end: form.ainda_jogando ? null : form.data_termino };
  const journeyTotal = journeyDays(form.data_inicio, form.data_termino, form.ainda_jogando);
  const played = playedDays(schedule);
  function scheduleChanged(next: Schedule) { setForm(old => ({ ...old, cronograma: next })); setDirty(true); }
  function dateChanged(key: 'data_inicio' | 'data_termino', value: string | null) {
    field(key, value);
    setJump(current => ({ iso: value, key: current.key + 1 }));
  }
  function stillPlaying(checked: boolean) {
    touched.current.add('ainda_jogando');
    setForm(old => ({ ...old, ainda_jogando: checked, data_termino: checked ? null : old.data_termino }));
    setDirty(true);
  }
  function trophyTotal(value: number) {
    // Editar o total à mão desliga a origem automática: o número passa a ser seu.
    setForm(old => ({ ...old, trofeus_total: value, trofeus_fonte: '', trofeus_escopo: '', trofeus_consultado_em: null }));
    touched.current.add('trofeus_total'); setDirty(true);
  }
  function fichaField<K extends keyof Ficha>(key: K, value: Ficha[K]) { touched.current.add('ficha'); setForm(old => ({ ...old, ficha: { ...old.ficha, [key]: value } })); setDirty(true); }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!loaded || loading || busy) return; setError(''); setBusy(true);
    try { await api.patchGame(gameId, gamePayload(form)); onSaved(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.'); }
    finally { setBusy(false); }
  }
  async function image(file?: File) {
    setBusy(true); setError('');
    try { const result = file ? await api.uploadImage(file, 'capa') : await api.downloadCover(coverUrl); field('capa_id', result.id); setApplied(null); setAutoOff(true); setAutoNote(''); setCoverUrl(''); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a capa.'); }
    finally { setBusy(false); }
  }
  /** Escolha consciente de um resultado: a ficha e a capa vêm do mesmo identificador; só campos vazios são preenchidos. */
  async function pickCover(candidate: CoverCandidate): Promise<string> {
    setBusy(true); setError('');
    try {
      const result = await api.applyCandidate(candidate.fonte, candidate.id, gameId);
      const merged = mergeDetails(form, result.detalhes, { isNew: false, touched: touched.current });
      const withCover = result.imagem ? { ...merged.form, capa_id: result.imagem.id } : merged.form;
      // A imagem de fundo da página do jogo só entra quando ainda não há uma; nunca substitui a que você já tinha.
      const next = result.fundo && !withCover.fundo_id ? { ...withCover, fundo_id: result.fundo.id } : withCover;
      setForm(next); setDirty(true);
      setApplied(result.imagem ? { id: result.imagem.id, key: candidateKey(candidate) } : null);
      setAutoOff(true); setAutoNote('');
      setLastDetails(result.detalhes);
      setPending(merged.conflicts.length ? merged.conflicts : null);
      setPlatformChoices(merged.platformChoices);
      setDuplicate(result.duplicado_em);
      const trophyInfo = result.detalhes.trofeus_total ? '' : ' Total de troféus indisponível nesta fonte; a entrada manual continua valendo.';
      setFillNote(`${fillSummary(merged.filled, Boolean(result.imagem), SOURCE_LABELS[candidate.fonte])}${result.erro_capa ? ` ${result.erro_capa}` : ''}${merged.trophyNote ? ` ${merged.trophyNote}` : trophyInfo}`);
      return '';
    } catch (cause) { return cause instanceof Error ? cause.message : 'Não foi possível obter os dados deste jogo.'; }
    finally { setBusy(false); }
  }
  async function autoCoverFrom(ranked: CoverCandidate[], query: string) {
    // Só substitui uma capa que a própria automação colocou; uma capa escolhida à mão nunca é trocada. Dados do jogo só com um toque.
    if (autoOff || autoBusy || (form.capa_id && form.capa_id !== applied?.id)) return;
    setAutoBusy(true);
    try {
      for (const candidate of ranked.slice(0, 3)) {
        const key = candidateKey(candidate);
        if (key === applied?.key) { setAutoBusy(false); return; }
        try {
          const result = await api.applyCandidate(candidate.fonte, candidate.id, gameId);
          const picture = result.imagem;
          if (!picture) continue;
          setForm(old => ({ ...old, capa_id: picture.id })); setDirty(true);
          setApplied({ id: picture.id, key });
          setAutoNote(`Capa aplicada automaticamente para "${query}": ${candidate.titulo} (${SOURCE_LABELS[candidate.fonte]}). Toque num resultado para preencher também os dados do jogo, ou em Remover capa.`);
          return;
        } catch { /* Tenta o próximo candidato: a arte pode não existir na fonte. */ }
      }
      setAutoNote('Nenhuma capa pôde ser baixada automaticamente. Escolha um resultado abaixo, envie um arquivo ou use um link.');
    } finally { setAutoBusy(false); }
  }
  function removeCover() { field('capa_id', null); setApplied(null); setAutoOff(true); setAutoNote(''); }
  const values = trophies(form.trofeus_obtidos, form.trofeus_total);
  const close = () => { if (busy) return; if (dirty) setConfirmDiscard(true); else onClose(); };
  return <Modal open onClose={close} title="Editar jogo" wide>
    {loading ? <p role="status">Carregando jogo…</p> : !loaded ? <div><p role="alert" className="form-error">{error || 'Não foi possível carregar o jogo.'}</p><Button onClick={() => setLoadAttempt(value => value + 1)}>Tentar novamente</Button></div> : <form onSubmit={save} noValidate>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="editor-tabs" role="tablist" aria-label="Partes do jogo">{TABS.map(([key, label]) => <button key={key} type="button" role="tab" id={`tab-${key}`} aria-selected={tab === key} aria-controls={`panel-${key}`} className={tab === key ? 'selected' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>
      <fieldset disabled={busy} className="editor-body">
        <div role="tabpanel" id="panel-jogo" aria-labelledby="tab-jogo" hidden={tab !== 'jogo'} className="editor-grid">
          <div>
            <label htmlFor="game-name" className="field-label">Nome do jogo</label><input id="game-name" className="input" value={form.nome} onChange={e => field('nome', e.target.value)} required maxLength={150} />
          {duplicate && <p role="status" className="muted fill-duplicate">Você já tem “{duplicate.nome}” ({duplicate.plataforma}) ligado a este mesmo jogo da fonte. Pode continuar se for outra edição ou plataforma.</p>}
          <div className="field-pair"><div><label htmlFor="game-platform" className="field-label">Plataforma</label><select id="game-platform" className="input" value={form.plataforma} onChange={e => field('plataforma', e.target.value)}>{Array.from(new Set(['PC', 'PS5', 'PS4', 'Xbox', 'Switch', 'Outro', form.plataforma])).map(p => <option key={p}>{p}</option>)}</select></div><div><label htmlFor="game-genre" className="field-label">Gênero</label><input id="game-genre" className="input" list="genre-options" value={form.genero} onChange={e => field('genero', e.target.value)} maxLength={80} /><datalist id="genre-options">{['RPG', 'Ação', 'FPS', 'Aventura', 'Terror', 'Estratégia'].map(g => <option key={g}>{g}</option>)}</datalist></div></div>
          {platformChoices.length > 0 && <div role="group" aria-label="Plataforma em que você joga" className="fill-choice"><span className="muted">Este jogo saiu em várias plataformas. Em qual você joga?</span>{platformChoices.map(p => <Button key={p} variant="ghost" onClick={() => { field('plataforma', p); setPlatformChoices([]); }}>{p}</Button>)}<Button variant="ghost" onClick={() => setPlatformChoices([])}>Manter {form.plataforma}</Button></div>}
          <label htmlFor="game-status" className="field-label">Situação</label><select id="game-status" className="input" value={shelfOf(form)} onChange={e => { setForm(old => ({ ...old, ...shelfPatch(e.target.value as Shelf) })); setDirty(true); }}>{SHELVES.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}</select>
          <label htmlFor="game-progress" className="field-label">Progresso <span>{form.progresso}%</span></label><input id="game-progress" type="range" min={0} max={100} value={form.progresso} onChange={e => field('progresso', Number(e.target.value))} />
          </div>
          <div>
          <div className="field-pair"><div><label htmlFor="game-collection" className="field-label">Coleção</label><select id="game-collection" className="input" value={form.colecao_id ?? ''} onChange={e => field('colecao_id', e.target.value ? Number(e.target.value) : null)}><option value="">Sem coleção</option>{collections.map(c => <option value={c.id} key={c.id}>{c.nome}</option>)}</select></div><div><label htmlFor="game-order" className="field-label">Ordem na coleção</label><input id="game-order" className="input" type="number" min={1} max={9999} value={form.ordem} onChange={e => field('ordem', Number(e.target.value))} required /></div></div>
          <span className="field-label" id="game-rating-label">Minha nota</span>
          <StarRating value={form.nota} onChange={value => field('nota', value)} labelledBy="game-rating-label" />
          <label htmlFor="game-notes" className="field-label">Notas</label><textarea id="game-notes" className="input notes-input" value={form.notas} onChange={e => field('notas', e.target.value)} maxLength={100000} />
          </div>
        </div>
        <div role="tabpanel" id="panel-jornada" aria-labelledby="tab-jornada" hidden={tab !== 'jornada'}>
          <h3 className="trophy-heading"><CalendarDays size={17} /> Jornada e sessões</h3>
          <div className="field-pair"><div><label className="field-label" htmlFor="game-start">Início</label><input id="game-start" className="input" type="date" value={form.data_inicio ?? ''} onChange={e => dateChanged('data_inicio', e.target.value || null)} /></div><div><label className="field-label" htmlFor="game-end">Término</label><input id="game-end" className="input" type="date" value={form.data_termino ?? ''} min={form.data_inicio ?? undefined} disabled={form.ainda_jogando} onChange={e => dateChanged('data_termino', e.target.value || null)} /></div></div>
          <label className="remember-row"><input type="checkbox" checked={form.ainda_jogando} onChange={e => stillPlaying(e.target.checked)} /><span><strong>Ainda estou jogando</strong><small>Deixa o término vazio e conta os dias de jornada até hoje. Não altera o progresso.</small></span></label>
          <dl className="journey-facts"><div><dt>Dias de jornada</dt><dd>{journeyTotal === null ? '— (informe o início)' : `${journeyTotal} dia${journeyTotal === 1 ? '' : 's'}`}</dd></div><div><dt>Dias em que joguei</dt><dd>{played} dia{played === 1 ? '' : 's'}</dd></div></dl>
          <p className="calendar-hint">Dias de jornada são corridos, do início até hoje (ou até o término). Dias em que joguei são só os dias marcados como sessão no calendário; sequências e dias futuros não contam.</p>
          <GameCalendar schedule={schedule} onChange={scheduleChanged} jump={jump} journey={journey} />
        </div>
        <div role="tabpanel" id="panel-trofeus" aria-labelledby="tab-trofeus" hidden={tab !== 'trofeus'}>
          <h3 className="trophy-heading"><Trophy size={17} /> Conquistas / Troféus</h3><div className="field-pair"><div><label htmlFor="game-earned" className="field-label">Troféus obtidos</label><input id="game-earned" className="input" type="number" min={0} max={form.trofeus_total} value={form.trofeus_obtidos} onChange={e => field('trofeus_obtidos', Number(e.target.value))} required /></div><div><label htmlFor="game-total" className="field-label">Total de troféus</label><input id="game-total" className="input" type="number" min={0} max={1000000} value={form.trofeus_total} onChange={e => trophyTotal(Number(e.target.value))} required /></div></div><progress className="trophy-progress" max={100} value={values.percent} aria-label="Progresso de troféus" /><p className="muted">{values.platinum ? 'Platinado!' : form.trofeus_total ? `${values.percent}% · ${values.remaining} troféus restantes` : 'Total não informado'}</p>
          <p className="muted fill-source">{form.trofeus_fonte ? `Total de ${form.trofeus_total} troféus da fonte ${SOURCE_LABELS[form.trofeus_fonte as ExternalSource] ?? form.trofeus_fonte} (${form.trofeus_escopo || 'jogo base'}, ${form.plataforma}), consultado em ${formatMoment(form.trofeus_consultado_em)}. Editar o total torna o valor manual.` : 'Total manual. Ao escolher um resultado da Steam, o total de conquistas da edição é sugerido. Com a Steam ou o RetroAchievements vinculados em Conta e preferências, obtidos e total sincronizam pela sua conta; PlayStation, Xbox e Nintendo não têm fonte oficial, então ficam manuais.'}</p>
        </div>
        <div role="tabpanel" id="panel-ficha" aria-labelledby="tab-ficha" hidden={tab !== 'ficha'} className="editor-grid">
          <div><div className="editor-cover"><CoverImage imageId={form.capa_id} name={form.nome || 'Novo jogo'} full /></div><div className="control-row"><label className="button button-secondary upload-button"><ImagePlus size={16} /> Escolher capa<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => { const selected = e.target.files?.[0]; if (selected) void image(selected); e.target.value = ''; }} /></label><Button onClick={removeCover} disabled={!form.capa_id}>Remover capa</Button>{form.fundo_id && <Button onClick={() => field('fundo_id', null)}>Remover fundo</Button>}</div>
          {(autoBusy || autoNote) && <p role="status" className={`muted cover-auto-note ${autoBusy ? 'is-busy' : ''}`}><Search size={14} /> {autoBusy ? 'Procurando a capa pelo nome…' : autoNote}</p>}
          <p role="status" aria-live="polite" className="muted cover-auto-note fill-note">{fillNote && <><CheckCircle2 size={14} /> {fillNote}</>}</p>
          <CoverSearch query={form.nome} auto={!form.capa_id || form.capa_id === applied?.id} busy={busy || autoBusy} selectedKey={applied?.key ?? null} onPick={pickCover} onResults={(ranked, query) => void autoCoverFrom(ranked, query)} />
          <label htmlFor="game-cover-url" className="field-label">Link direto da capa (HTTPS)</label><div className="url-field"><input className="input" id="game-cover-url" type="url" placeholder="https://…/capa.jpg" value={coverUrl} onChange={e => setCoverUrl(e.target.value)} /><Button onClick={() => void image()} disabled={!coverUrl}>Buscar</Button></div>
          </div>
          <div>
          <h3 className="trophy-heading"><BookOpen size={17} /> Ficha do jogo</h3>
          <div className="field-pair"><div><label htmlFor="game-release" className="field-label">Lançamento</label><input id="game-release" className="input" type="date" value={form.data_lancamento ?? ''} onChange={e => field('data_lancamento', e.target.value || null)} /></div><div><label htmlFor="game-developer" className="field-label">Desenvolvedor</label><input id="game-developer" className="input" value={form.desenvolvedor} onChange={e => field('desenvolvedor', e.target.value)} maxLength={200} /></div></div>
          <label htmlFor="game-publisher" className="field-label">Publicadora</label><input id="game-publisher" className="input" value={form.publicadora} onChange={e => field('publicadora', e.target.value)} maxLength={200} />
          <label htmlFor="game-description" className="field-label">Descrição</label><textarea id="game-description" className="input description-input" value={form.descricao} onChange={e => field('descricao', e.target.value)} maxLength={4000} />
          <p className="muted fill-source">{form.fonte_externa ? <>Dados de {SOURCE_LABELS[form.fonte_externa]}{safeHttpsUrl(form.url_origem) && <>, <a href={safeHttpsUrl(form.url_origem)} target="_blank" rel="noreferrer noopener">página de origem</a></>}. </> : null}A data de lançamento é do jogo; início e término, no calendário, são da sua jornada.</p>
          <details className="ficha-details" open={fichaCount(form.ficha) > 0}>
            <summary><ListChecks size={16} /> Ficha completa <span className="muted">{fichaCount(form.ficha)} de {FICHA_KEYS.length} itens</span></summary>
            <p className="muted fill-source">Preenchida ao escolher um resultado da Steam (requisitos, idiomas, classificação indicativa, categorias, Metacritic) ou da IGDB (tempo de jogo, quando configurada). Tudo editável; só campos vazios são preenchidos.</p>
            <div className="field-pair"><div><label htmlFor="ficha-rating" className="field-label">Classificação indicativa</label><input id="ficha-rating" className="input" value={form.ficha.classificacao} onChange={e => fichaField('classificacao', e.target.value)} maxLength={80} placeholder="ClassInd 16 anos" /></div><div><label htmlFor="ficha-metacritic" className="field-label">Metacritic</label><input id="ficha-metacritic" className="input" type="number" min={0} max={100} value={form.ficha.metacritic ?? ''} onChange={e => fichaField('metacritic', e.target.value === '' ? null : Math.max(0, Math.min(100, Math.round(Number(e.target.value)))))} /></div></div>
            <label htmlFor="ficha-rating-detail" className="field-label">Descritores da classificação</label><input id="ficha-rating-detail" className="input" value={form.ficha.classificacao_detalhe} onChange={e => fichaField('classificacao_detalhe', e.target.value)} maxLength={300} placeholder="Violência, linguagem imprópria…" />
            <span className="field-label" id="ficha-time-label">Tempo de jogo (horas)</span>
            <div className="ficha-times" role="group" aria-labelledby="ficha-time-label">{TIME_FIELDS.map(({ key, label }) => <div key={key}><label htmlFor={`ficha-${key}`} className="ficha-time-label">{label}</label><input id={`ficha-${key}`} className="input" type="number" min={0} max={1600} step={0.5} value={form.ficha[key] === null ? '' : Math.round(form.ficha[key] / 6) / 10} onChange={e => fichaField(key, e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value) * 60)))} /></div>)}</div>
            <label htmlFor="ficha-languages" className="field-label">Idiomas <span>{form.ficha.idiomas.length ? `${form.ficha.idiomas.length} idioma${form.ficha.idiomas.length === 1 ? '' : 's'}` : ''}</span></label><input key={`idiomas:${form.ficha.idiomas.join('|')}`} id="ficha-languages" className="input" defaultValue={form.ficha.idiomas.join(', ')} onBlur={e => { const next = splitList(e.target.value); if (next.join('|') !== form.ficha.idiomas.join('|')) fichaField('idiomas', next); }} placeholder="Português - Brasil (áudio), Inglês" />
            <label htmlFor="ficha-categories" className="field-label">Categorias</label><input key={`categorias:${form.ficha.categorias.join('|')}`} id="ficha-categories" className="input" defaultValue={form.ficha.categorias.join(', ')} onBlur={e => { const next = splitList(e.target.value); if (next.join('|') !== form.ficha.categorias.join('|')) fichaField('categorias', next); }} placeholder="Um jogador, Suporte a controle" />
            <label htmlFor="ficha-min" className="field-label">Requisitos mínimos</label><textarea id="ficha-min" className="input requirements-input" value={form.ficha.requisitos_minimos} onChange={e => fichaField('requisitos_minimos', e.target.value)} maxLength={3000} />
            <label htmlFor="ficha-rec" className="field-label">Requisitos recomendados</label><textarea id="ficha-rec" className="input requirements-input" value={form.ficha.requisitos_recomendados} onChange={e => fichaField('requisitos_recomendados', e.target.value)} maxLength={3000} />
          </details>
          </div>
        </div>
      </fieldset>
      {pending && <div className="confirm-box" role="alertdialog" aria-labelledby="fill-confirm-title" aria-describedby="fill-confirm-list"><p id="fill-confirm-title">Alguns campos já estavam preenchidos. Substituir pelos dados da fonte?</p>
        <ul id="fill-confirm-list" className="fill-changes">{pending.map(change => <li key={change.field}><strong>{change.label}:</strong> <s>{shown(change.field, change.current)}</s> passa a ser “{shown(change.field, change.next)}”</li>)}</ul>
        <Button onClick={() => { setForm(applyChanges(form, pending, lastDetails ?? undefined)); setDirty(true); setPending(null); }}>Substituir</Button><Button onClick={() => setPending(null)}>Manter os meus</Button></div>}
      {confirmDiscard && <div className="confirm-box" role="alert"><p>Descartar as alterações deste jogo?</p><Button onClick={onClose}>Descartar</Button><Button onClick={() => setConfirmDiscard(false)}>Continuar editando</Button></div>}
      {confirmDelete && <div className="confirm-box" role="alert"><p>Excluir “{form.nome}” da sua biblioteca?{hasGuide ? ' O guia escrito para ele também é apagado.' : ''} Esta ação não pode ser desfeita.</p><Button disabled={busy} onClick={async () => { setBusy(true); try { await api.deleteGame(gameId); onSaved(true); } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); } }}>Confirmar exclusão</Button><Button onClick={() => setConfirmDelete(false)}>Manter jogo</Button></div>}
      <div className="editor-footer"><Button onClick={() => setConfirmDelete(true)} disabled={busy}><Trash2 size={16} /> Excluir</Button><span /><Button onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" variant="primary" disabled={busy || !form.nome.trim()}><Save size={16} />{busy ? 'Salvando…' : 'Salvar jogo'}</Button></div>
    </form>}
  </Modal>;
}
