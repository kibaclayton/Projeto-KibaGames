/** Quanto a tela espera por cada pedido ao serviço, e o que diz quando desiste. */
const DEFAULT_MS = 30_000;
const LONG_MS = 10 * 60_000;
// Percorrem a biblioteca consultando a fonte um jogo de cada vez: levam minutos em contas grandes.
const LONG_WORK = [/^\/trofeus\/sincronizar$/, /^\/trofeus\/(steam|retroachievements)\/importar$/, /^\/capas\/completar$/];

const isLong = (path: string) => LONG_WORK.some(pattern => pattern.test(path));

export const timeoutFor = (path: string) => isLong(path) ? LONG_MS : DEFAULT_MS;

export const timeoutMessage = (path: string) => isLong(path)
  ? 'A resposta não chegou. O Nexus pode terminar o trabalho no computador mesmo assim: espere alguns minutos e abra a tela de novo antes de repetir.'
  : 'O serviço local não respondeu. Verifique se o Nexus está aberto e tente novamente.';
