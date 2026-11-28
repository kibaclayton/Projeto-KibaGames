import assert from 'node:assert/strict';
import test from 'node:test';
import { addVideo, parseYoutubeLink, videoPage, videoPlayer, cleanForSave, draftKey,effectiveList, emptyGuide, keepMarks, linkHost,linkProblem, mergeTrophies, originOf, progress, readDraft, saveQueue, searchLinks, setTip } from '../src/features/guide/model.ts';

const game = (changes = {}) => ({ nome: 'Alan Wake II', plataforma: 'PC', fonte_externa: 'steam', id_externo: '620', ...changes });

test('search buttons go to a web search limited to each site and never load the site inside the Nexus', () => {
  const links = searchLinks(game({ nome: 'Ni no Kuni™: Wrath & Co. #1' }));
  const urls = Object.fromEntries(links.map(link => [link.rotulo, new URL(link.url)]));
  assert.equal(urls.myPSt.hostname, 'www.google.com');
  assert.equal(urls.myPSt.searchParams.get('q'), 'site:mypst.com.br Ni no Kuni™: Wrath & Co. #1');
  assert.equal(urls.PSNProfiles.searchParams.get('q'), 'site:psnprofiles.com Ni no Kuni™: Wrath & Co. #1');
  assert.equal(urls.YouTube.searchParams.get('search_query'), 'Ni no Kuni™: Wrath & Co. #1 guia platina');
  assert.equal(urls['Guias da comunidade Steam'].href, 'https://steamcommunity.com/app/620/guides/');
  for (const other of [game({ fonte_externa: '' }), game({ fonte_externa: 'wikipedia', id_externo: 'Q1' }), game({ id_externo: '620/../x' })]) {
    assert.equal(searchLinks(other).some(link => link.rotulo === 'Guias da comunidade Steam'), false);
  }
});

test('the source list is the default only for Steam on PC and for RetroAchievements', () => {
  const guide = emptyGuide();
  assert.equal(effectiveList(guide, game()), 'fonte');
  assert.equal(effectiveList(guide, game({ plataforma: 'PS5' })), 'propria');
  assert.equal(effectiveList(guide, game({ fonte_externa: 'retroachievements', plataforma: 'SNES' })), 'fonte');
  assert.equal(effectiveList(guide, game({ fonte_externa: 'wikipedia' })), 'propria');
  assert.equal(effectiveList(guide, game({ fonte_externa: '', id_externo: '' })), 'propria');
  assert.equal(effectiveList({ ...guide, lista: 'fonte' }, game({ plataforma: 'PS5' })), 'fonte');
  assert.equal(effectiveList({ ...guide, lista: 'propria' }, game()), 'propria');
  assert.equal(effectiveList({ ...guide, lista: 'fonte' }, game({ fonte_externa: 'wikipedia' })), 'propria', 'a saved choice never invents a source');
});

const achievement = (id, nome) => ({ id, nome, descricao: 'd', obtida: false, obtida_em: null, icone: null, icone_bloqueado: null, raridade: 12.5, oculta: false, pontos: null });

test('a tip only shows on the achievement of the same game and source', () => {
  const guide = setTip(emptyGuide(), { origem: 'steam:620', id: 'ACH', nome: 'Começo' }, { dica: 'Pela porta.' });
  const same = mergeTrophies([achievement('ACH', 'Começo')], guide, originOf(game()));
  assert.equal(same.atuais[0].dica, 'Pela porta.');
  assert.deepEqual(same.anteriores, []);
  const other = mergeTrophies([achievement('ACH', 'Outra coisa')], guide, originOf(game({ id_externo: '400' })));
  assert.equal(other.atuais[0].dica, '');
  assert.deepEqual(other.anteriores.map(tip => [tip.nome, tip.dica]), [['Começo', 'Pela porta.']]);
});

test('without the list the written tips stay visible with their saved names, and removed ones are not lost', () => {
  const guide = setTip(emptyGuide(), { origem: 'steam:620', id: 'ACH', nome: 'Começo' }, { perdivel: true });
  const offline = mergeTrophies(null, guide, 'steam:620');
  assert.deepEqual(offline.atuais.map(row => [row.nome, row.perdivel, row.carregada]), [['Começo', true, false]]);
  const loaded = mergeTrophies([achievement('NOVA', 'Nova')], guide, 'steam:620');
  assert.deepEqual(loaded.atuais.map(row => row.nome), ['Nova']);
  assert.deepEqual(loaded.anteriores.map(tip => tip.nome), ['Começo']);
});

test('a tip that becomes empty is removed instead of stored', () => {
  const ref = { origem: 'steam:620', id: 'ACH', nome: 'Começo' };
  const written = setTip(emptyGuide(), ref, { dica: 'x' });
  assert.equal(written.dicas.length, 1);
  assert.equal(setTip(written, ref, { dica: '   ' }).dicas.length, 0);
});

test('progress counts steps and collectibles by group', () => {
  const guide = { ...emptyGuide(), etapas: [{ id: 'a', titulo: '1', texto: '', trofeus: [], feita: true }, { id: 'b', titulo: '2', texto: '', trofeus: [], feita: false }],
    coletaveis: [{ id: '1', grupo: 'Cap. 1', nome: 'A', onde: '', pego: true }, { id: '2', grupo: '', nome: 'B', onde: '', pego: false }, { id: '3', grupo: 'Cap. 1', nome: 'C', onde: '', pego: false }] };
  const result = progress(guide);
  assert.deepEqual(result.etapas, { feitas: 1, total: 2 });
  assert.deepEqual([result.coletaveis.pegos, result.coletaveis.total], [1, 3]);
  assert.deepEqual(result.coletaveis.grupos.map(group => [group.grupo, group.pegos, group.itens.length]), [['Cap. 1', 1, 2], ['Sem grupo', 0, 1]]);
});

test('blank rows are dropped and a row with content but no name is explained', () => {
  const guide = { ...emptyGuide(), coletaveis: [{ id: '1', grupo: 'x', nome: '  ', onde: '', pego: false }, { id: '2', grupo: '', nome: '', onde: 'atrás', pego: false }],
    propria: [{ id: 't', nome: '', descricao: '', obtida: false, perdivel: false, dica: '' }] };
  const { guide: clean, problems } = cleanForSave(guide);
  assert.deepEqual(clean.coletaveis.map(item => item.id), ['2']);
  assert.equal(clean.propria.length, 0);
  assert.match(problems.join(' '), /colecionável sem nome/);
});

test('numbers outside the limits are explained in Portuguese before reaching the service', () => {
  for (const [field, value] of [['dificuldade', 0], ['dificuldade', 11], ['horas', -1], ['horas', 10001], ['jogadas', 0], ['jogadas', 101], ['horas', Number.NaN]]) {
    const guide = emptyGuide();
    guide.resumo[field] = value;
    assert.equal(cleanForSave(guide).problems.length, 1, `${field} ${value}`);
  }
  const fine = emptyGuide();
  Object.assign(fine.resumo, { dificuldade: 10, horas: 0, jogadas: 1 });
  assert.deepEqual(cleanForSave(fine).problems, []);
});

test('replacing a newer version keeps the marks made elsewhere and the ones the person changed', () => {
  const row = (id, pego) => ({ id, grupo: '', nome: id, onde: '', pego });
  const step = (id, feita) => ({ id, titulo: id, texto: '', trofeus: [], feita });
  const own = (id, obtida) => ({ id, nome: id, descricao: '', obtida, perdivel: false, dica: '' });
  const original = { ...emptyGuide(), coletaveis: [row('a', false), row('b', false)], etapas: [step('e', false)], propria: [own('t', false)] };
  const saved = { ...original, coletaveis: [row('a', true), row('b', false)], etapas: [step('e', true)], propria: [own('t', true)] };
  const edited = { ...original, introducao: 'meu texto', coletaveis: [row('a', false), row('b', true), row('novo', false)] };
  const result = keepMarks(edited, original, saved);
  assert.deepEqual(result.coletaveis.map(item => item.pego), [true, true, false]);
  assert.equal(result.etapas[0].feita, true);
  assert.equal(result.propria[0].obtida, true);
  assert.equal(result.introducao, 'meu texto');
});

test('video and playlist addresses are recognised and other sites are refused', () => {
  const id = 'dQw4w9WgXcQ', list = 'PLabcdefghij0123456789';
  for (const url of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?si=x`, `https://m.youtube.com/watch?v=${id}&t=10s`, `https://www.youtube.com/shorts/${id}`, ` youtube.com/watch?v=${id} `]) {
    assert.deepEqual(parseYoutubeLink(url), { video: id, playlist: null }, url);
  }
  assert.deepEqual(parseYoutubeLink(`https://www.youtube.com/playlist?list=${list}`), { video: null, playlist: list });
  assert.deepEqual(parseYoutubeLink(`https://www.youtube.com/watch?v=${id}&list=${list}`), { video: id, playlist: list });
  for (const bad of ['', 'https://vimeo.com/1', `https://evil.com/watch?v=${id}`, `https://youtube.com.evil.com/watch?v=${id}`, 'https://www.youtube.com/watch?v=curto', 'https://www.youtube.com/@canal', 'javascript:alert(1)', `ftp://youtu.be/${id}`]) {
    assert.equal(parseYoutubeLink(bad), null, bad);
  }
});

test('the player and the page addresses are built only from the stored id', () => {
  assert.equal(videoPage({ tipo: 'video', id: 'dQw4w9WgXcQ' }), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(videoPage({ tipo: 'playlist', id: 'PLabcdefghij0123456789' }), 'https://www.youtube.com/playlist?list=PLabcdefghij0123456789');
  assert.equal(videoPlayer({ tipo: 'video', id: 'dQw4w9WgXcQ' }), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  assert.equal(videoPlayer({ tipo: 'playlist', id: 'PLabcdefghij0123456789' }), 'https://www.youtube-nocookie.com/embed/videoseries?list=PLabcdefghij0123456789');
});

test('a video is added once and a guide holds at most twenty', () => {
  const one = addVideo(emptyGuide(), { tipo: 'video', id: 'abcdefghi00' });
  assert.deepEqual(one.videos, [{ tipo: 'video', id: 'abcdefghi00', nota: '' }]);
  assert.equal(addVideo(one, { tipo: 'video', id: 'abcdefghi00', titulo: 'x' }), one);
  let full = emptyGuide();
  for (let i = 0; i < 25; i += 1) full = addVideo(full, { tipo: 'video', id: `abcdefghi${String(i).padStart(2, '0')}` });
  assert.equal(full.videos.length, 20);
});

test('a draft written before videos existed is still offered', () => {
  const old = emptyGuide();
  delete old.videos;
  assert.deepEqual(readDraft({ getItem: () => JSON.stringify({ versao: 2, guia: old }) }, 'k').guia.videos, []);
});

test('only https links are accepted and the site name is shown', () => {
  assert.equal(linkProblem(''), '');
  assert.equal(linkProblem('https://mypst.com.br/guias/10-alan-wake-ii'), '');
  for (const bad of ['http://x.com', 'javascript:alert(1)', 'mypst.com.br', 'https://u:p@x.com', 'https://a b.com']) assert.notEqual(linkProblem(bad), '', bad);
  assert.equal(linkHost('https://www.mypst.com.br/guias/1'), 'mypst.com.br');
});

test('drafts are separate for each profile and game and a broken one is ignored', () => {
  assert.notEqual(draftKey(1, 5), draftKey(2, 5));
  assert.notEqual(draftKey(1, 5), draftKey(1, 6));
  const storage = value => ({ getItem: () => value });
  assert.equal(readDraft(storage('{quebrado'), 'k'), null);
  assert.equal(readDraft(storage(JSON.stringify({ versao: 1 })), 'k'), null);
  assert.equal(readDraft({ getItem: () => { throw new Error('bloqueado'); } }, 'k'), null);
  assert.equal(readDraft(storage(JSON.stringify({ versao: 3, guia: emptyGuide() })), 'k').versao, 3);
});

test('quick marks are saved one after another, each on top of the previous answer', async () => {
  const start = { versao: 4, guia: { ...emptyGuide(), coletaveis: [{ id: '1', grupo: '', nome: 'A', onde: '', pego: false }, { id: '2', grupo: '', nome: 'B', onde: '', pego: false }] }, atualizado: null };
  const sent = [];
  const queue = saveQueue(start, async (versao, guia) => { await new Promise(done => setTimeout(done, 5)); sent.push([versao, guia.coletaveis.map(item => item.pego)]); return { versao: versao + 1, guia, atualizado: 'agora' }; });
  const mark = id => guide => ({ ...guide, coletaveis: guide.coletaveis.map(item => item.id === id ? { ...item, pego: true } : item) });
  const [, last] = await Promise.all([queue.push(mark('1')), queue.push(mark('2'))]);
  assert.deepEqual(sent, [[4, [true, false]], [5, [true, true]]]);
  assert.equal(last.versao, 6);
});

test('a refused save does not poison the ones that come after reloading', async () => {
  let refuse = true;
  const queue = saveQueue({ versao: 1, guia: emptyGuide(), atualizado: null }, async (versao, guia) => { if (refuse) throw new Error('409'); return { versao: versao + 1, guia, atualizado: null }; });
  await assert.rejects(queue.push(guide => ({ ...guide, introducao: 'a' })), /409/);
  assert.equal(queue.current().versao, 1);
  refuse = false;
  queue.reset({ versao: 9, guia: emptyGuide(), atualizado: null });
  assert.equal((await queue.push(guide => guide)).versao, 10);
});
