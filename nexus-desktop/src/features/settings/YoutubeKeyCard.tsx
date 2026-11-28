import { useEffect, useState, type FormEvent } from 'react';
import { Youtube } from 'lucide-react';
import { Button } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';

/** Só para o administrador, no computador: a chave do YouTube que a busca de vídeos da aba Guia usa. Ela nunca volta para a tela. */
export function YoutubeKeyCard() {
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
    api.youtubeKey(controller.signal).then(result => { if (!controller.signal.aborted) setSaved(result.configurada); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível consultar a chave do YouTube.'); });
    return () => controller.abort();
  }, [api]);
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNote('');
    try { const result = await api.saveYoutubeKey(key); setKey(''); setSaved(true); setReplacing(false); setNote(result.aviso ? `Chave guardada, com aviso: ${result.aviso}` : 'Chave guardada neste computador.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível guardar a chave.'); }
    finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true); setError(''); setNote('');
    try { await api.removeYoutubeKey(); setSaved(false); setConfirmRemove(false); setNote('Chave apagada deste computador.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível apagar a chave.'); }
    finally { setBusy(false); }
  }
  return <section className="trophy-panel" aria-labelledby="youtube-key-title">
    <div className="section-heading"><h3 id="youtube-key-title"><Youtube size={17} /> Vídeos do YouTube na Guia</h3><span className={`service-status ${saved ? 'online' : ''}`}>{saved === null ? 'Consultando…' : saved ? 'Chave guardada' : 'Sem chave'}</span></div>
    <p className="muted">Com uma chave gratuita sua, todos os perfis podem tocar em <strong>Procurar vídeos</strong> na aba Guia. O Google limita as buscas gratuitas a cerca de 100 por dia, somando todos. Colar o link de um vídeo funciona sem chave.</p>
    {error && <p role="alert" className="form-error">{error}</p>}
    {note && <p role="status" className="muted trophy-result">{note}</p>}
    {(saved === false || replacing) && <form onSubmit={save} className="trophy-form">
      <div><label htmlFor="youtube-key" className="field-label">Chave da YouTube Data API v3</label><input id="youtube-key" className="input" type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} required minLength={20} maxLength={100} /></div>
      <Button type="submit" variant="primary" disabled={busy || !key}>{busy ? 'Conferindo…' : 'Guardar chave'}</Button>
      {replacing && <Button onClick={() => { setReplacing(false); setKey(''); }}>Cancelar</Button>}
      <div className="trophy-help muted">
        <p>No <a href="https://console.cloud.google.com/" target="_blank" rel="noreferrer noopener">Google Cloud</a>: 1) crie um projeto; 2) em "APIs e serviços", ative a <strong>YouTube Data API v3</strong>; 3) em "Credenciais", crie uma <strong>chave de API</strong>; 4) em restrições da chave, deixe só a YouTube Data API v3. Não envie a chave para ninguém nem mostre em captura de tela.</p>
      </div>
    </form>}
    {saved && !replacing && !confirmRemove && <div className="trophy-actions"><Button onClick={() => setReplacing(true)}>Trocar chave</Button><Button variant="ghost" onClick={() => setConfirmRemove(true)}>Apagar chave</Button></div>}
    {confirmRemove && <div className="confirm-box" role="alert"><p>Apagar a chave? A busca de vídeos para de funcionar. Os vídeos já guardados nos guias continuam.</p><Button disabled={busy} onClick={() => void remove()}>Apagar</Button><Button onClick={() => setConfirmRemove(false)}>Manter</Button></div>}
  </section>;
}
