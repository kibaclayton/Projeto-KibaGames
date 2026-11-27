import { useCallback, useEffect, useState } from 'react';
import { useBackend } from '../../services/BackendProvider';
import type { Collection } from '../../services/api';
import { GameDetail } from './GameDetail';
import { GameEditor } from './GameEditor';
import { TrophyViewer } from './TrophyViewer';

/** Página de um jogo, aberta de qualquer tela (Início, Meus jogos, adição rápida): detalhes, editor e troféus. */
export function GamePage({ gameId, onBack }: { gameId: number; onBack: () => void }) {
  const { api, refreshSummary } = useBackend();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [viewingTrophies, setViewingTrophies] = useState(false);
  useEffect(() => { let active = true; api.collections().then(list => { if (active) setCollections(list); }).catch(() => { /* sem coleções a página continua útil */ }); return () => { active = false; }; }, [api, revision]);
  const reload = useCallback(() => { setRevision(n => n + 1); void refreshSummary(); }, [refreshSummary]);

  return <>
    <GameDetail key={`${gameId}:${revision}`} gameId={gameId} collections={collections} onBack={onBack} onEdit={() => setEditing(true)} onTrophies={() => setViewingTrophies(true)} onChanged={() => void refreshSummary()} />
    {editing && <GameEditor gameId={gameId} collections={collections} onClose={() => setEditing(false)} onSaved={deleted => { setEditing(false); reload(); if (deleted) onBack(); }} />}
    {viewingTrophies && <TrophyViewer gameId={gameId} onClose={changed => { setViewingTrophies(false); if (changed) reload(); }} />}
  </>;
}
