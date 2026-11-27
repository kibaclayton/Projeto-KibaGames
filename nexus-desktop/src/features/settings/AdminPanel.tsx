import { useEffect, useState, type FormEvent } from 'react';
import { Check, KeyRound, Lock, ShieldCheck, Unlock, X } from 'lucide-react';
import { AvatarImage } from '../../components/AvatarImage';
import { Button, Panel } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import type { AccountState, AdminUser, GrantableKey } from '../../services/api';

const SWITCHES: [GrantableKey, string, string][] = [
  ['trofeus', 'Troféus', 'Ver o menu Troféus e as conquistas'],
  ['importar', 'Importar', 'Vincular Steam, importar jogos e buscar capas em lote'],
  ['aparencia', 'Aparência', 'Mudar tema, cores e tamanho das capas'],
];
const STATE_LABEL: Record<AccountState, string> = { pendente: 'Aguardando aprovação', ativo: 'Ativo', bloqueado: 'Bloqueado' };

function Person({ user, onChanged, onError }: { user: AdminUser; onChanged: () => void; onError: (message: string) => void }) {
  const { api } = useBackend();
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState(user.email);
  const [resetting, setResetting] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [confirm, setConfirm] = useState<'bloquear' | 'recusar' | null>(null);
  const [note, setNote] = useState('');
  async function run(action: () => Promise<unknown>, done = '') {
    setBusy(true); onError(''); setNote('');
    try { await action(); setConfirm(null); setNote(done); onChanged(); }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Não foi possível concluir.'); }
    finally { setBusy(false); }
  }
  async function changePassword(event: FormEvent) {
    event.preventDefault();
    if (password !== confirmation) { onError('A confirmação da senha não confere.'); return; }
    await run(async () => { await api.adminPassword(user.id, password, confirmation); setResetting(false); setPassword(''); setConfirmation(''); }, 'Senha trocada. A pessoa foi desconectada.');
  }
  const admin = user.papel === 'admin';
  return <li className={`admin-person is-${user.situacao}`}>
    <div className="admin-person-head">
      <AvatarImage profileId={user.id} avatarId={user.avatar_id} name={user.nome} />
      <div><strong>{user.nome}</strong><small>{[user.email || 'sem e-mail', `${user.jogos} jogo${user.jogos === 1 ? '' : 's'}`].join(' · ')}</small></div>
      <span className={`service-status ${user.situacao === 'ativo' ? 'online' : ''}`}>{admin ? 'Administrador' : STATE_LABEL[user.situacao]}</span>
    </div>
    {note && <p role="status" className="muted">{note}</p>}
    {admin ? <p className="muted">Sua conta vê tudo e não pode ser bloqueada nem limitada. O seu nome e o seu e-mail você muda na aba Perfil.</p> : <>
      {user.situacao === 'pendente' ? <div className="control-row">
        <Button variant="primary" disabled={busy} onClick={() => void run(() => api.adminUpdate(user.id, { situacao: 'ativo' }), 'Cadastro aprovado.')}><Check size={16} /> Aprovar</Button>
        <Button disabled={busy} onClick={() => setConfirm('recusar')}><X size={16} /> Recusar</Button>
      </div> : <>
        <fieldset className="admin-switches" disabled={busy}><legend>O que esta pessoa vê</legend>
          {SWITCHES.map(([key, label, help]) => <label key={key}><input type="checkbox" checked={user.permissoes[key]} onChange={e => void run(() => api.adminUpdate(user.id, { permissoes: { [key]: e.target.checked } }))} /><span><strong>{label}</strong><small>{help}</small></span></label>)}
          <label className="is-locked"><input type="checkbox" checked={false} disabled readOnly /><span><strong>Celular, backup e atualização</strong><small><Lock size={11} /> Só o administrador: um backup guarda os dados de todos.</small></span></label>
        </fieldset>
        <div className="admin-email"><label htmlFor={`email-${user.id}`} className="field-label">E-mail</label><div className="url-field"><input id={`email-${user.id}`} className="input" type="email" maxLength={120} value={email} onChange={e => setEmail(e.target.value)} /><Button disabled={busy || email.trim().toLowerCase() === user.email} onClick={() => void run(() => api.adminUpdate(user.id, { email }), 'E-mail guardado.')}>Guardar</Button></div></div>
        <div className="control-row">
          {user.situacao === 'bloqueado' ? <Button disabled={busy} onClick={() => void run(() => api.adminUpdate(user.id, { situacao: 'ativo' }), 'Acesso liberado.')}><Unlock size={16} /> Desbloquear</Button>
            : <Button disabled={busy} onClick={() => setConfirm('bloquear')}><Lock size={16} /> Bloquear</Button>}
          <Button disabled={busy} onClick={() => setResetting(open => !open)}><KeyRound size={16} /> Trocar a senha</Button>
        </div>
        {resetting && <form onSubmit={changePassword} className="trophy-form">
          <div><label className="field-label" htmlFor={`new-${user.id}`}>Senha nova</label><input id={`new-${user.id}`} className="input" type="password" autoComplete="new-password" minLength={10} required value={password} onChange={e => setPassword(e.target.value)} /></div>
          <div><label className="field-label" htmlFor={`again-${user.id}`}>Confirmar</label><input id={`again-${user.id}`} className="input" type="password" autoComplete="new-password" minLength={10} required value={confirmation} onChange={e => setConfirmation(e.target.value)} /></div>
          <Button type="submit" variant="primary" disabled={busy}>Trocar</Button>
        </form>}
      </>}
      {confirm && <div className="confirm-box" role="alert"><p>{confirm === 'bloquear' ? `Bloquear ${user.nome}? A pessoa é desconectada agora e não entra até você desbloquear. Os jogos dela são mantidos.` : `Recusar o cadastro de ${user.nome}? O pedido é apagado.`}</p>
        <Button disabled={busy} onClick={() => void run(() => confirm === 'bloquear' ? api.adminUpdate(user.id, { situacao: 'bloqueado' }) : api.adminRefuse(user.id))}>{confirm === 'bloquear' ? 'Bloquear' : 'Recusar'}</Button><Button onClick={() => setConfirm(null)}>Cancelar</Button></div>}
    </>}
  </li>;
}

/** Painel do administrador: aprovar cadastros, escolher o que cada pessoa vê, bloquear e trocar senhas. */
export function AdminPanel() {
  const { api } = useBackend();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [hasCode, setHasCode] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api.adminUsers(controller.signal).then(result => { if (!controller.signal.aborted) { setUsers(result.itens); setHasCode(result.tem_codigo); } })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível listar as pessoas.'); });
    return () => controller.abort();
  }, [api, revision]);
  async function generate(event: FormEvent) {
    event.preventDefault(); setError('');
    try { const result = await api.adminRecoveryCode(password); setCode(result.codigo); setPassword(''); setHasCode(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível gerar o código.'); }
  }
  const waiting = users?.filter(user => user.situacao === 'pendente').length ?? 0;
  return <div className="admin-panel">
    {error && <p role="alert" className="form-error">{error}</p>}
    <p className="muted">{waiting ? `${waiting} cadastro${waiting === 1 ? ' aguarda' : 's aguardam'} a sua aprovação.` : 'Nenhum cadastro aguardando aprovação.'} Novas pessoas se cadastram na tela de entrada, neste computador ou pelo celular no mesmo Wi-Fi.</p>
    {users === null ? <p role="status">Carregando…</p> : <ul className="admin-list">{users.map(user => <Person key={`${user.id}:${user.email}:${user.situacao}`} user={user} onChanged={() => setRevision(n => n + 1)} onError={setError} />)}</ul>}
    <Panel className="admin-recovery">
      <h3><ShieldCheck size={17} /> Proteger a sua senha de administrador</h3>
      <p className="muted">{hasCode ? 'Há um código de recuperação ativo: sem ele ninguém redefine a sua senha pelo "Esqueci a senha". Gerar outro invalida o anterior.' : 'Sem um código, qualquer pessoa neste computador pode redefinir a sua senha pelo "Esqueci a senha". Gere um código e guarde fora do computador.'}</p>
      {code ? <div role="status"><p>Anote agora. Ele não será mostrado de novo:</p><p className="recovery-code">{code}</p><Button onClick={() => setCode('')}>Já anotei</Button></div>
        : <form onSubmit={generate} className="url-field"><input className="input" type="password" autoComplete="current-password" aria-label="Sua senha atual" placeholder="Sua senha atual" required value={password} onChange={e => setPassword(e.target.value)} /><Button type="submit" variant="primary" disabled={!password}>Gerar código</Button></form>}
    </Panel>
  </div>;
}
