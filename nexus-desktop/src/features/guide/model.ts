/**
 * Regras da aba Guia que não dependem da tela: qual lista mostrar, onde cada dica vale, o que é enviado ao serviço, o
 * rascunho no aparelho e a fila das marcas rápidas. Os formatos espelham `backend/nexus_backend/guides.py`.
 */
import type { Achievement } from '../../services/api';

export interface GuideRef { origem: string; id: string; nome: string }
export interface GuideSummary { dificuldade: number | null; horas: number | null; jogadas: number | null; perdiveis: string; dificuldade_afeta: '' | 'sim' | 'nao'; dificuldade_nota: string; defeitos: string }
export interface GuideStep { id: string; titulo: string; texto: string; trofeus: GuideRef[]; feita: boolean }
export interface GuideTip extends GuideRef { dica: string; perdivel: boolean }
export interface GuideItem { id: string; nome: string; descricao: string; obtida: boolean; perdivel: boolean; dica: string }
export interface GuideCollectible { id: string; grupo: string; nome: string; onde: string; pego: boolean }
export interface GuideVideo { tipo: 'video' | 'playlist'; id: string; nota: string }
export interface Guide {
  videos: GuideVideo[]; lista: '' | 'fonte' | 'propria';resumo: GuideSummary; introducao: string; link: string;
  etapas: GuideStep[]; dicas: GuideTip[]; propria: GuideItem[]; coletaveis: GuideCollectible[];
}
export interface StoredGuide { versao: number; guia: Guide; atualizado: string | null }
export interface GameLink { nome: string; plataforma: string; fonte_externa: string; id_externo: string }

export const OWN = 'propria';
export const SOURCE_LIST_LABEL: Record<string, string> = { steam: 'Conquistas da Steam', retroachievements: 'Conquistas do RetroAchievements' };
const PC = /^(pc|windows|steam)$/i;

export const emptyGuide = (): Guide => ({
  lista: '', resumo: { dificuldade: null, horas: null, jogadas: null, perdiveis: '', dificuldade_afeta: '', dificuldade_nota: '', defeitos: '' },
  introducao: '', link: '', etapas: [], dicas: [], propria: [], coletaveis: [], videos: [],
});

export const MAX_VIDEOS = 20;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{12,64}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);

/** Lê um endereço colado: devolve o vídeo e/ou a playlist que ele aponta, ou null para qualquer outro site. */
export function parseYoutubeLink(value: string): { video: string | null; playlist: string | null } | null {
  const text = value.trim();
  if (!text) return null;
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`); } catch { return null; }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !YOUTUBE_HOSTS.has(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const found = url.hostname === 'youtu.be' ? parts[0] : parts[0] === 'watch' ? url.searchParams.get('v') : ['shorts', 'live', 'embed'].includes(parts[0]) ? parts[1] : null;
  const video = found && VIDEO_ID.test(found) ? found : null;
  const list = url.searchParams.get('list');
  const playlist = list && PLAYLIST_ID.test(list) ? list : null;
  return video || playlist ? { video, playlist } : null;
}

type VideoRef = Pick<GuideVideo, 'tipo' | 'id'>;
export const videoPage = ({ tipo, id }: VideoRef) => tipo === 'video' ? `https://www.youtube.com/watch?v=${id}` : `https://www.youtube.com/playlist?list=${id}`;
/** Reprodutor oficial no domínio sem cookies; só é carregado quando a pessoa toca em "Assistir aqui". */
export const videoPlayer = ({ tipo, id }: VideoRef) => tipo === 'video' ? `https://www.youtube-nocookie.com/embed/${id}` : `https://www.youtube-nocookie.com/embed/videoseries?list=${id}`;

export const hasVideo = (guide: Guide, video: VideoRef) => guide.videos.some(item => item.tipo === video.tipo && item.id === video.id);
export function addVideo(guide: Guide, { tipo, id }: VideoRef): Guide {
  if (hasVideo(guide, { tipo, id }) || guide.videos.length >= MAX_VIDEOS) return guide;
  return { ...guide, videos: [...guide.videos, { tipo, id, nota: '' }] };
}
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const hasSourceList = (game: GameLink) => Object.hasOwn(SOURCE_LIST_LABEL, game.fonte_externa) && Boolean(game.id_externo);
export const originOf = (game: GameLink) => hasSourceList(game) ? `${game.fonte_externa}:${game.id_externo}` : OWN;

/** A escolha salva; sem ela, a fonte só para Steam no PC e para o RetroAchievements (um jogo de console pode estar ligado à Steam só pela capa). */
export function effectiveList(guide: Guide, game: GameLink): 'fonte' | 'propria' {
  if (!hasSourceList(game)) return 'propria';
  if (guide.lista) return guide.lista;
  return game.fonte_externa === 'retroachievements' || PC.test(game.plataforma.trim()) ? 'fonte' : 'propria';
}

/** Atalhos que a pessoa abre no navegador. O Nexus não consulta nenhum deles. */
export function searchLinks(game: GameLink): { rotulo: string; url: string }[] {
  const web = (site: string) => `https://www.google.com/search?${new URLSearchParams({ q: `site:${site} ${game.nome}` })}`;
  const links = [
    { rotulo: 'myPSt', url: web('mypst.com.br') },
    { rotulo: 'PSNProfiles', url: web('psnprofiles.com') },
    { rotulo: 'YouTube', url: `https://www.youtube.com/results?${new URLSearchParams({ search_query: `${game.nome} guia platina` })}` },
  ];
  if (game.fonte_externa === 'steam' && /^\d{1,10}$/.test(game.id_externo)) links.push({ rotulo: 'Guias da comunidade Steam', url: `https://steamcommunity.com/app/${game.id_externo}/guides/` });
  return links;
}

export function linkProblem(value: string): string {
  const text = value.trim();
  if (!text) return '';
  const message = 'Use um endereço completo que comece com https://.';
  if (/\s/.test(text) || !text.toLowerCase().startsWith('https://')) return message;
  try { const url = new URL(text); return url.hostname && !url.username && !url.password ? '' : message; } catch { return message; }
}
export function linkHost(value: string): string {
  try { return new URL(value).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export interface TrophyRow extends Partial<Achievement> { id: string; nome: string; dica: string; perdivel: boolean; carregada: boolean }

/** Junta a lista da fonte com as dicas. Dica de outra ligação, ou de conquista que sumiu, vai para `anteriores`: nada se perde. */
export function mergeTrophies(achievements: Achievement[] | null, guide: Guide, origin: string): { atuais: TrophyRow[]; anteriores: GuideTip[] } {
  const mine = new Map(guide.dicas.filter(tip => tip.origem === origin).map(tip => [tip.id, tip]));
  const elsewhere = guide.dicas.filter(tip => tip.origem !== origin);
  if (!achievements) return { atuais: [...mine.values()].map(tip => ({ id: tip.id, nome: tip.nome || tip.id, dica: tip.dica, perdivel: tip.perdivel, carregada: false })), anteriores: elsewhere };
  const atuais = achievements.map(item => ({ ...item, dica: mine.get(item.id)?.dica ?? '', perdivel: mine.get(item.id)?.perdivel ?? false, carregada: true }));
  const listed = new Set(achievements.map(item => item.id));
  return { atuais, anteriores: [...elsewhere, ...[...mine.values()].filter(tip => !listed.has(tip.id))] };
}

export const sameRef = (a: GuideRef, b: GuideRef) => a.origem === b.origem && a.id === b.id;

export function setTip(guide: Guide, ref: GuideRef, change: Partial<Pick<GuideTip, 'dica' | 'perdivel'>>): Guide {
  const existing = guide.dicas.find(tip => sameRef(tip, ref));
  const next: GuideTip = { origem: ref.origem, id: ref.id, nome: ref.nome.slice(0, 150), dica: existing?.dica ?? '', perdivel: existing?.perdivel ?? false, ...change };
  const keep = Boolean(next.dica.trim()) || next.perdivel;
  if (!existing) return keep ? { ...guide, dicas: [...guide.dicas, next] } : guide;
  return { ...guide, dicas: keep ? guide.dicas.map(tip => sameRef(tip, ref) ? next : tip) : guide.dicas.filter(tip => !sameRef(tip, ref)) };
}

export function progress(guide: Guide) {
  const groups = new Map<string, GuideCollectible[]>();
  for (const item of guide.coletaveis) {
    const name = item.grupo.trim() || 'Sem grupo';
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return {
    etapas: { feitas: guide.etapas.filter(step => step.feita).length, total: guide.etapas.length },
    coletaveis: {
      pegos: guide.coletaveis.filter(item => item.pego).length, total: guide.coletaveis.length,
      grupos: [...groups].map(([grupo, itens]) => ({ grupo, itens, pegos: itens.filter(item => item.pego).length })),
    },
  };
}

const NUMBER_LIMITS = [['dificuldade', 'Dificuldade', 1, 10], ['horas', 'Horas até a platina', 0, 10000], ['jogadas', 'Jogadas mínimas', 1, 100]] as const;

/**
 * Antes de substituir uma versão mais nova (salva em outro aparelho): as marcas feitas lá são mantidas, a não ser que a
 * pessoa tenha mudado a mesma marca nesta edição. `original` é o guia de onde a edição começou.
 */
export function keepMarks(edited: Guide, original: Guide, saved: Guide): Guide {
  function merge<T extends { id: string }>(mine: T[], before: T[], theirs: T[], mark: keyof T): T[] {
    const start = new Map(before.map(row => [row.id, row[mark]]));
    const latest = new Map(theirs.map(row => [row.id, row[mark]]));
    return mine.map(row => latest.has(row.id) && start.has(row.id) && row[mark] === start.get(row.id) ? { ...row, [mark]: latest.get(row.id) } : row);
  }
  return {
    ...edited,
    etapas: merge(edited.etapas, original.etapas, saved.etapas, 'feita'),
    propria: merge(edited.propria, original.propria, saved.propria, 'obtida'),
    coletaveis: merge(edited.coletaveis, original.coletaveis, saved.coletaveis, 'pego'),
  };
}

/** Tira linhas totalmente vazias e explica o que o serviço recusaria. */
export function cleanForSave(guide: Guide): { guide: Guide; problems: string[] } {
  const clean: Guide = {
    ...guide, link: guide.link.trim(),
    propria: guide.propria.map(item => ({ ...item, nome: item.nome.trim() })).filter(item => item.nome || item.descricao.trim() || item.dica.trim()),
    coletaveis: guide.coletaveis.map(item => ({ ...item, nome: item.nome.trim() })).filter(item => item.nome || item.onde.trim()),
    etapas: guide.etapas.filter(step => step.titulo.trim() || step.texto.trim() || step.trofeus.length),
  };
  const problems: string[] = [];
  // As caixas de número não impedem valores fora do intervalo; sem isto a recusa chegaria em inglês.
  for (const [field, label, min, max] of NUMBER_LIMITS) {
    const value = clean.resumo[field];
    if (value !== null && !(Number.isInteger(value) && value >= min && value <= max)) problems.push(`${label}: use um número de ${min} a ${max}, ou deixe em branco.`);
  }
  if (linkProblem(clean.link)) problems.push(`Link do guia: ${linkProblem(clean.link)}`);
  if (clean.propria.some(item => !item.nome)) problems.push('Há um troféu da sua lista sem nome.');
  if (clean.coletaveis.some(item => !item.nome)) problems.push('Há um colecionável sem nome.');
  return { guide: clean, problems };
}

export const draftKey = (profileId: number, gameId: number) => `nexus.guia.rascunho.${profileId}.${gameId}`;
export interface Draft { versao: number; guia: Guide }

/** Rascunho guardado no aparelho. Qualquer coisa estranha (ou armazenamento bloqueado) é tratada como sem rascunho. */
export function readDraft(storage: Pick<Storage, 'getItem'>, key: string): Draft | null {
  try {
    const value = JSON.parse(storage.getItem(key) ?? 'null') as Draft | null;
    const guide = value?.guia;
    if (!value || typeof value.versao !== 'number' || !guide || !guide.resumo) return null;
    guide.videos ??= [];  // rascunho escrito antes de a Guia ter vídeos
    if (!Array.isArray(guide.videos)) return null;
    return[guide.etapas, guide.dicas, guide.propria, guide.coletaveis].every(Array.isArray) ? value : null;
  } catch { return null; }
}

/**
 * Marcas rápidas ("feita", "peguei"): uma gravação por vez, cada uma sobre a resposta da anterior. Sem isso, dois toques
 * seguidos partiriam da mesma versão e o segundo seria recusado como se viesse de outro aparelho.
 */
export function saveQueue(start: StoredGuide, send: (versao: number, guia: Guide) => Promise<StoredGuide>) {
  let confirmed = start;
  let tail: Promise<unknown> = Promise.resolve();
  return {
    current: () => confirmed,
    reset(next: StoredGuide) { confirmed = next; },
    push(change: (guide: Guide) => Guide): Promise<StoredGuide> {
      const job = tail.then(async () => { confirmed = await send(confirmed.versao, change(confirmed.guia)); return confirmed; });
      tail = job.catch(() => { /* quem chamou trata o erro; a fila segue */ });
      return job;
    },
  };
}
