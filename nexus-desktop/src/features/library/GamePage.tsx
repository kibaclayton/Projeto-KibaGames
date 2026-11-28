import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Info } from 'lucide-react';
import { canLeave } from '../guide/guard';
import { GuideView } from '../guide/GuideView';

export type GameTab = 'detalhes' | 'guia';
import { useBackend } from '../../services/BackendProvider';
import type { Collection } from '../../services/api';
import { GameDetail } from './GameDetail';
import { GameEditor } from './GameEditor';
import { TrophyViewer } from './TrophyViewer';

/** Página de um jogo, aberta de qualquer tela (Início, Meus jogos, adição rápida): detalhes, editor e troféus. */
export function GamePage({ gameId, initialTab = 'detalhes', onBack }: { gameId: number; initialTab?: GameTab; onBack: () => void }) {
  const { api, refreshSummary } = useBackend();
  const [tab, setTab] = useState<GameTab>(initialTab);
  // Sair da Guia com texto não salvo pede confirmação; o rascunho fica no aparelho.
  const show = (next: GameTab) => { if (next !== tab && canLeave()) setTab(next); };
  const [collections, setCollections] = useState<Collection[]>([]);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [viewingTrophies, setViewingTrophies] = useState(false);
  useEffect(() => { let active = true; api.collections().then(list => { if (active) setCollections(list); }).catch(() => { /* sem coleções a página continua útil */ }); return () => { active = false; }; }, [api, revision]);
  const reload = useCallback(() => { setRevision(n => n + 1); void refreshSummary(); }, [refreshSummary]);

  return <>
    <div className="settings-tabs" role="tablist" aria-label="Partes da página do jogo">{([['detalhes', 'Detalhes', Info], ['guia', 'Guia', BookOpen]] as const).map(([id, label, Icon]) =>
      <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'selected' : ''} onClick={() => show(id)}><Icon size={16} /> {label}</button>)}</div>
    {tab === 'guia'
      ? <GuideView gameId={gameId} onBack={onBack} onCountsChanged={() => void refreshSummary()} />
      : <GameDetail key={`${gameId}:${revision}`} gameId={gameId} collections={collections} onBack={onBack} onEdit={() => setEditing(true)} onTrophies={() => setViewingTrophies(true)} onChanged={() => void refreshSummary()} />}
    {editing && <GameEditor gameId={gameId} collections={collections} onClose={() => setEditing(false)} onSaved={deleted => { setEditing(false); reload(); if (deleted) onBack(); }} />}
    {viewingTrophies && <TrophyViewer gameId={gameId} onClose={changed => { setViewingTrophies(false); if (changed) reload(); }} />}
  </>;
}
