'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { abrir } = require('../src/db');
const { garantirAdmin } = require('../src/auth');
const { criarApp } = require('../src/app');
const { hoje, somarDias } = require('../src/validar');
const { agoraLocal } = require('../src/instagram');

let servidor;
let base;
let cookie = '';
let app;

async function api(metodo, caminho, corpo) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const r = await fetch(base + caminho, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  const setCookie = r.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const texto = await r.text();
  let dados = texto;
  try { dados = texto ? JSON.parse(texto) : null; } catch { /* binário */ }
  return { status: r.status, dados, tipo: r.headers.get('content-type') };
}

// Instagram falso: responde como a API oficial e guarda as chamadas.
const chamadas = [];
let publicados = 0;
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
async function instagramFalso(url, init = {}) {
  const u = new URL(url);
  const corpo = init.body ? Object.fromEntries(new URLSearchParams(init.body)) : {};
  chamadas.push({ metodo: init.method || 'GET', caminho: u.pathname, query: Object.fromEntries(u.searchParams), corpo });
  const token = u.searchParams.get('access_token') || corpo.access_token;
  if (u.hostname === 'cdn.instagram.test') return new Response(JPG, { headers: { 'Content-Type': 'image/jpeg' } });
  if (token === 'IGtokenvencido00000000000') return json({ error: { message: 'Session expired', code: 190 } }, 400);
  if (u.pathname === '/refresh_access_token') return json({ access_token: 'IGtokenrenovado0000000000', expires_in: 5184000 });
  if (u.pathname === '/v23.0/me') return json({ user_id: '1789', id: '1789', username: 'maragogilab', account_type: 'BUSINESS', followers_count: 9870 });
  if (u.pathname === '/v23.0/1789/insights') {
    const metricas = u.searchParams.get('metric').split(',');
    if (metricas.includes('profile_views') && metricas.length > 1) return json({ error: { message: 'metric not supported', code: 100 } }, 400);
    if (metricas[0] === 'profile_views') return json({ error: { message: 'metric not supported', code: 100 } }, 400);
    return json({ data: metricas.map((name) => ({ name, total_value: { value: { reach: 1200, views: 4000, total_interactions: 150, profile_links_taps: 9 }[name] } })) });
  }
  if (u.pathname === '/v23.0/1789/media' && (init.method || 'GET') === 'GET') {
    return json({ data: [
      { id: 'm1', caption: 'Drone na praia\n#maragogi', media_type: 'IMAGE', media_product_type: 'FEED', permalink: 'https://instagram.com/p/m1', timestamp: '2026-10-20T15:00:00+0000', media_url: 'https://cdn.instagram.test/m1.jpg', like_count: 80, comments_count: 5 },
      { id: 'm2', caption: 'Bastidores', media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://instagram.com/reel/m2', timestamp: '2026-10-25T22:30:00+0000', thumbnail_url: 'https://cdn.instagram.test/m2.jpg', like_count: 300, comments_count: 20 },
    ] });
  }
  if (/^\/v23\.0\/m\d\/insights$/.test(u.pathname)) {
    const valores = { m1: { reach: 2500, views: 3100, likes: 80, comments: 5, shares: 3, saved: 12 }, m2: { reach: 9000, views: 15000, likes: 300, comments: 20, shares: 40, saved: 60 }, m9: { reach: 10, likes: 1, comments: 0, shares: 0, saved: 0, views: 20 } }[u.pathname.split('/')[2]];
    return json({ data: u.searchParams.get('metric').split(',').map((name) => ({ name, values: [{ value: valores[name] }] })) });
  }
  if (u.pathname === '/v23.0/1789/media' && init.method === 'POST') return json({ id: 'c1' });
  if (u.pathname === '/v23.0/c1') return json({ status_code: 'FINISHED', id: 'c1' });
  if (u.pathname === '/v23.0/1789/media_publish') { const id = `m${9 + publicados++}`; return json({ id }); }
  if (/^\/v23\.0\/m\d+$/.test(u.pathname)) { const id = u.pathname.slice(7); return json({ permalink: `https://instagram.com/p/${id}`, id }); }
  return json({ error: { message: `rota inesperada ${u.pathname}`, code: 1 } }, 404);
}

// Facebook falso: páginas, fotos (enviadas como arquivo) e posts no feed.
const chamadasFb = [];
let fotoSeq = 0;
async function facebookFalso(url, init = {}) {
  const u = new URL(url);
  let corpo = {};
  if (init.body instanceof FormData) {
    for (const [k, val] of init.body.entries()) corpo[k] = typeof val === 'string' ? val : { arquivo: val.name, tipo: val.type, tamanho: val.size };
  } else if (init.body) corpo = Object.fromEntries(new URLSearchParams(init.body));
  const metodo = init.method || 'GET';
  chamadasFb.push({ metodo, caminho: u.pathname, query: Object.fromEntries(u.searchParams), corpo });
  const token = u.searchParams.get('access_token') || corpo.access_token;
  if (u.pathname === '/v23.0/me') {
    if (token.startsWith('EAApagina')) return json({ id: 'p1', name: 'Maragogi Lab', category: 'Agência de marketing' });
    return json({ error: { message: '(#100) Tried accessing nonexisting field (category) on node type (User)', code: 100 } }, 400);
  }
  if (u.pathname === '/v23.0/me/accounts') {
    return json({ data: [
      { id: 'p1', name: 'Maragogi Lab', access_token: 'EAApagina0000000000000001' },
      { id: 'p2', name: 'Cafeteria Maré', access_token: 'EAApagina0000000000000002' },
    ] });
  }
  if (u.pathname === '/v23.0/p1/photos' && metodo === 'POST') {
    fotoSeq++;
    return corpo.published === 'false' ? json({ id: `f${fotoSeq}` }) : json({ id: `f${fotoSeq}`, post_id: `p1_${fotoSeq}` });
  }
  if (u.pathname === '/v23.0/p1/feed' && metodo === 'POST') return json({ id: 'p1_100' });
  if (/^\/v23\.0\/p1_\d+$/.test(u.pathname)) return json({ id: u.pathname.slice(7), permalink_url: `https://facebook.com/${u.pathname.slice(7)}` });
  return json({ error: { message: `rota inesperada ${u.pathname}`, code: 1 } }, 404);
}

before(async () => {
  const db = abrir(':memory:');
  garantirAdmin(db, { email: 'admin@teste.com', senha: 'senha-forte-1' });
  app = criarApp(db, { log: false, fetchInstagram: instagramFalso, fetchFacebook: facebookFalso });
  servidor = http.createServer(app);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
  await api('POST', '/api/login', { email: 'admin@teste.com', senha: 'senha-forte-1' });
});

after(() => servidor.close());

test('conectar puxa números e importa posts com resultados', async () => {
  const perfil = (await api('POST', '/api/perfis', { rede: 'instagram', usuario: '@x' })).dados;
  assert.equal(perfil.conectado, false);
  assert.equal(perfil.token, undefined, 'token nunca vai para o navegador');

  assert.equal((await api('POST', `/api/perfis/${perfil.id}/instagram`, { token: 'curto' })).status, 400);
  const r = await api('POST', `/api/perfis/${perfil.id}/instagram`, { token: 'IGtokenoriginal000000000', url_publica: 'https://erp.exemplo.com' });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.equal(r.dados.conectado, true);
  assert.equal(r.dados.usuario, '@maragogilab');
  assert.equal(r.dados.token, undefined);
  assert.equal(r.dados.sincronizacao.dias, 30);
  assert.equal(r.dados.sincronizacao.novos, 2);
  // Usa o token renovado nas chamadas seguintes.
  assert.equal(chamadas.filter((c) => c.caminho === '/v23.0/1789/media').at(-1).query.access_token, 'IGtokenrenovado0000000000');

  const painel = (await api('GET', `/api/perfis/${perfil.id}/painel?dias=30`)).dados;
  assert.equal(painel.atual.seguidores, 9870);
  assert.equal(painel.atual.alcance, 1200 * 29, 'ontem até 29 dias atrás dentro do período');
  assert.equal(painel.atual.cliques, 9 * 29);
  assert.equal(painel.atual.visitas, null, 'métrica não suportada fica vazia sem quebrar');

  const posts = (await api('GET', '/api/posts?status=publicado')).dados;
  const reel = posts.find((p) => p.titulo === 'Bastidores');
  assert.equal(reel.formato, 'reels');
  assert.equal(reel.tem_imagem, true);
  assert.equal(reel.data, '2026-10-25');
  assert.equal(reel.hora, '19:30', 'horário convertido para o fuso de Maceió');
  assert.equal(posts.find((p) => p.titulo === 'Drone na praia').link, 'https://instagram.com/p/m1');
  const det = (await api('GET', `/api/posts/${reel.id}`)).dados;
  assert.equal(det.metricas[0].alcance, 9000);
  assert.equal(det.metricas[0].salvos, 60);

  // Sincronizar de novo não duplica.
  const s2 = await api('POST', `/api/perfis/${perfil.id}/sincronizar`);
  assert.equal(s2.dados.sincronizacao.novos, 0);
  assert.equal((await api('GET', '/api/posts?status=publicado')).dados.length, 2);
});

test('publica sozinho o post agendado quando chega a hora', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const jpg = `data:image/jpeg;base64,${JPG.toString('base64')}`;
  const agora = agoraLocal();
  const ontem = somarDias(hoje(), -1);
  const p = (await api('POST', '/api/posts', {
    titulo: 'Promo', formato: 'post', status: 'agendado', redes: ['instagram'], data: ontem, hora: '10:00', publicar_auto: true,
    legenda: 'Legenda geral', legendas_rede: { instagram: 'Legenda só do Insta' },
  })).dados;
  assert.equal(p.publicar_auto, true);
  assert.match(p.instagram_impedimento, /imagem/);

  await api('PUT', `/api/posts/${p.id}/imagem`, { arquivo: png });
  assert.match((await api('GET', `/api/posts/${p.id}`)).dados.instagram_impedimento, /JPG/);
  await api('PUT', `/api/posts/${p.id}/imagem`, { arquivo: jpg });
  assert.equal((await api('GET', `/api/posts/${p.id}`)).dados.instagram_impedimento, null);

  // Post futuro não sai antes da hora.
  const futuro = (await api('POST', '/api/posts', { titulo: 'Depois', status: 'agendado', redes: ['instagram'], data: somarDias(hoje(), 2), publicar_auto: true })).dados;

  const r = await app.publicador.executar();
  assert.equal(r.publicados, 1);
  const criar = chamadas.find((c) => c.metodo === 'POST' && c.caminho === '/v23.0/1789/media');
  assert.equal(criar.corpo.caption, 'Legenda só do Insta');
  const m = /^https:\/\/erp\.exemplo\.com\/api\/publico\/posts\/(\d+)\/([0-9a-f]+)\.jpg$/.exec(criar.corpo.image_url);
  assert.ok(m, criar.corpo.image_url);
  assert.ok(chamadas.some((c) => c.caminho === '/v23.0/1789/media_publish' && c.corpo.creation_id === 'c1'));

  // A imagem pública abre sem login só com o segredo certo.
  const semLogin = await fetch(`${base}/api/publico/posts/${m[1]}/${m[2]}.jpg`);
  assert.equal(semLogin.status, 200);
  assert.equal(semLogin.headers.get('content-type'), 'image/jpeg');
  assert.equal((await fetch(`${base}/api/publico/posts/${m[1]}/${'0'.repeat(m[2].length)}.jpg`)).status, 404);

  const depois = (await api('GET', `/api/posts/${p.id}`)).dados;
  assert.equal(depois.status, 'publicado');
  assert.equal(depois.ig_media_id, 'm9');
  assert.equal(depois.link, 'https://instagram.com/p/m9');
  assert.equal((await api('GET', `/api/posts/${futuro.id}`)).dados.status, 'agendado');
  assert.ok(agora.length === 16);

  // Não publica duas vezes.
  assert.equal((await api('POST', `/api/posts/${p.id}/publicar`)).status, 400);
});

test('token vencido vira aviso no perfil', async () => {
  const perfil = (await api('POST', '/api/perfis', { rede: 'instagram', usuario: '@cliente' })).dados;
  const r = await api('POST', `/api/perfis/${perfil.id}/instagram`, { token: 'IGtokenvencido00000000000' });
  assert.equal(r.status, 400);
  assert.match(r.dados.erro, /expirou/);
});

test('conectar página do Facebook: escolhe a página quando o token é do usuário', async () => {
  const perfil = (await api('POST', '/api/perfis', { rede: 'facebook', usuario: 'Maragogi Lab' })).dados;
  assert.equal((await api('POST', `/api/perfis/${perfil.id}/facebook`, { token: 'x' })).status, 400);
  const escolha = await api('POST', `/api/perfis/${perfil.id}/facebook`, { token: 'EAAusuario000000000000000' });
  assert.equal(escolha.status, 200, JSON.stringify(escolha.dados));
  assert.deepEqual(escolha.dados.escolher.map((p) => p.nome), ['Maragogi Lab', 'Cafeteria Maré']);
  assert.equal((await api('GET', '/api/perfis')).dados.find((p) => p.id === perfil.id).conectado, false, 'só conecta depois de escolher');

  const r = await api('POST', `/api/perfis/${perfil.id}/facebook`, { token: 'EAAusuario000000000000000', pagina_id: 'p1' });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.equal(r.dados.conectado, true);
  assert.equal(r.dados.usuario, 'Maragogi Lab');
  assert.equal(r.dados.token, undefined, 'token nunca vai para o navegador');

  // Token que já é da página conecta direto.
  const outro = (await api('POST', '/api/perfis', { rede: 'facebook', usuario: 'x' })).dados;
  const direto = await api('POST', `/api/perfis/${outro.id}/facebook`, { token: 'EAApagina0000000000000001' });
  assert.equal(direto.dados.conectado, true);
  await api('DELETE', `/api/perfis/${outro.id}`);
});

test('várias imagens: carrossel no Instagram e várias fotos no Facebook na hora marcada', async () => {
  const jpg = `data:image/jpeg;base64,${JPG.toString('base64')}`;
  const p = (await api('POST', '/api/posts', {
    titulo: 'Carrossel praia', formato: 'carrossel', status: 'agendado', redes: ['instagram', 'facebook'], data: somarDias(hoje(), -1), hora: '08:00',
    publicar_auto: true, legenda: 'Legenda geral', legendas_rede: { facebook: 'Legenda do Face' },
  })).dados;
  for (let i = 0; i < 3; i++) assert.equal((await api('POST', `/api/posts/${p.id}/imagens`, { arquivo: jpg, nome: `foto${i}.jpg` })).status, 201);
  let det = (await api('GET', `/api/posts/${p.id}`)).dados;
  assert.equal(det.imagens.length, 3);
  assert.equal(det.qtd_imagens, 3);
  assert.equal(det.arquivo_id, det.imagens[0], 'a primeira imagem é a capa');
  assert.deepEqual(det.publicacao, { instagram: { publicado: false, impedimento: null }, facebook: { publicado: false, impedimento: null } });

  // Reordenar e remover.
  const [a, b, c] = det.imagens;
  assert.equal((await api('PUT', `/api/posts/${p.id}/imagens/ordem`, { ids: [a, b] })).status, 400, 'precisa de todas');
  det = (await api('PUT', `/api/posts/${p.id}/imagens/ordem`, { ids: [c, a, b] })).dados;
  assert.deepEqual(det.imagens, [c, a, b]);
  assert.equal(det.arquivo_id, c);
  det = (await api('DELETE', `/api/posts/${p.id}/imagens/${b}`)).dados;
  assert.deepEqual(det.imagens, [c, a]);
  assert.equal((await api('GET', `/api/posts/${p.id}/imagens/${a}`)).tipo, 'image/jpeg');
  assert.equal((await api('GET', `/api/posts/${p.id}/imagens/${b}`)).status, 404);

  chamadas.length = 0;
  chamadasFb.length = 0;
  const r = await app.publicador.executar();
  assert.equal(r.publicados, 1);

  // Instagram: um contêiner por imagem e um contêiner de carrossel.
  const itens = chamadas.filter((x) => x.metodo === 'POST' && x.caminho === '/v23.0/1789/media' && x.corpo.is_carousel_item === 'true');
  assert.equal(itens.length, 2);
  const urls = itens.map((x) => /\/api\/publico\/posts\/(\d+)\/([0-9a-f]+)-(\d+)\.jpg$/.exec(x.corpo.image_url));
  assert.deepEqual(urls.map((m) => Number(m[3])), [c, a]);
  assert.equal((await fetch(`${base}/api/publico/posts/${urls[0][1]}/${urls[0][2]}-${urls[0][3]}.jpg`)).status, 200);
  assert.equal((await fetch(`${base}/api/publico/posts/${urls[0][1]}/${urls[0][2]}-${b}.jpg`)).status, 404, 'imagem removida não abre');
  const carrossel = chamadas.find((x) => x.corpo.media_type === 'CAROUSEL');
  assert.equal(carrossel.corpo.children, 'c1,c1');
  assert.equal(carrossel.corpo.caption, 'Legenda geral');

  // Facebook: sobe as fotos sem publicar e cria um post com todas.
  const fotos = chamadasFb.filter((x) => x.caminho === '/v23.0/p1/photos');
  assert.equal(fotos.length, 2);
  assert.ok(fotos.every((x) => x.corpo.published === 'false' && x.corpo.source.tipo === 'image/jpeg' && x.corpo.access_token === 'EAApagina0000000000000001'));
  const feed = chamadasFb.find((x) => x.caminho === '/v23.0/p1/feed');
  assert.equal(feed.corpo.message, 'Legenda do Face');
  const anexos = [0, 1].map((i) => JSON.parse(feed.corpo[`attached_media[${i}]`]).media_fbid);
  assert.ok(anexos.every((id) => /^f\d+$/.test(id)) && anexos[0] !== anexos[1], JSON.stringify(anexos));
  assert.equal(feed.corpo['attached_media[2]'], undefined);

  det = (await api('GET', `/api/posts/${p.id}`)).dados;
  assert.equal(det.publicacao_erro, null);
  assert.equal(det.status, 'publicado');
  assert.equal(det.publicacao.instagram.publicado, true);
  assert.equal(det.publicacao.facebook.link, 'https://facebook.com/p1_100');
  assert.equal(det.publicacao_erro, null);
});

test('uma rede falha e a outra publica: o post espera e mostra o motivo', async () => {
  const p = (await api('POST', '/api/posts', {
    titulo: 'Só texto', formato: 'texto', status: 'agendado', redes: ['instagram', 'facebook'], data: somarDias(hoje(), -1), publicar_auto: true, legenda: 'Bom dia!',
  })).dados;
  chamadasFb.length = 0;
  await app.publicador.executar();
  const det = (await api('GET', `/api/posts/${p.id}`)).dados;
  assert.equal(det.publicacao.facebook.publicado, true);
  assert.equal(chamadasFb.find((x) => x.caminho === '/v23.0/p1/feed').corpo.message, 'Bom dia!');
  assert.equal(det.publicacao.instagram.publicado, false);
  assert.equal(det.status, 'agendado', 'falta o Instagram');
  assert.match(det.publicacao_erro, /^Instagram: /);

  // Publicar agora só no Facebook de novo: já foi.
  assert.equal((await api('POST', `/api/posts/${p.id}/publicar`, { rede: 'facebook' })).status, 400);
  // Tirar o Instagram das redes e publicar: o post fica publicado.
  await api('PUT', `/api/posts/${p.id}`, { ...det, redes: ['facebook'] });
  assert.equal((await api('POST', `/api/posts/${p.id}/publicar`)).status, 400, 'nada pendente');
});

test('post só para o Facebook com uma foto, publicado na hora pelo botão', async () => {
  const jpg = `data:image/jpeg;base64,${JPG.toString('base64')}`;
  const p = (await api('POST', '/api/posts', { titulo: 'Foto', formato: 'post', redes: ['facebook'], legenda: 'Uma foto' })).dados;
  await api('POST', `/api/posts/${p.id}/imagens`, { arquivo: jpg });
  chamadasFb.length = 0;
  const r = await api('POST', `/api/posts/${p.id}/publicar`, { rede: 'facebook' });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.deepEqual(r.dados.publicadas, ['facebook']);
  assert.equal(r.dados.status, 'publicado');
  const foto = chamadasFb.find((x) => x.caminho === '/v23.0/p1/photos');
  assert.equal(foto.corpo.caption, 'Uma foto');
  assert.equal(foto.corpo.published, 'true');
  assert.match(r.dados.publicacao.facebook.link, /^https:\/\/facebook\.com\/p1_\d+$/);
});
