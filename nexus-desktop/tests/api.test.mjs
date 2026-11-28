import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

/** `api.ts` compilado para ser carregado sozinho; o módulo vizinho que ele importa vira um endereço completo. */
async function compiledClient() {
  const source = await readFile(new URL('../src/services/api.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  return js.replace("'./requestTimeout'", JSON.stringify(new URL('../src/services/requestTimeout.ts', import.meta.url).href));
}

test('syncing, importing and fetching covers wait for minutes; everything else for 30 seconds', async () => {
  globalThis.window = { location: { hostname: '127.0.0.1', port: '1420', origin: 'http://127.0.0.1:1420' } };
  const js = await compiledClient();
  const { NexusApi } = await import(`data:text/javascript;base64,${Buffer.from(js + '\n// limits').toString('base64')}`);
  const originalFetch = globalThis.fetch, originalTimeout = AbortSignal.timeout;
  const limits = [];
  AbortSignal.timeout = milliseconds => { limits.push(milliseconds); return originalTimeout.call(AbortSignal, milliseconds); };
  globalThis.fetch = async () => Response.json({});
  try {
    const api = new NexusApi('token');
    await api.syncTrophies();
    await api.importTrophyGames('steam', ['620']);
    await api.completeCovers();
    await api.health();
    assert.deepEqual(limits, [600_000, 600_000, 600_000, 30_000]);
  } finally { globalThis.fetch = originalFetch; AbortSignal.timeout = originalTimeout; delete globalThis.window; }
});

test('library query omits absent collection but preserves false and pagination', async () => {
  globalThis.window = { location: { hostname: '127.0.0.1', port: '1420', origin: 'http://127.0.0.1:1420' } };
  const js = await compiledClient();
  const { NexusApi } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
  const originalFetch = globalThis.fetch;
  let url;
  globalThis.fetch = async input => { url = new URL(input); return Response.json({ itens: [], total: 0 }); };
  try {
    await new NexusApi().games({ colecao_id: undefined, favorito: false, pagina: 1, busca: 'ação' });
    assert.equal(url.searchParams.has('colecao_id'), false);
    assert.equal(url.searchParams.get('favorito'), 'false');
    assert.equal(url.searchParams.get('pagina'), '1');
    assert.equal(url.searchParams.get('busca'), 'ação');
  } finally { globalThis.fetch = originalFetch; delete globalThis.window; }
});

test('phones on the LAN call the page origin while Vite dev keeps the separate service', async () => {
  const js = await compiledClient();
  const load = async (location, tag) => {
    globalThis.window = { location };
    try { return await import(`data:text/javascript;base64,${Buffer.from(js + `\n// ${tag}`).toString('base64')}`); }
    finally { delete globalThis.window; }
  };
  const phone = await load({ hostname: '192.168.15.113', port: '8443', origin: 'https://192.168.15.113:8443', protocol: 'https:' }, 'phone');
  assert.equal(phone.API_BASE, 'https://192.168.15.113:8443/api');
  assert.equal(phone.ON_THIS_COMPUTER, false);
  assert.equal(phone.AUTHORITY_URL, 'https://192.168.15.113:8443/api/acesso-rede/ca.crt');
  for (const hostname of ['100.101.102.103', 'pc-exemplo.rede-exemplo.ts.net']) {
    const outside = await load({ hostname, port: '8443', origin: `https://${hostname}:8443`, protocol: 'https:' }, hostname);
    assert.equal(outside.API_BASE, `https://${hostname}:8443/api`);
    assert.equal(outside.ON_THIS_COMPUTER, false, 'the Tailscale address never shows the computer-only screens');
  }
  const packaged = await load({ hostname: '127.0.0.1', port: '53117', origin: 'http://127.0.0.1:53117', protocol: 'http:' }, 'packaged');
  assert.equal(packaged.API_BASE, 'http://127.0.0.1:53117/api');
  assert.equal(packaged.ON_THIS_COMPUTER, true);
  const dev = await load({ hostname: '127.0.0.1', port: '1420', origin: 'http://127.0.0.1:1420', protocol: 'http:' }, 'dev');
  assert.equal(dev.API_BASE, 'http://127.0.0.1:8765/api');
});

test('the own e-mail and entry name are read and saved on the account routes', async () => {
  globalThis.window = { location: { hostname: '127.0.0.1', port: '1420', origin: 'http://127.0.0.1:1420' } };
  const js = await compiledClient();
  const { NexusApi } = await import(`data:text/javascript;base64,${Buffer.from(js + '\n// account').toString('base64')}`);
  const originalFetch = globalThis.fetch;
  const calls = [];
  let refused = false, dropped = 0;
  globalThis.fetch = async (input, options = {}) => {
    calls.push([options.method ?? 'GET', new URL(input).pathname, options.body ? JSON.parse(options.body) : null]);
    if (refused) return Response.json({ detail: 'Senha atual incorreta.' }, { status: 403 });
    return Response.json({ id: 1, nome: 'Kiba', avatar_id: null, email: 'kiba@exemplo.com' });
  };
  try {
    const api = new NexusApi('token', () => { dropped += 1; });
    await api.account();
    await api.changeEntry('senha-teste-123', 'Kiba', 'kiba@exemplo.com');
    assert.deepEqual(calls, [['GET', '/api/conta', null], ['PUT', '/api/conta/entrada', { senha_atual: 'senha-teste-123', nome: 'Kiba', email: 'kiba@exemplo.com' }]]);
    refused = true;
    await assert.rejects(api.changeEntry('errada', 'Kiba', ''), /Senha atual incorreta/);
    assert.equal(dropped, 0, 'a wrong password never ends the session');
  } finally { globalThis.fetch = originalFetch; delete globalThis.window; }
});
