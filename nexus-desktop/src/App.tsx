import { useCallback, useEffect, useRef, useState } from 'react';
import { Gamepad2, House, Moon, Plus, Settings2, Sun, Trophy, UserRound } from 'lucide-react';
import { Brand } from './components/Brand';
import { AvatarImage } from './components/AvatarImage';
import { BackendPanel } from './components/BackendPanel';
import { Button, Modal } from './components/ui';
import { HomeView } from './features/home/HomeView';
import { canLeave } from './features/guide/guard';
import { GamePage, type GameTab } from './features/library/GamePage';
import { LibraryView, initialFilters, type LibraryFilters } from './features/library/LibraryView';
import { QuickAdd } from './features/library/QuickAdd';
import { TrophyHub } from './features/library/TrophyHub';
import { SettingsView, type SettingsTab } from './features/settings/SettingsView';
import { useBackend } from './services/BackendProvider';
import type { Preferences } from './services/api';
import { steamReturn } from './services/steamReturn';
import { devicePreferences, useTheme } from './theme/ThemeProvider';

const pages = [
  { id: 'home', label: 'Início', icon: House },
  { id: 'games', label: 'Meus jogos', icon: Gamepad2 },
  { id: 'trophies', label: 'Troféus', icon: Trophy },
  { id: 'settings', label: 'Ajustes', icon: Settings2 },
] as const;
type Page = typeof pages[number]['id'];

/**
 * Preferências visuais: com perfil conectado valem as do perfil (guardadas no serviço); sem sessão vale o padrão do
 * aparelho (localStorage). Trocar de perfil ou sair troca o visual na hora, sem recarregar.
 */
function useVisualPreferences() {
  const { session, api } = useBackend();
  const { preferences, setPreferences } = useTheme();
  const profileId = session?.perfil.id ?? null;
  const lastProfile = useRef<number | null>(null);
  useEffect(() => {
    if (profileId === null) { if (lastProfile.current !== null) setPreferences(devicePreferences(), false); lastProfile.current = null; return; }
    lastProfile.current = profileId;
    const controller = new AbortController();
    api.preferences(controller.signal).then(remote => { if (!controller.signal.aborted) setPreferences(remote, false); }).catch(() => { /* Sem acesso ao serviço, o padrão do aparelho segue valendo. */ });
    return () => controller.abort();
  }, [api, profileId, setPreferences]);
  const [saveError, setSaveError] = useState('');
  const update = (next: Preferences) => {
    setPreferences(next, profileId === null);
    setSaveError('');
    if (profileId !== null) api.savePreferences(next).catch(cause => setSaveError(cause instanceof Error ? cause.message : 'Não foi possível guardar a preferência no perfil.'));
  };
  return { preferences, update, saveError, perProfile: profileId !== null };
}

/**
 * Quatro lugares (Início, Meus jogos, Troféus, Ajustes), um botão de adicionar sempre à vista e a página de um jogo
 * por cima de qualquer um deles. No celular o menu vira uma barra no rodapé.
 */
export function App() {
  // Volta da página da Steam: abre direto em Importar e troféus e diz o que aconteceu.
  const [steamNotice, setSteamNotice] = useState(() => steamReturn(window.location.search));
  const [page, setPage] = useState<Page>(steamNotice ? 'settings' : 'home');
  const [openGame, setOpenGame] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(steamNotice ? 'importar' : 'perfil');
  // O aviso é de uma vez só: sai do endereço para não reaparecer ao recarregar.
  useEffect(() => { if (new URLSearchParams(window.location.search).has('steam')) window.history.replaceState(null, '', window.location.pathname); }, []);
  const [filters, setFilters] = useState<LibraryFilters>(initialFilters);
  // Importações, adições e sincronizações recarregam as telas ao mudar esta chave.
  const [libraryEpoch, setLibraryEpoch] = useState(0);
  const { theme } = useTheme();
  const visual = useVisualPreferences();
  const { session, refreshSummary, summary } = useBackend();
  // O que o administrador liberou para este perfil (o serviço aplica as mesmas regras).
  const access = session ? summary?.acesso.permissoes : undefined;
  const visiblePages = pages.filter(item => item.id !== 'trophies' || !session || access?.trofeus !== false);
  const profile = session?.perfil.id ?? 0;
  const changeFilters = useCallback((change: Partial<LibraryFilters>) => setFilters(current => ({ ...current, ...change })), []);
  // Um jogo abre nos detalhes ou direto na Guia; sair com o guia em edição pede confirmação.
  const [openTab, setOpenTab] = useState<GameTab>('detalhes');
  const openPage = (id: number, tab: GameTab = 'detalhes') => { setOpenTab(tab); setOpenGame(id); };
  const go = (next: Page) => { if (!canLeave()) return; setPage(next); setOpenGame(null); void refreshSummary(); };
  const openSettings = (tab: SettingsTab) => { if (!canLeave()) return; setSettingsTab(tab); setPage('settings'); setOpenGame(null); void refreshSummary(); };
  const toggleTheme = () => visual.update({ ...visual.preferences, tema: visual.preferences.tema === 'claro' ? 'escuro' : 'claro' });
  const login = () => setLoginOpen(true);
  // Entrou pelo pop-up: ele fecha sozinho. Trocou de perfil: nada do perfil anterior continua na tela.
  const lastProfile = useRef(profile);
  useEffect(() => {
    if (lastProfile.current === profile) return;
    lastProfile.current = profile;
    setLoginOpen(false); setOpenGame(null); setAdding(false); setFilters(initialFilters());
  }, [profile]);
  useEffect(() => { window.scrollTo(0, 0); }, [page, openGame]);
  const title = openGame !== null ? 'Jogo' : pages.find(item => item.id === page)!.label;

  return <div className="app-shell">
    <a href="#content" className="skip-link">Ir para o conteúdo</a>
    <aside className="sidebar">
      <div className="sidebar-top"><Brand /></div>
      <div className="sidebar-content">
        <nav aria-label="Navegação principal">{visiblePages.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${page === id && openGame === null ? 'active' : ''}`} aria-current={page === id && openGame === null ? 'page' : undefined} onClick={() => go(id)}><Icon size={20} /><span>{label}</span></button>)}</nav>
        <div className="sidebar-bottom">
          <button className="profile-entry" onClick={() => session ? openSettings('perfil') : login()}>{session ? <AvatarImage profileId={session.perfil.id} avatarId={session.perfil.avatar_id} name={session.perfil.nome} /> : <span className="avatar"><UserRound size={20} /></span>}<span><strong>{session?.perfil.nome ?? 'Entrar no perfil'}</strong><small>{session ? 'Ver meu perfil' : 'Quem vai jogar?'}</small></span></button>
        </div>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar"><h1 className="topbar-title">{title}</h1><div className="header-actions">
        {session && access?.aparencia && <Button variant="ghost" aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'} onClick={toggleTheme}>{theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}</Button>}
        {session && <Button variant="primary" className="add-button" onClick={() => { if (canLeave()) setAdding(true); }}><Plus size={18} /> <span>Adicionar jogo</span></Button>}
      </div></header>
      <main id="content" tabIndex={-1}>
        {steamNotice && <div className="confirm-box" role={steamNotice.ok ? 'status' : 'alert'}><p>{steamNotice.message}{steamNotice.ok && !session && ' Entre no Nexus de novo para continuar.'}</p><Button onClick={() => setSteamNotice(null)}>Entendi</Button></div>}
        {openGame !== null && session ? <GamePage key={`${profile}:${openGame}:${libraryEpoch}`} gameId={openGame} initialTab={openTab} onBack={() => setOpenGame(null)} />
          : page === 'home' ? <HomeView key={`${profile}:${libraryEpoch}`} onOpenGame={openPage} onShelf={shelf => { setFilters({ ...initialFilters(), shelf }); go('games'); }} onAdd={() => setAdding(true)} onImport={() => openSettings('importar')} onLogin={login} />
          : page === 'games' ? <LibraryView key={`${profile}:${libraryEpoch}`} filters={filters} onFilters={changeFilters} onOpenGame={openPage} onOpenGuide={id => openPage(id, 'guia')} onAdd={() => setAdding(true)} onLogin={login} />
          : page === 'trophies' && access?.trofeus !== false ? <TrophyHub key={`${profile}:${libraryEpoch}`} onLogin={login} onOpenSettings={() => openSettings('importar')} onOpenGame={openPage} onOpenGuide={id => openPage(id, 'guia')} />
          : <SettingsView tab={settingsTab} onTab={setSettingsTab} visual={{ preferences: visual.preferences, onChange: visual.update, perProfile: visual.perProfile, saveError: visual.saveError }} onLibraryChanged={() => void refreshSummary()} />}
      </main>
    </div>
    {adding && session && <QuickAdd onClose={() => setAdding(false)} onAdded={(game, open) => { setLibraryEpoch(n => n + 1); void refreshSummary(); if (open) openPage(game.id); }} />}
    <Modal open={loginOpen && !session} onClose={() => setLoginOpen(false)} title="Entrar">{loginOpen && !session && <BackendPanel />}</Modal>
  </div>;
}
