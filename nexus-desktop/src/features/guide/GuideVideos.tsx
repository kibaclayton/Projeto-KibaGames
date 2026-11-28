import { useEffect, useState, type FormEvent } from 'react';
import { ExternalLink, Play, Search, Trash2, Youtube } from 'lucide-react';
import { Button } from '../../components/ui';
import { useBackend } from '../../services/BackendProvider';
import type { VideoInfo, VideoResult } from '../../services/api';
import { addVideo, hasVideo, MAX_VIDEOS, parseYoutubeLink, videoPage, videoPlayer, type Guide, type GuideVideo } from './model';

const KIND = { video: 'Vídeo', playlist: 'Playlist' } as const;

/** Capa pelo proxy do serviço, como as demais prévias do app. */
function Cover({ url }: { url: string | null }) {
  const { api } = useBackend();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    let created: string | undefined;
    api.coverPreview(url, controller.signal).then(blob => { if (!controller.signal.aborted) { created = URL.createObjectURL(blob); setObjectUrl(created); } }).catch(() => { /* fica o ícone */ });
    return () => { controller.abort(); setObjectUrl(null); if (created) URL.revokeObjectURL(created); };
  }, [api, url]);
  return <span className="guide-video-cover">{objectUrl ? <img src={objectUrl} alt="" /> : <Youtube size={26} />}</span>;
}

const Open = ({ video }: { video: Pick<GuideVideo, 'tipo' | 'id'> }) =>
  <a className="guide-link" href={videoPage(video)} target="_blank" rel="noreferrer noopener">Abrir no YouTube <ExternalLink size={14} /></a>;

function SavedVideo({ video, onNote, onRemove }: { video: GuideVideo; onNote: ((nota: string) => void) | null; onRemove: (() => void) | null }) {
  const { api } = useBackend();
  const [info, setInfo] = useState<VideoInfo | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.videoInfo(video.tipo, video.id, controller.signal).then(result => { if (!controller.signal.aborted) setInfo(result); }).catch(() => { /* o cartão continua com o botão de abrir */ });
    return () => controller.abort();
  }, [api, video.tipo, video.id]);
  const title = info?.titulo || `${KIND[video.tipo]} do YouTube`;
  return <li className="guide-video">
    <Cover url={info?.capa ?? null} />
    <div>
      <strong>{title}</strong>
      <p className="muted">{[KIND[video.tipo], info?.canal].filter(Boolean).join(' · ')}</p>
      {onNote ? <label>Minha anotação<input className="input" maxLength={120} value={video.nota} onChange={event => onNote(event.target.value)} /></label>
        : video.nota && <p className="guide-text">{video.nota}</p>}
      <div className="control-row">
        <Button onClick={() => setPlaying(value => !value)}><Play size={15} /> {playing ? 'Fechar vídeo' : 'Assistir aqui'}</Button>
        <Open video={video} />
        {onRemove && <Button variant="ghost" onClick={onRemove}><Trash2 size={15} /> Tirar do guia</Button>}
      </div>
    </div>
    {playing && <iframe className="guide-player" src={videoPlayer(video)} title={title} allow="encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" />}
  </li>;
}

/** Busca no YouTube pelo nome do jogo. Só consulta quando a pessoa toca no botão; nada entra no guia sem ela escolher. */
function VideoSearch({ gameId, gameName, guide, onAdd }: { gameId: number; gameName: string; guide: Guide; onAdd: (video: Pick<GuideVideo, 'tipo' | 'id'>) => void }) {
  const { api } = useBackend();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [text, setText] = useState(() => `${gameName} guia troféus platina`.slice(0, 100));
  const [results, setResults] = useState<VideoResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api.videoKeyStatus().then(status => { if (active) setAvailable(status.configurada); }).catch(() => { if (active) setAvailable(false); });
    return () => { active = false; };
  }, [api]);
  async function run(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { setResults((await api.searchVideos(gameId, text)).itens); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível procurar vídeos.'); setResults(null); }
    finally { setBusy(false); }
  }
  if (available === null) return null;
  if (!available) return <p className="muted">Para procurar vídeos daqui, o administrador precisa guardar a chave do YouTube em Ajustes → Importar e troféus. Sem ela, dá para colar o link em "Editar guia".</p>;
  const full = guide.videos.length >= MAX_VIDEOS;
  return <div className="guide-video-search">
    <form onSubmit={run} className="control-row">
      <input className="input" aria-label="O que procurar no YouTube" maxLength={100} value={text} onChange={event => setText(event.target.value)} />
      <Button type="submit" disabled={busy || !text.trim()}><Search size={16} /> {busy ? 'Procurando…' : 'Procurar vídeos'}</Button>
    </form>
    {error && <p role="alert" className="form-error">{error}</p>}
    {results && <>
      <p className="muted">{results.length ? 'Resultados do YouTube, no modo restrito. Guarde só os que servirem.' : 'O YouTube não achou vídeos para esse texto. Tente outras palavras.'}</p>
      <ul className="guide-videos">{results.map(result => <li key={`${result.tipo}:${result.id}`} className="guide-video">
        <Cover url={result.capa} />
        <div><strong>{result.titulo}</strong><p className="muted">{KIND[result.tipo]} · {result.canal}</p>
          <div className="control-row"><Button disabled={full || hasVideo(guide, result)} onClick={() => onAdd(result)}>{hasVideo(guide, result) ? 'Já está no guia' : 'Guardar no guia'}</Button><Open video={result} /></div></div>
      </li>)}</ul>
    </>}
    <p className="muted">Ao procurar, o texto é enviado ao Google. <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer noopener">Termos do YouTube</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer noopener">Privacidade do Google</a></p>
  </div>;
}

function AddByLink({ guide, onAdd }: { guide: Guide; onAdd: (video: Pick<GuideVideo, 'tipo' | 'id'>) => void }) {
  const [value, setValue] = useState('');
  const parsed = parseYoutubeLink(value);
  const add = (tipo: 'video' | 'playlist', id: string) => { onAdd({ tipo, id }); setValue(''); };
  return <div>
    <label>Colar o link de um vídeo ou playlist do YouTube<input className="input" inputMode="url" maxLength={300} placeholder="https://www.youtube.com/…" value={value} onChange={event => setValue(event.target.value)} /></label>
    {value.trim() && !parsed && <p className="form-error">Esse endereço não é de um vídeo ou playlist do YouTube.</p>}
    {guide.videos.length >= MAX_VIDEOS && <p className="muted">O guia já tem {MAX_VIDEOS} vídeos. Tire um para guardar outro.</p>}
    {parsed && <div className="control-row">
      {parsed.video && <Button disabled={guide.videos.length >= MAX_VIDEOS} onClick={() => add('video', parsed.video!)}>Guardar o vídeo</Button>}
      {parsed.playlist && <Button disabled={guide.videos.length >= MAX_VIDEOS} onClick={() => add('playlist', parsed.playlist!)}>Guardar a playlist</Button>}
    </div>}
  </div>;
}

/**
 * Seção "Vídeos". Em leitura, `onChange` grava na hora (só serve para guardar resultados da busca); em edição, muda o
 * rascunho, e ficam disponíveis o link colado, a anotação e a remoção.
 */
export function GuideVideos({ gameId, gameName, guide, editing, onChange }: { gameId: number; gameName: string; guide: Guide; editing: boolean; onChange: ((change: (current: Guide) => Guide) => void) | null }) {
  const add = (video: Pick<GuideVideo, 'tipo' | 'id'>) => onChange?.(current => addVideo(current, video));
  return <section id="guia-videos" className="guide-section"><h3>Vídeos {guide.videos.length > 0 && <small>{guide.videos.length}</small>}</h3>
    {guide.videos.length === 0 && <p className="muted">Guarde aqui vídeos e playlists que ajudam neste jogo.</p>}
    <ul className="guide-videos">{guide.videos.map(video => {
      const same = (item: GuideVideo) => item.tipo === video.tipo && item.id === video.id;
      return <SavedVideo key={`${video.tipo}:${video.id}`} video={video}
        onNote={editing ? nota => onChange?.(current => ({ ...current, videos: current.videos.map(item => same(item) ? { ...item, nota } : item) })) : null}
        onRemove={editing ? () => { if (window.confirm('Tirar este vídeo do guia?')) onChange?.(current => ({ ...current, videos: current.videos.filter(item => !same(item)) })); } : null} />;
    })}</ul>
    {editing && <AddByLink guide={guide} onAdd={add} />}
    {onChange && <VideoSearch gameId={gameId} gameName={gameName} guide={guide} onAdd={add} />}
  </section>;
}
