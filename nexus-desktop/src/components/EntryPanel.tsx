import { useEffect, useState, type FormEvent } from 'react';
import { LogIn } from 'lucide-react';
import type { OwnAccount } from '../services/api';
import { useBackend } from '../services/BackendProvider';
import { entryOptions, validateEntryChange } from '../features/account/model';
import { Button } from './ui';

/** Com o que a pessoa entra de outro aparelho, e a troca do próprio nome e e-mail, confirmada com a senha atual. */
export function EntryPanel() {
  const { session, api, updateProfile } = useBackend();
  const token = session?.token;
  const [saved, setSaved] = useState<OwnAccount | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setSaved(null); setPassword(''); setError(''); setMessage(''); setLoadError('');
    if (!token) return;
    const controller = new AbortController();
    api.account(controller.signal).then(account => { if (!controller.signal.aborted) { setSaved(account); setName(account.nome); setEmail(account.email); } })
      .catch(cause => { if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : 'Não foi possível ler a sua conta.'); });
    return () => controller.abort();
  }, [api, token]);
  if (!session) return null;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!saved) return;
    setMessage('');
    const problem = validateEntryChange(saved, name, email, password);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try {
      const account = await api.changeEntry(password, name.trim(), email.trim());
      setSaved(account); setName(account.nome); setEmail(account.email); setPassword('');
      updateProfile({ nome: account.nome });
      setMessage('Salvo. Use o que aparece no quadro acima para entrar.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.'); }
    finally { setBusy(false); }
  }

  const options = saved ? entryOptions(saved) : [];
  return <section className="account-panel entry-panel" aria-labelledby="entry-title">
    <div className="section-heading"><h3 id="entry-title"><LogIn size={17} /> Como você entra</h3></div>
    {loadError && <p role="alert" className="form-error">{loadError}</p>}
    {!saved && !loadError && <p role="status" className="muted">Carregando…</p>}
    {saved && <>
      <div className="entry-hint">
        <p>Para entrar pelo celular, digite:</p>
        <p className="entry-values">{options.map((value, index) => <span key={value}>{index > 0 && <em>ou</em>}<strong>{value}</strong></span>)}</p>
        <p className="muted">E a mesma senha deste perfil. Maiúsculas e acentos no nome não fazem diferença.</p>
      </div>
      <form onSubmit={save} className="password-form" noValidate>
        <fieldset disabled={busy}>
          <label className="field-label" htmlFor="entry-name">Nome ou apelido para entrar</label>
          <input id="entry-name" className="input" value={name} onChange={event => setName(event.target.value)} required maxLength={60} autoComplete="username" aria-describedby="entry-name-hint" />
          <p id="entry-name-hint" className="muted">É também o nome que aparece no seu perfil. Jogos, fotos e troféus continuam os mesmos.</p>
          <label className="field-label" htmlFor="entry-email">E-mail (opcional)</label>
          <input id="entry-email" className="input" type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={120} autoComplete="email" />
          <label className="field-label" htmlFor="entry-password">Senha atual, para confirmar</label>
          <input id="entry-password" className="input" type="password" value={password} onChange={event => setPassword(event.target.value)} required maxLength={256} autoComplete="current-password" />
          {error && <p role="alert" className="form-error">{error}</p>}
          {message && <p role="status" className="form-success">{message}</p>}
          <div className="control-row"><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar nome e e-mail'}</Button></div>
        </fieldset>
      </form>
    </>}
  </section>;
}
