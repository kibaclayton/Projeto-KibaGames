/** Aviso mostrado quando a pessoa volta da página da Steam (`/?steam=...`, ver `/api/steam/retorno`). */
export interface SteamReturn { ok: boolean; message: string }

const NOTICES = new Map<string, SteamReturn>([
  ['ligada', { ok: true, message: 'Conta Steam ligada ao seu perfil. Em Ajustes → Importar e troféus você já pode trazer os jogos e sincronizar os troféus.' }],
  ['cancelado', { ok: false, message: 'Entrada pela Steam cancelada. Nada foi ligado.' }],
  ['expirado', { ok: false, message: 'Esse pedido de entrada não vale mais. Entre no Nexus e toque em "Entrar pela Steam" de novo.' }],
  ['falhou', { ok: false, message: 'A Steam não confirmou a entrada, então nada foi ligado. Tente de novo.' }],
  ['indisponivel', { ok: false, message: 'Não foi possível falar com a Steam agora. Nada foi ligado; tente de novo em alguns minutos.' }],
]);

export function steamReturn(search: string): SteamReturn | null {
  return NOTICES.get(new URLSearchParams(search).get('steam') ?? '') ?? null;
}
