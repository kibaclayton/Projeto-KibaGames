import { useState } from 'react';
import { Download, HardDrive, Images, Palette, RotateCcw, Smartphone, UserRound, Users } from 'lucide-react';
import { AdminPanel } from './AdminPanel';
import { SteamKeyCard } from './SteamKeyCard';
import { YoutubeKeyCard } from './YoutubeKeyCard';
import { AccountPanel } from '../../components/AccountPanel';
import { BackendPanel } from '../../components/BackendPanel';
import { EntryPanel } from '../../components/EntryPanel';
import { MaintenancePanel } from '../../components/MaintenancePanel';
import { NetworkPanel } from '../../components/NetworkPanel';
import { TrophyPanel } from '../../components/TrophyPanel';
import { UpdatePanel } from '../../components/UpdatePanel';
import { Button, Panel } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import { ON_THIS_COMPUTER, type CoverCompletion, type Preferences } from '../../services/api';
import { DEFAULT_PREFERENCES } from '../../theme/ThemeProvider';

export const SETTINGS_TABS = [
  { id: 'perfil', label: 'Perfil', icon: UserRound },
  { id: 'pessoas', label: 'Pessoas', icon: Users },
  { id: 'importar', label: 'Importar e troféus', icon: Download },
  { id: 'visual', label: 'Aparência', icon: Palette },
  { id: 'celular', label: 'Celular', icon: Smartphone },
  { id: 'dados', label: 'Backup e atualização', icon: HardDrive },
] as const;
export type SettingsTab = typeof SETTINGS_TABS[number]['id'];

export interface VisualProps { preferences: Preferences; onChange: (next: Preferences) => void; perProfile: boolean; saveError: string }

/** Ajustes: tudo que antes ficava num único pop-up, agora separado por assunto, um de cada vez. */
export function SettingsView({ tab, onTab, visual, onLibraryChanged }: { tab: SettingsTab; onTab: (tab: SettingsTab) => void; visual: VisualProps; onLibraryChanged: () => void }) {
  const { session, summary } = useBackend();
  // Guardar ou apagar a chave da Steam muda o que o painel de troféus oferece: ele é recarregado.
  const [keyEpoch, setKeyEpoch] = useState(0);
  // Sem login só existe o Perfil (escolher ou cadastrar). Com login, cada aba depende do que o administrador liberou;
  // o serviço aplica as mesmas regras em todas as rotas, então esconder aqui é só a parte visível.
  const access = session ? summary?.acesso : undefined;
  const allowed: Record<SettingsTab, boolean> = {
    perfil: true,
    pessoas: access?.papel === 'admin' && ON_THIS_COMPUTER,
    importar: Boolean(access?.permissoes.importar),
    visual: Boolean(access?.permissoes.aparencia),
    celular: Boolean(access?.permissoes.celular),
    dados: Boolean(access?.permissoes.dados),
  };
  const tabs = SETTINGS_TABS.filter(item => allowed[item.id]);
  const current: SettingsTab = allowed[tab] ? tab : 'perfil';
  return <div className="settings-view">
    {tabs.length > 1 && <div className="settings-tabs" role="tablist" aria-label="Assuntos dos ajustes">{tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" role="tab" aria-selected={current === id} className={current === id ? 'selected' : ''} onClick={() => onTab(id)}><Icon size={16} /> {label}</button>)}</div>}
    <div className="settings-body" role={tabs.length > 1 ? 'tabpanel' : undefined}>
      {current === 'perfil' && <><BackendPanel /><EntryPanel /><AccountPanel /></>}
      {current === 'pessoas' && <AdminPanel />}
      {current === 'importar' && <>
        {access?.papel === 'admin' && ON_THIS_COMPUTER && <SteamKeyCard onChanged={() => setKeyEpoch(n => n + 1)} />}
        {access?.papel === 'admin' && ON_THIS_COMPUTER && <YoutubeKeyCard />}
        <TrophyPanel key={keyEpoch} onLibraryChanged={onLibraryChanged} /><BulkCovers onLibraryChanged={onLibraryChanged} /></>}
      {current === 'visual' && <Personalize {...visual} />}
      {current === 'celular' && (ON_THIS_COMPUTER ? <NetworkPanel /> : <Panel><p>O acesso pelo celular é ligado e desligado só no computador onde o Nexus está instalado.</p></Panel>)}
      {current === 'dados' && <><MaintenancePanel /><UpdatePanel /></>}
    </div>
  </div>;
}

/** Capas em lote pela Steam, para jogos cadastrados à mão. Só nomes idênticos recebem capa. */
function BulkCovers({ onLibraryChanged }: { onLibraryChanged: () => void }) {
  const { api } = useBackend();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<CoverCompletion | null>(null);
  async function run() {
    setBusy(true); setError(''); setDone(null);
    try { const result = await api.completeCovers(); setDone(result); if (result.atualizados.length) onLibraryChanged(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível buscar as capas.'); }
    finally { setBusy(false); }
  }
  return <section className="trophy-panel" aria-labelledby="bulk-covers-title">
    <div className="section-heading"><h3 id="bulk-covers-title"><Images size={17} /> Capas que faltam</h3></div>
    <p className="muted">Procura na Steam os jogos sem capa e sem fonte, até 40 por vez. Só recebe capa, ficha e total de conquistas quem tem o nome idêntico. Progresso, notas e datas não mudam.</p>
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="trophy-actions"><Button disabled={busy} onClick={() => void run()}><Images size={16} /> {busy ? 'Procurando…' : 'Procurar capas'}</Button></div>
    {done && <p role="status" className="trophy-result">{done.atualizados.length ? `Capas aplicadas: ${done.atualizados.map(g => g.nome).join(', ')}.` : !done.sem_correspondencia.length && !done.falhas.length ? 'Todos os jogos já têm capa ou fonte.' : 'Nenhum jogo recebeu capa nesta rodada.'}{done.sem_correspondencia.length ? ` Sem nome exato (escolha a capa no editor do jogo): ${done.sem_correspondencia.map(g => g.nome).join(', ')}.` : ''}{done.falhas.length ? ` Falhas: ${done.falhas.map(g => g.nome).join(', ')}.` : ''}{done.restantes ? ' Ainda há jogos sem capa; rode de novo.' : ''}</p>}
  </section>;
}

const OPTIONS: { key: keyof Preferences; title: string; help: string; choices: [string, string][] }[] = [
  { key: 'tema', title: 'Tema', help: '', choices: [['escuro', 'Escuro'], ['claro', 'Claro']] },
  { key: 'destaque', title: 'Cor de destaque', help: '', choices: [['roxo', 'Roxo'], ['magenta', 'Magenta'], ['verde', 'Verde'], ['azul', 'Azul']] },
  { key: 'densidade', title: 'Tamanho das capas', help: '', choices: [['confortavel', 'Maiores'], ['compacta', 'Menores, mais por linha']] },
  { key: 'movimento', title: 'Animações', help: 'Se o Windows pedir movimento reduzido, isso vale sempre.', choices: [['padrao', 'Padrão'], ['reduzida', 'Reduzida'], ['desligada', 'Desligada']] },
];
const SWATCH: Record<Preferences['destaque'], string> = { roxo: '#9D00FF', magenta: '#FF007F', verde: '#00E676', azul: '#2F7BFF' };

function Personalize({ preferences, onChange, perProfile, saveError }: VisualProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const isDefault = (Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[]).every(key => preferences[key] === DEFAULT_PREFERENCES[key]);
  return <Panel className="personalize">
    <p className="muted">{perProfile ? 'Guardado no seu perfil.' : 'Sem perfil conectado, vale para este aparelho.'} Muda na hora.</p>
    {saveError && <p role="alert" className="form-error">{saveError}</p>}
    {OPTIONS.map(option => <div key={option.key} className="option-group" role="group" aria-labelledby={`opt-${option.key}`}>
      <h3 id={`opt-${option.key}`}>{option.title}</h3>
      <div className="control-row">{option.choices.map(([value, label]) => <button key={value} type="button" className={`chip ${preferences[option.key] === value ? 'selected' : ''}`} aria-pressed={preferences[option.key] === value} onClick={() => onChange({ ...preferences, [option.key]: value })}>
        {option.key === 'destaque' && <span className="swatch-dot" style={{ backgroundColor: SWATCH[value as Preferences['destaque']] }} aria-hidden="true" />}{label}</button>)}</div>
      {option.help && <p className="muted">{option.help}</p>}
    </div>)}
    <div className="control-row"><Button disabled={isDefault} onClick={() => setConfirmReset(true)}><RotateCcw size={16} /> Restaurar padrões</Button></div>
    {confirmReset && <div className="confirm-box" role="alert"><p>Voltar ao visual original?</p><Button onClick={() => { onChange(DEFAULT_PREFERENCES); setConfirmReset(false); }}>Restaurar</Button><Button onClick={() => setConfirmReset(false)}>Manter como está</Button></div>}
  </Panel>;
}
