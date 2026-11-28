/** Aviso antes de sair por dentro do app com o guia em edição. O rascunho no aparelho cobre o que isto não alcança. */
let unsaved: (() => boolean) | null = null;
export const setLeaveCheck = (check: (() => boolean) | null) => { unsaved = check; };
export const canLeave = () => !unsaved?.() || window.confirm('Há alterações não salvas no guia. Sair mesmo assim? Um rascunho fica guardado neste aparelho.');
