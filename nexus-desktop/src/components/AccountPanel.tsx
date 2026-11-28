import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Smartphone } from 'lucide-react';
import type { RememberedDeviceInfo } from '../services/api';
import { useBackend } from '../services/BackendProvider';
import { loadDevice } from '../services/device';
import { validatePasswordChange } from '../features/account/model';
import { ProfileAvatars } from '../features/account/ProfileAvatars';
import { Button } from './ui';

function formatMoment(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Estúdio de avatares, aparelhos lembrados e senha da conta. */
export function AccountPanel() {
  const { session, api, expire, forgetThisDevice } = useBackend();
  const [devices, setDevices] = useState<RememberedDeviceInfo[] | null>(null);
  const [devicesError, setDevicesError] = useState('');
  const [devicesBusy, setDevicesBusy] = useState(false);
  const [devicesRefresh, setDevicesRefresh] = useState(0);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const thisDevice = loadDevice();
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    api.devices(controller.signal).then(list => { if (!controller.signal.aborted) { setDevices(list); setDevicesError(''); } })
      .catch(cause => { if (!controller.signal.aborted) setDevicesError(cause instanceof Error ? cause.message : 'Não foi possível listar os aparelhos.'); });
    return () => controller.abort();
  }, [api, session, devicesRefresh]);
  if (!session) return null;

  async function forget(id: number | 'todos') {
    setDevicesBusy(true); setDevicesError('');
    try {
      if (id === 'todos') await api.forgetDevices(); else await api.forgetDevice(id);
      if (id === 'todos' || id === thisDevice?.id) forgetThisDevice();
      setDevicesRefresh(n => n + 1);
    } catch (cause) { setDevicesError(cause instanceof Error ? cause.message : 'Não foi possível esquecer o aparelho.'); }
    finally { setDevicesBusy(false); }
  }
  async function changePassword(event: FormEvent) {
    event.preventDefault();
    const problem = validatePasswordChange(current, next, confirmation);
    if (problem) { setPasswordError(problem); return; }
    setPasswordBusy(true); setPasswordError('');
    try {
      await api.password(current, next, confirmation);
      forgetThisDevice();
      expire('Senha alterada. Entre novamente com a nova senha.');
    } catch (cause) { setPasswordError(cause instanceof Error ? cause.message : 'Não foi possível alterar a senha.'); }
    finally { setPasswordBusy(false); setCurrent(''); setNext(''); setConfirmation(''); }
  }

  return <section className="account-panel" aria-label="Configurações da conta">
    <ProfileAvatars />
    <div className="section-heading password-heading"><h3><Smartphone size={17} /> Aparelhos lembrados</h3>{devices && devices.length > 1 && <Button variant="ghost" disabled={devicesBusy} onClick={() => void forget('todos')}>Esquecer todos</Button>}</div>
    <p className="muted">Aparelhos que entram sem senha. Cada um guarda uma credencial própria, trocada a cada uso e válida por 90 dias sem uso; trocar a senha esquece todos.</p>
    {devicesError && <p role="alert" className="form-error">{devicesError}</p>}
    {devices && devices.length === 0 && <p className="muted">Nenhum aparelho lembrado. Marque "Lembrar neste aparelho" ao entrar.</p>}
    {devices && devices.length > 0 && <ul className="device-list">{devices.map(device => <li key={device.id}>
      <span><strong>{device.nome}</strong>{thisDevice?.id === device.id && <em> · este aparelho</em>}<small>Último uso {formatMoment(device.ultimo_uso)} · lembrado desde {formatMoment(device.criado)}</small></span>
      <Button disabled={devicesBusy} onClick={() => void forget(device.id)}>Esquecer</Button>
    </li>)}</ul>}
    <div className="section-heading password-heading"><h3><KeyRound size={17} /> Alterar senha</h3></div>
    <form onSubmit={changePassword} className="password-form">
      {passwordError && <p role="alert" className="form-error">{passwordError}</p>}
      <fieldset disabled={passwordBusy}>
        <label className="field-label" htmlFor="password-current">Senha atual</label>
        <input id="password-current" className="input" type="password" autoComplete="current-password" value={current} onChange={event => setCurrent(event.target.value)} required maxLength={256} />
        <div className="field-pair">
          <div><label className="field-label" htmlFor="password-next">Nova senha</label><input id="password-next" className="input" type="password" autoComplete="new-password" value={next} onChange={event => setNext(event.target.value)} required minLength={8} maxLength={256} aria-describedby="password-hint" /></div>
          <div><label className="field-label" htmlFor="password-confirm">Confirmar nova senha</label><input id="password-confirm" className="input" type="password" autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} required minLength={8} maxLength={256} /></div>
        </div>
        <p id="password-hint" className="muted">Mínimo de 8 caracteres. Depois da troca, todos os aparelhos conectados ou lembrados precisam entrar de novo com a nova senha.</p>
        <div className="control-row"><Button type="submit" variant="primary" disabled={passwordBusy || !current || !next || !confirmation}>{passwordBusy ? 'Alterando…' : 'Alterar senha'}</Button></div>
      </fieldset>
    </form>
  </section>;
}
