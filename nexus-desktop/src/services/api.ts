import type { Guide, StoredGuide } from '../features/guide/model';
import { timeoutFor, timeoutMessage } from './requestTimeout';

// Vite dev/preview talk to the separate service on 8765; the packaged app and phones on the LAN use the page's own origin.
const devPreview = ['1420', '4173'].includes(window.location.port);
export const API_BASE = devPreview ? 'http://127.0.0.1:8765/api' : `${window.location.origin}/api`;
export const ON_THIS_COMPUTER = ['127.0.0.1', 'localhost'].includes(window.location.hostname);
export const AUTHORITY_URL = `${API_BASE}/acesso-rede/ca.crt`;
export interface NetworkAccess {
  ativo: boolean; porta: number; executando: boolean; erro: string; enderecos: string[]; enderecos_atuais: string[];
  enderecos_fora: string[]; tailscale: { detectado: boolean; incluido: boolean };
  certificado: { validade: string; ca_impressao: string; ca_validade: string } | null; ca_disponivel: boolean; local: boolean;
}
export interface Profile { id: number; nome: string; avatar_id: string | null }
export interface Session { token: string; perfil: Profile; expira_em_segundos: number; aparelho_token?: string | null; aparelho_id?: number | null }
/** A própria conta: o e-mail só volta para quem está logado nela. */
export interface OwnAccount extends Profile { email: string }
export interface RememberedDeviceInfo { id: number; nome: string; criado: string; ultimo_uso: string; expira: string }
export interface Summary { total: number; em_andamento: number; concluidos: number; favoritos: number; colecoes: number; situacoes: Record<string, number>; plataformas: string[]; minutos: number; trofeus_obtidos: number; trofeus_total: number; platinados: number; acesso: Access }
export type GrantableKey = 'trofeus' | 'importar' | 'aparencia';
export type PermissionKey = GrantableKey | 'celular' | 'dados';
export interface Access { papel: 'admin' | 'usuario'; permissoes: Record<PermissionKey, boolean> }
export type AccountState = 'ativo' | 'pendente' | 'bloqueado';
export interface AdminUser { id: number; nome: string; email: string; avatar_id: string | null; papel: 'admin' | 'usuario'; situacao: AccountState; criado: string; jogos: number; permissoes: Record<PermissionKey, boolean> }
export type SuggestionTime = 'qualquer' | 'curto' | 'medio' | 'longo';
export interface Suggestion { jogo: Game | null; candidatos: number; com_tempo: number }
export interface Health { status: string; versao: string; banco: string; schema: number; build?: string; instalado?: boolean }
export interface UpdateManifest { versao: string; build: string; arquivo: string; sha256: string; tamanho: number; data?: string; notas?: string; nova: boolean }
export interface UpdateStatus {
  instalado: boolean; versao: string; build: string; pasta_dados: string; pasta_app: string; importado: boolean;
  canal: string; canal_configurado: boolean; disponivel: UpdateManifest | null; preparada: (UpdateManifest & { pasta: string }) | null; anterior: { versao?: string; build: string } | null; erro: string;
}
export interface Game {
  id: number; nome: string; plataforma: string; progresso: number; capa_id: string | null;
  favorito: boolean; colecao_id: number | null; ordem: number;
  data_inicio: string | null; data_termino: string | null; status_avancado: string;
  trofeus_obtidos: number; trofeus_total: number; trofeus_percentual: number; platinado: boolean;
  genero: string; minutos_jogados: number; atualizado: string;
  // Ficha vinda de uma fonte externa (opcional, editável); nunca inclui dados da jornada pessoal.
  data_lancamento: string | null; desenvolvedor: string; publicadora: string; fonte_externa: '' | ExternalSource; id_externo: string;
  // Jornada em andamento (sem término), posição na ordem manual da biblioteca e origem do total de troféus.
  ainda_jogando: boolean; posicao: number | null; trofeus_fonte: string;
  // Página do jogo: imagem de fundo (captura da fonte) e nota pessoal de 1 a 5 estrelas.
  fundo_id: string | null; nota: number | null;
}
/** Ficha completa da obra (requisitos, idiomas, classificação indicativa, tempo de jogo em minutos, Metacritic, categorias); editável, nunca pessoal. */
export interface Ficha {
  requisitos_minimos: string; requisitos_recomendados: string; idiomas: string[]; classificacao: string; classificacao_detalhe: string;
  tempo_historia: number | null; tempo_extras: number | null; tempo_completo: number | null; metacritic: number | null; categorias: string[];
}
export interface GameDetails extends Game { grupo: string; notas: string; cronograma: Record<string, 'single' | 'range'>; descricao: string; url_origem: string; trofeus_escopo: string; trofeus_consultado_em: string | null; ficha: Ficha }
export type GameInput = Omit<GameDetails, 'id' | 'atualizado' | 'trofeus_percentual' | 'platinado' | 'posicao'>;
export type GameSort = 'minha' | 'nome' | 'recentes' | 'progresso' | 'colecao';
export type PlatformFamily = 'todas' | 'pc' | 'playstation' | 'xbox' | 'nintendo';
export interface AvatarSlot { posicao: number; imagem_id: string | null; ativo: boolean }
export type AvatarCategory = 'todos' | 'biblioteca' | 'quero' | 'favoritos';
export interface AvatarGameArt { id: number; nome: string; plataforma: string; capa_id: string | null; fundo_id: string | null; favorito: boolean; situacao: string }
export interface AvatarArtPage { itens: AvatarGameArt[]; total: number; pagina: number; limite: number }
export interface CommonsImage { titulo: string; previa: string; imagem: string; origem: string; licenca: string; autor: string }
export interface Preferences { tema: 'escuro' | 'claro'; movimento: 'padrao' | 'reduzida' | 'desligada'; densidade: 'confortavel' | 'compacta'; destaque: 'roxo' | 'magenta' | 'verde' | 'azul' }
export interface Collection { id: number; nome: string; capa_id: string | null; total: number; mosaico: string[] }
export interface ImageResult { id: string; tipo: string; largura: number; altura: number; bytes: number; miniatura_bytes: number }
export interface BackupInfo { nome: string; bytes: number; modificado: string; valido: boolean; erro: string; manifesto: { aplicativo: string; esquema: number; criado: string; motivo: string; contagens: Record<string, number>; imagens_arquivos: number } | null }
export interface IntegrityReport { ok: boolean; integridade: string[]; chaves_estrangeiras: unknown[]; contagens: Record<string, number>; esquema: number }
export interface OrphanReport { registros: number; arquivos_sem_registro: number; bytes: number }
export type CoverSource = 'steam' | 'wikipedia' | 'igdb';
/** Fontes que podem identificar um jogo: as da busca de capas e as de troféus (RetroAchievements entra só pela importação). */
export type ExternalSource = CoverSource | 'retroachievements';
export const SOURCE_NAMES: Record<ExternalSource, string> = { steam: 'Steam', wikipedia: 'Wikipedia', igdb: 'IGDB', retroachievements: 'RetroAchievements' };
export type TrophySource = 'steam' | 'retroachievements';
export interface TrophySourceStatus { fonte: TrophySource; rotulo: string; configurada: boolean; identificacao: string; arquivo: string; chave_propria: boolean; aguardando_chave: boolean }
export interface TrophySources { fontes: Record<TrophySource, TrophySourceStatus>; local: boolean; chave_compartilhada: boolean }
/** Jogo da conta vinculada, listado pela própria fonte; `na_biblioteca` aponta o jogo deste perfil já ligado ao mesmo id. */
export interface TrophyGameItem {
  fonte: TrophySource; id: string; titulo: string; imagem: string | null; previa: string | null; origem: string; plataforma: string;
  minutos: number | null; ultimo_jogo: string | null; trofeus_obtidos: number | null; trofeus_total: number | null; na_biblioteca: { id: number; nome: string } | null;
}
export interface TrophyImportResult { importados: { id: number; nome: string; capa: boolean; trofeus: boolean }[]; ignorados: { id: string; nome: string; motivo: string }[] }
/** Uma conquista do visualizador: ícones passam pelo proxy do serviço; `raridade` é o % de jogadores que a obtiveram. */
export interface Achievement { id: string; nome: string; descricao: string; oculta: boolean; obtida: boolean; obtida_em: string | null; icone: string | null; icone_bloqueado: string | null; raridade: number | null; pontos: number | null }
export interface GameAchievements { jogo: { id: number; nome: string; plataforma: string; fonte: TrophySource; titulo_fonte: string }; itens: Achievement[]; obtidos: number; total: number; consultado_em: string }
export interface CoverCompletion { atualizados: { id: number; nome: string; titulo_steam: string }[]; sem_correspondencia: { id: number; nome: string; motivo: string }[]; falhas: { id: number; nome: string; motivo: string }[]; restantes: boolean }
/** Página Troféus: um item por jogo do perfil, já ordenado (platinados, depois maior percentual), e totais. */
export interface TrophyOverviewItem { id: number; nome: string; plataforma: string; capa_id: string | null; favorito: boolean; trofeus_obtidos: number; trofeus_total: number; percentual: number; platinado: boolean; trofeus_fonte: string; trofeus_consultado_em: string | null; fonte: '' | TrophySource }
export interface TrophyOverview { itens: TrophyOverviewItem[]; fontes_vinculadas: TrophySource[]; totais: { jogos: number; com_trofeus: number; platinados: number; obtidos: number; total: number; ligados: number } }
export interface TrophySyncResult {
  atualizados: { id: number; nome: string; antes: { obtidos: number; total: number }; obtidos: number; total: number; mudou: boolean }[];
  ignorados: { id: number; nome: string; motivo: string; codigo: string }[]; consultado_em: string; total: number; sem_classificacao?: number;
}
/** Níveis de troféu: PlayStation (totais digitados) e Steam (classificada pela raridade), nunca somadas. */
export type TrophySide = 'psn' | 'steam';
export interface TrophyCounts { platina: number; ouro: number; prata: number; bronze: number }
export interface LevelCard extends TrophyCounts { nivel: number; faixa: string; no_nivel: number; proximo: number; pontos: number; total: number }
export interface RankingRow extends LevelCard { posicao: number; id: number; nome: string; tem_avatar: boolean; eu: boolean; atualizado: string; completude?: number; minutos?: number }
export interface TrophyRanking {
  lado: TrophySide; meu: LevelCard; itens: RankingRow[]; meus_totais: (TrophyCounts & { atualizado: string }) | null;
  steam: { vinculada: boolean; pode_sincronizar: boolean; pendentes: number } | null;
}
/** Resultado resumido da busca: `fonte + id` é a identidade estável usada para pedir a ficha completa ao serviço. */
export interface CoverCandidate { fonte: CoverSource; id: string; titulo: string; imagem: string; previa: string; origem: string; ano: number | null; plataformas: string[] }
export interface CoverSearch { itens: CoverCandidate[]; avisos: string[]; igdb_configurada?: boolean }
/** Ficha tipada do jogo escolhido, já normalizada pelo serviço (plataformas do Nexus, gênero sugerido, total de troféus quando a fonte publica). */
export interface ExternalDetails {
  fonte: CoverSource; id: string; titulo: string; imagem: string | null; origem: string; data_lancamento: string | null; ano: number | null;
  plataformas: string[]; plataformas_nexus: string[]; generos: string[]; genero: string; desenvolvedores: string[]; publicadoras: string[]; descricao: string; atribuicao: string;
  trofeus_total: number | null; trofeus_fonte: string; trofeus_escopo: string; trofeus_consultado_em: string | null; ficha: Ficha; fundo: string | null;
}
export interface DuplicateRef { id: number; nome: string; plataforma: string }
export interface ApplyResult { detalhes: ExternalDetails; imagem: ImageResult | null; fundo: ImageResult | null; erro_capa: string; duplicado_em: DuplicateRef | null }

export interface VideoInfo { titulo: string; canal: string; capa: string | null }
export interface VideoResult extends VideoInfo { tipo: 'video' | 'playlist'; id: string }
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export class NexusApi {
  /** `onUnauthorized` é chamado quando um pedido autenticado recebe 401: a sessão foi revogada ou expirou. */
  constructor(private token?: string, private onUnauthorized?: () => void) {}

  private async response(path: string, options: RequestInit = {}) {
    const headers = new Headers(options.headers);
    if (this.token) headers.set('Authorization', `Bearer ${this.token}`);
    if (typeof options.body === 'string') headers.set('Content-Type', 'application/json');
    let result: Response;
    const timeout = AbortSignal.timeout(timeoutFor(path));
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    try { result = await fetch(API_BASE + path, { ...options, headers, signal }); }
    catch (error) {
      if (options.signal?.aborted) throw error;
      throw new ApiError(timeoutMessage(path), 0);
    }
    if (!result.ok) {
      const data = await result.json().catch(() => ({}));
      const message = typeof data.detail === 'string' ? data.detail : Array.isArray(data.detail) ? data.detail.map((e: { msg: string }) => e.msg).join(' ') : 'Não foi possível concluir a operação.';
      // A troca de senha responde 401 para "senha atual incorreta" sem revogar a sessão; só os demais 401 a derrubam.
      if (result.status === 401 && this.token && path !== '/conta/senha') this.onUnauthorized?.();
      throw new ApiError(message, result.status);
    }
    return result;
  }

  private async json<T>(path: string, options?: RequestInit): Promise<T> {
    const result = await this.response(path, options);
    return result.status === 204 ? undefined as T : result.json();
  }

  health(signal?: AbortSignal) { return this.json<Health>('/saude', { signal }); }
  profiles(signal?: AbortSignal) { return this.json<Profile[]>('/perfis', { signal }); }
  createProfile(nome: string, senha: string, signal?: AbortSignal, email = '') { return this.json<Profile & { situacao: AccountState }>('/perfis', { method: 'POST', body: JSON.stringify({ nome, senha, email }), signal }); }
  /** Entrada digitando e-mail ou nome: usada pela rede, onde a lista de perfis não aparece. */
  loginAs(identificador: string, senha: string, signal?: AbortSignal, lembrar = false, aparelho = '') { return this.json<Session>('/sessao', { method: 'POST', body: JSON.stringify({ identificador, senha, lembrar, aparelho }), signal }); }
  adminUsers(signal?: AbortSignal) { return this.json<{ itens: AdminUser[]; tem_codigo: boolean }>('/admin/usuarios', { signal }); }
  adminUpdate(id: number, change: { situacao?: 'ativo' | 'bloqueado'; permissoes?: Partial<Record<GrantableKey, boolean>>; email?: string }) { return this.json<AdminUser>(`/admin/usuarios/${id}`, { method: 'PATCH', body: JSON.stringify(change) }); }
  adminPassword(id: number, nova_senha: string, confirmar_senha: string) { return this.json<void>(`/admin/usuarios/${id}/senha`, { method: 'PUT', body: JSON.stringify({ nova_senha, confirmar_senha }) }); }
  adminRefuse(id: number) { return this.json<void>(`/admin/usuarios/${id}`, { method: 'DELETE' }); }
  sharedSteamKey(signal?: AbortSignal) { return this.json<{ configurada: boolean }>('/admin/steam-chave', { signal }); }
  saveSharedSteamKey(api_key: string) { return this.json<{ configurada: boolean; aviso: string }>('/admin/steam-chave', { method: 'PUT', body: JSON.stringify({ api_key }) }); }
  removeSharedSteamKey() { return this.json<void>('/admin/steam-chave', { method: 'DELETE' }); }
  startSteamLogin() { return this.json<{ url: string }>('/trofeus/steam/entrar', { method: 'POST' }); }
  adminRecoveryCode(senha_atual: string) { return this.json<{ codigo: string }>('/admin/codigo-recuperacao', { method: 'POST', body: JSON.stringify({ senha_atual }) }); }
  login(perfil_id: number, senha: string, signal?: AbortSignal, lembrar = false, aparelho = '') { return this.json<Session>('/sessao', { method: 'POST', body: JSON.stringify({ perfil_id, senha, lembrar, aparelho }), signal }); }
  /** "Esqueci a senha": aceito só a partir deste computador; desconecta sessões e aparelhos lembrados do perfil. */
  resetPassword(perfil_id: number, nova_senha: string, confirmar_senha: string, signal?: AbortSignal, codigo = '') { return this.json<void>(`/perfis/${perfil_id}/redefinir-senha`, { method: 'PUT', body: JSON.stringify({ nova_senha, confirmar_senha, codigo }), signal }); }
  deviceLogin(token: string, signal?: AbortSignal) { return this.json<Session>('/sessao/aparelho', { method: 'POST', body: JSON.stringify({ token }), signal }); }
  devices(signal?: AbortSignal) { return this.json<RememberedDeviceInfo[]>('/conta/aparelhos', { signal }); }
  forgetDevice(id: number) { return this.json<void>(`/conta/aparelhos/${id}`, { method: 'DELETE' }); }
  forgetDevices() { return this.json<void>('/conta/aparelhos', { method: 'DELETE' }); }
  logout() { return this.json<void>('/sessao', { method: 'DELETE' }); }
  summary(signal?: AbortSignal) { return this.json<Summary>('/resumo', { signal }); }
  suggestion(tempo: SuggestionTime = 'qualquer', exceto: number | null = null) { return this.json<Suggestion>(`/sugestao?${new URLSearchParams(exceto ? { tempo, exceto: String(exceto) } : { tempo })}`); }
  games(params: { busca?: string; genero?: string; favorito?: boolean; colecao_id?: number; pagina?: number; limite?: number; ordenacao?: GameSort; situacao?: string; plataforma?: string } = {}, signal?: AbortSignal) {
    const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]));
    return this.json<{ itens: Game[]; total: number; pagina: number; limite: number }>(`/jogos?${query}`, { signal });
  }
  highlights(signal?: AbortSignal) { return this.json<Game[]>('/destaques', { signal }); }
  game(id: number) { return this.json<GameDetails>(`/jogos/${id}`); }
  createGame(input: Pick<GameInput, 'nome'> & Partial<GameInput>) { return this.json<GameDetails>('/jogos', { method: 'POST', body: JSON.stringify(input) }); }
  patchGame(id: number, patch: Partial<GameInput>) { return this.json<GameDetails>(`/jogos/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }); }
  deleteGame(id: number) { return this.json<void>(`/jogos/${id}`, { method: 'DELETE' }); }
  collections() { return this.json<Collection[]>('/colecoes'); }
  createCollection(nome: string, capa_id: string | null = null) { return this.json<Pick<Collection, 'id' | 'nome' | 'capa_id'>>('/colecoes', { method: 'POST', body: JSON.stringify({ nome, capa_id }) }); }
  updateCollection(id: number, nome: string, capa_id: string | null) { return this.json<Pick<Collection, 'id' | 'nome' | 'capa_id'>>(`/colecoes/${id}`, { method: 'PUT', body: JSON.stringify({ nome, capa_id }) }); }
  deleteCollection(id: number) { return this.json<void>(`/colecoes/${id}`, { method: 'DELETE' }); }
  uploadImage(file: Blob, tipo: 'capa' | 'avatar' | 'colecao', crop?: { x: number; y: number; width: number; height: number }) {
    const query = new URLSearchParams({ tipo });
    if (crop) Object.entries({ x: crop.x, y: crop.y, largura: crop.width, altura: crop.height }).forEach(([k, v]) => query.set(k, String(v)));
    return this.json<ImageResult>(`/imagens?${query}`, { method: 'POST', body: file });
  }
  updateStatus(signal?: AbortSignal) { return this.json<UpdateStatus>('/atualizacao', { signal }); }
  updateCheck() { return this.json<UpdateManifest>('/atualizacao/verificar', { method: 'POST' }); }
  updatePrepare() { return this.json<UpdateManifest & { pasta: string }>('/atualizacao/preparar', { method: 'POST' }); }
  updateApply() { return this.json<{ aplicando: string; fechando: boolean }>('/atualizacao/aplicar', { method: 'POST' }); }
  updateRollback() { return this.json<{ revertendo: boolean; fechando: boolean }>('/atualizacao/reverter', { method: 'POST' }); }
  backups(signal?: AbortSignal) { return this.json<{ pasta: string; itens: BackupInfo[] }>('/manutencao/backups', { signal }); }
  createBackup() { return this.json<BackupInfo>('/manutencao/backups', { method: 'POST' }); }
  async downloadBackup(nome: string) { return (await this.response(`/manutencao/backups/${encodeURIComponent(nome)}`)).blob(); }
  deleteBackup(nome: string) { return this.json<void>(`/manutencao/backups/${encodeURIComponent(nome)}`, { method: 'DELETE' }); }
  restoreBackup(nome: string) { return this.json<{ restaurado: string; backup_seguranca: string; contagens: Record<string, number> | null }>(`/manutencao/backups/${encodeURIComponent(nome)}/restaurar`, { method: 'POST' }); }
  integrity(signal?: AbortSignal) { return this.json<IntegrityReport>('/manutencao/integridade', { signal }); }
  orphans(signal?: AbortSignal) { return this.json<OrphanReport>('/manutencao/orfas', { signal }); }
  cleanOrphans() { return this.json<{ registros_removidos: number; arquivos_removidos: number; bytes_liberados: number; backup_seguranca: string }>('/manutencao/orfas/limpar', { method: 'POST' }); }
  searchCovers(nome: string, fonte: CoverSource | 'todas' = 'todas', signal?: AbortSignal, plataforma: PlatformFamily = 'todas') {
    return this.json<CoverSearch>(`/capas/busca?${new URLSearchParams({ nome, fonte, plataforma })}`, { signal });
  }
  coverSources(signal?: AbortSignal) { return this.json<{ igdb_configurada: boolean; arquivo_igdb: string }>('/capas/fontes', { signal }); }
  /** Ordem manual da biblioteca: os ids informados vão para o início, na sequência dada; atômico no serviço. */
  reorderGames(ids: number[]) { return this.json<{ total: number }>('/jogos/ordem', { method: 'PUT', body: JSON.stringify({ ids }) }); }
  avatarGallery(signal?: AbortSignal) { return this.json<AvatarSlot[]>('/conta/avatares', { signal }); }
  avatarGameArt(categoria: AvatarCategory, busca = '', pagina = 1, signal?: AbortSignal) {
    return this.json<AvatarArtPage>(`/avatares/jogos?${new URLSearchParams({ categoria, busca, pagina: String(pagina) })}`, { signal });
  }
  setAvatarSlot(posicao: number, imagem_id: string) { return this.json<AvatarSlot[]>(`/conta/avatares/${posicao}`, { method: 'PUT', body: JSON.stringify({ imagem_id }) }); }
  removeAvatarSlot(posicao: number) { return this.json<AvatarSlot[]>(`/conta/avatares/${posicao}`, { method: 'DELETE' }); }
  searchAvatars(termo: string, signal?: AbortSignal) { return this.json<{ itens: CommonsImage[] }>(`/avatares/busca?${new URLSearchParams({ termo })}`, { signal }); }
  preferences(signal?: AbortSignal) { return this.json<Preferences>('/conta/preferencias', { signal }); }
  savePreferences(preferences: Preferences) { return this.json<Preferences>('/conta/preferencias', { method: 'PUT', body: JSON.stringify(preferences) }); }
  /** Escolha de um resultado: ficha e capa do mesmo identificador; nada é gravado no jogo até "Salvar jogo". */
  applyCandidate(fonte: CoverSource, id: string, jogo_id: number | null = null, signal?: AbortSignal) {
    return this.json<ApplyResult>('/capas/aplicar', { method: 'POST', body: JSON.stringify(jogo_id ? { fonte, id, jogo_id } : { fonte, id }), signal });
  }
  async coverPreview(url: string, signal?: AbortSignal) { return (await this.response(`/capas/previa?${new URLSearchParams({ url })}`, { signal })).blob(); }
  downloadCover(url: string, tipo: 'capa' | 'avatar' | 'colecao' = 'capa') { return this.json<ImageResult>('/imagens/url', { method: 'POST', body: JSON.stringify({ url, tipo }) }); }
  async image(id: string, miniatura = true, signal?: AbortSignal) { return (await this.response(`/imagens/${id}?miniatura=${miniatura}`, { signal })).blob(); }
  networkAccess(signal?: AbortSignal) { return this.json<NetworkAccess>('/acesso-rede', { signal }); }
  setNetworkAccess(ativo: boolean, porta?: number) { return this.json<NetworkAccess>('/acesso-rede', { method: 'PUT', body: JSON.stringify(porta ? { ativo, porta } : { ativo }) }); }
  trophySources(signal?: AbortSignal) { return this.json<TrophySources>('/trofeus/fontes', { signal }); }
  /** Vincula uma fonte oficial de troféus; aceito só neste computador. A chave vai para um arquivo local e nunca volta. */
  linkTrophySource(fonte: TrophySource, api_key: string, identificacao: string) { return this.json<TrophySourceStatus & { aviso: string }>(`/trofeus/fontes/${fonte}`, { method: 'PUT', body: JSON.stringify({ api_key, identificacao }) }); }
  unlinkTrophySource(fonte: TrophySource) { return this.json<void>(`/trofeus/fontes/${fonte}`, { method: 'DELETE' }); }
  trophyGames(fonte: TrophySource, modo: 'recentes' | 'possuidos' | 'todos' = 'recentes', signal?: AbortSignal) { return this.json<{ modo: string; itens: TrophyGameItem[] }>(`/trofeus/${fonte}/jogos?${new URLSearchParams({ modo })}`, { signal }); }
  importTrophyGames(fonte: TrophySource, ids: string[], modo: 'recentes' | 'possuidos' | 'todos' = 'recentes', colecao_id: number | null = null) {
    return this.json<TrophyImportResult>(`/trofeus/${fonte}/importar`, { method: 'POST', body: JSON.stringify(colecao_id ? { ids, modo, colecao_id } : { ids, modo }) });
  }
  /** Capas em lote pela Steam para os jogos sem capa e sem fonte; só nomes idênticos recebem capa (até 40 por chamada). */
  completeCovers() { return this.json<CoverCompletion>('/capas/completar', { method: 'POST' }); }
  trophyOverview(signal?: AbortSignal) { return this.json<TrophyOverview>('/trofeus/resumo', { signal }); }
  videoKeyStatus() { return this.json<{ configurada: boolean }>('/videos/chave'); }
  searchVideos(jogo_id: number, texto: string) { return this.json<{ itens: VideoResult[] }>('/videos/buscar', { method: 'POST', body: JSON.stringify({ jogo_id, texto }) }); }
  videoInfo(tipo: 'video' | 'playlist', id: string, signal?: AbortSignal) { return this.json<VideoInfo>(`/videos/info?${new URLSearchParams({ tipo, id })}`, { signal }); }
  youtubeKey(signal?: AbortSignal) { return this.json<{ configurada: boolean }>('/admin/youtube-chave', { signal }); }
  saveYoutubeKey(api_key: string) { return this.json<{ configurada: boolean; aviso: string }>('/admin/youtube-chave', { method: 'PUT', body: JSON.stringify({ api_key }) }); }
  removeYoutubeKey() { return this.json<void>('/admin/youtube-chave', { method: 'DELETE' }); }
  guide(id: number) { return this.json<StoredGuide>(`/jogos/${id}/guia`); }
  saveGuide(id: number, versao: number, guia: Guide) { return this.json<StoredGuide>(`/jogos/${id}/guia`, { method: 'PUT', body: JSON.stringify({ versao, guia }) }); }
  gameAchievements(id: number, signal?: AbortSignal) { return this.json<GameAchievements>(`/trofeus/jogo/${id}`, { signal }); }
  trophyRanking(lado: TrophySide, signal?: AbortSignal) { return this.json<TrophyRanking>(`/trofeus/ranking?lado=${lado}`, { signal }); }
  savePsnTotals(totals: TrophyCounts) { return this.json<LevelCard>('/trofeus/psn', { method: 'PUT', body: JSON.stringify(totals) }); }
  async rankingAvatar(id: number, signal?: AbortSignal) { return (await this.response(`/trofeus/ranking/${id}/avatar`, { signal })).blob(); }
  syncTrophies(jogo_id: number | null = null) { return this.json<TrophySyncResult>('/trofeus/sincronizar', { method: 'POST', body: JSON.stringify(jogo_id ? { jogo_id } : {}) }); }
  avatar(imagem_id: string | null) { return this.json<{ avatar_id: string | null }>('/conta/avatar', { method: 'PUT', body: JSON.stringify({ imagem_id }) }); }
  account(signal?: AbortSignal) { return this.json<OwnAccount>('/conta', { signal }); }
  /** Nome de entrada e e-mail da própria pessoa; senha errada responde 403, então a sessão continua. */
  changeEntry(senha_atual: string, nome: string, email: string) { return this.json<OwnAccount>('/conta/entrada', { method: 'PUT', body: JSON.stringify({ senha_atual, nome, email }) }); }
  password(senha_atual: string, nova_senha: string, confirmar_senha: string) { return this.json<void>('/conta/senha', { method: 'PUT', body: JSON.stringify({ senha_atual, nova_senha, confirmar_senha }) }); }
}
