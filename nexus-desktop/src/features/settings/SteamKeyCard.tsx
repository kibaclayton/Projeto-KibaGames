import { useEffect, useState, type FormEvent } from 'react';
import { ExternalLink, KeyRound } from 'lucide-react';
import { Button } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';

/** Só para o administrador, no computador: uma chave da Steam para todos os perfis. Ela nunca volta para a tela. */
export function SteamKeyCard({ onChanged }: { onChanged: () => void }) {
  const { api } = useBackend();
  const [saved, setSaved] = useState<boolean | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api.sharedSteamKey(controller.signal).then(result => { if (!controller.signal.aborted) setSaved(result.configurada); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível consultar a chave da Steam.'); });
    return () => controller.abort();
  }, [api]);

  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNote('');
    try {
      const result = await api.saveSharedSteamKey(key);
      setKey(''); setSaved(true); setReplacing(false); setNote(result.aviso ? `Chave guardada, com aviso: ${result.aviso}` : 'Chave guardada neste computador.'); onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível guardar a chave.'); }
    finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true); setError(''); setNote('');
    try { await api.removeSharedSteamKey(); setSaved(false); setConfirmRemove(false); setNote('Chave apagada deste computador.'); onChanged(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível apagar a chave.'); }
    finally { setBusy(false); }
  }

  return <section className="trophy-panel" aria-labelledby="steam-key-title">
    <div className="section-heading"><h3 id="steam-key-title"><KeyRound size={17} /> Chave da Steam para todos</h3><span className={`service-status ${saved ? 'online' : ''}`}>{saved === null ? 'Consultando…' : saved ? 'Guardada' : 'Sem chave'}</span></div>
    <p className="muted">Com uma chave sua guardada aqui, cada pessoa só toca em <strong>Entrar pela Steam</strong> no próprio perfil e vê os troféus da própria conta. Ninguém vê a chave. Ela é ligada à sua conta Steam, então libere o Nexus só para quem você conhece.</p>
    {error && <p role="alert" className="form-error">{error}</p>}
    {note && <p role="status" className="muted trophy-result">{note}</p>}
    {(saved === false || replacing) && <form onSubmit={save} className="trophy-form">
      <div><label htmlFor="steam-shared-key" className="field-label">Chave Web API da Steam</label><input id="steam-shared-key" className="input" type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} required minLength={32} maxLength={80} /></div>
      <Button type="submit" variant="primary" disabled={busy || !key}>{busy ? 'Conferindo…' : 'Guardar chave'}</Button>
      {replacing && <Button onClick={() => { setReplacing(false); setKey(''); }}>Cancelar</Button>}
      <p className="muted trophy-help">Gere ou troque a chave na sua conta Steam. <a href="https://steamcommunity.com/dev/apikey" target="_blank" rel="noreferrer noopener">Abrir página da chave <ExternalLink size={12} /></a>. Não envie a chave para ninguém nem mostre em captura de tela.</p>
    </form>}
    {saved && !replacing && !confirmRemove && <div className="trophy-actions"><Button onClick={() => setReplacing(true)}>Trocar chave</Button><Button variant="ghost" onClick={() => setConfirmRemove(true)}>Apagar chave</Button></div>}
    {confirmRemove && <div className="confirm-box" role="alert"><p>Apagar a chave? As contas ligadas pela Steam param de sincronizar até você guardar outra. Jogos e troféus já trazidos continuam.</p><Button disabled={busy} onClick={() => void remove()}>Apagar</Button><Button onClick={() => setConfirmRemove(false)}>Manter</Button></div>}
  </section>;
}
