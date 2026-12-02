'use strict';

// Publicação em páginas do Facebook (API Graph oficial da Meta).
// - texto, uma foto ou várias fotos num mesmo post;
// - as fotos são enviadas direto do ERP (não precisa do ERP na internet, ao contrário do Instagram).
// O token é gerado pelo dono da página no Explorador da API Graph (ver FACEBOOK.md).

const { MAX_IMAGENS, imagensDoPost, legendaDaRede } = require('./midia');

const API = 'https://graph.facebook.com';
const VERSAO = 'v23.0';
const FORMATOS_PUBLICAVEIS = ['post', 'carrossel', 'texto'];

class ErroFacebook extends Error {}

function explicar(erro) {
  const e = erro || {};
  if (e.code === 190) return 'O acesso à página do Facebook expirou ou foi revogado. Conecte a página de novo com um token novo.';
  if (e.code === 10 || e.code === 200 || e.code === 3) {
    return `Permissão negada pelo Facebook: ${e.message}. O token precisa das permissões pages_manage_posts, pages_read_engagement e pages_show_list.`;
  }
  if (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613) return 'Limite de uso da API do Facebook atingido. O ERP tenta de novo mais tarde.';
  if (e.code === 506) return 'O Facebook recusou: este texto já foi publicado na página há pouco (post duplicado).';
  return e.error_user_msg || e.message || 'Erro desconhecido do Facebook';
}

function criarFacebook(db, { fetch = globalThis.fetch, log = console.log } = {}) {
  // params: campos de texto; arquivo: { campo, tipo, nome, bytes } para envio de foto (multipart).
  async function chamar(caminho, { token, metodo = 'GET', params = {}, arquivo } = {}) {
    const url = new URL(`${API}/${VERSAO}/${caminho}`);
    let init;
    if (metodo === 'GET') {
      for (const [k, val] of Object.entries(params)) if (val !== undefined && val !== null) url.searchParams.set(k, String(val));
      url.searchParams.set('access_token', token);
      init = { method: 'GET' };
    } else if (arquivo) {
      const corpo = new FormData();
      for (const [k, val] of Object.entries(params)) if (val !== undefined && val !== null) corpo.set(k, String(val));
      corpo.set('access_token', token);
      corpo.set(arquivo.campo, new Blob([arquivo.bytes], { type: arquivo.tipo }), arquivo.nome);
      init = { method: metodo, body: corpo };
    } else {
      const corpo = new URLSearchParams();
      for (const [k, val] of Object.entries(params)) if (val !== undefined && val !== null) corpo.set(k, String(val));
      corpo.set('access_token', token);
      init = { method: metodo, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: corpo.toString() };
    }
    let r;
    try {
      r = await fetch(url.toString(), init);
    } catch (e) {
      throw new ErroFacebook(`Sem conexão com o Facebook: ${e.message}`);
    }
    const dados = await r.json().catch(() => ({}));
    if (!r.ok || dados.error) {
      const err = new ErroFacebook(explicar(dados.error || { message: `Erro ${r.status}` }));
      err.codigo = dados.error?.code;
      throw err;
    }
    return dados;
  }

  // ---------- Conexão ----------
  // Aceita o token da página ou o token do usuário (aí lista as páginas dele e pega a escolhida).
  async function conectar(perfilId, token, { paginaId } = {}) {
    token = String(token || '').trim();
    if (!/^[A-Za-z0-9_|.-]{20,}$/.test(token)) throw new ErroFacebook('Cole o token de acesso gerado no Explorador da API Graph (um texto longo, sem espaços).');
    let pagina = null;
    try {
      // "category" só existe em páginas: se vier, o token já é de uma página.
      const eu = await chamar('me', { token, params: { fields: 'id,name,category' } });
      if (eu.category) pagina = { id: eu.id, name: eu.name, access_token: token };
    } catch (e) {
      if (e.codigo === 190) throw e;
    }
    if (!pagina) {
      const r = await chamar('me/accounts', { token, params: { fields: 'id,name,access_token', limit: 100 } });
      const paginas = (r.data || []).filter((p) => p.access_token);
      if (!paginas.length) throw new ErroFacebook('Esse token não dá acesso a nenhuma página. Ao gerar o token, marque a página e as permissões pages_manage_posts, pages_read_engagement e pages_show_list.');
      pagina = paginaId ? paginas.find((p) => String(p.id) === String(paginaId)) : paginas.length === 1 ? paginas[0] : null;
      if (!pagina) {
        if (paginaId) throw new ErroFacebook('A página escolhida não aparece para esse token.');
        return { escolher: paginas.map((p) => ({ id: p.id, nome: p.name })) };
      }
    }
    db.prepare(`UPDATE perfis_sociais SET token = ?, fb_page_id = ?, usuario = ?, rede = 'facebook', token_renovado_em = datetime('now'),
      sync_erro = NULL WHERE id = ?`).run(pagina.access_token, String(pagina.id), pagina.name.slice(0, 100), perfilId);
    log(`[Facebook] página "${pagina.name}" conectada`);
    return { pagina: pagina.name };
  }

  function desconectar(perfilId) {
    db.prepare('UPDATE perfis_sociais SET token = NULL, fb_page_id = NULL, token_renovado_em = NULL, sync_erro = NULL WHERE id = ?').run(perfilId);
  }

  // ---------- Publicação ----------
  function perfilDoPost(post) {
    return db.prepare(`SELECT * FROM perfis_sociais WHERE rede = 'facebook' AND token IS NOT NULL AND fb_page_id IS NOT NULL
      AND cliente_id IS ? ORDER BY id LIMIT 1`).get(post.cliente_id);
  }

  function impedimento(post) {
    const redes = JSON.parse(post.redes || '[]');
    if (!redes.includes('facebook')) return 'O post não está marcado para o Facebook.';
    if (!FORMATOS_PUBLICAVEIS.includes(post.formato)) return 'A publicação automática funciona para posts com imagem e só texto. Reels, vídeos e stories: publique pelo app.';
    const imagens = imagensDoPost(db, post.id);
    if (imagens.length > MAX_IMAGENS) return `Use no máximo ${MAX_IMAGENS} imagens por post.`;
    if (!imagens.length && !legendaDaRede(post, 'facebook').trim()) return 'Escreva a legenda ou adicione imagens para publicar no Facebook.';
    if (!perfilDoPost(post)) return 'Nenhuma página do Facebook conectada para este cliente. Conecte em Conteúdo → Resultados.';
    return null;
  }

  const arquivo = (id) => {
    const a = db.prepare('SELECT nome, tipo, conteudo FROM arquivos WHERE id = ?').get(id);
    return { campo: 'source', tipo: a.tipo, nome: a.nome || 'imagem.jpg', bytes: Buffer.from(a.conteudo) };
  };

  async function publicar(postId) {
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!post) throw new ErroFacebook('Post não encontrado');
    if (post.fb_post_id) throw new ErroFacebook('Este post já foi publicado no Facebook.');
    const motivo = impedimento(post);
    if (motivo) throw new ErroFacebook(motivo);
    const p = perfilDoPost(post);
    const imagens = imagensDoPost(db, post.id);
    const mensagem = legendaDaRede(post, 'facebook') || undefined;
    let idPost;
    if (imagens.length === 1) {
      const r = await chamar(`${p.fb_page_id}/photos`, { token: p.token, metodo: 'POST', params: { caption: mensagem, published: true }, arquivo: arquivo(imagens[0]) });
      idPost = r.post_id || r.id;
    } else if (imagens.length > 1) {
      // Várias fotos: sobe cada uma sem publicar e depois cria um único post com todas.
      const fotos = [];
      for (const id of imagens) {
        const r = await chamar(`${p.fb_page_id}/photos`, { token: p.token, metodo: 'POST', params: { published: false }, arquivo: arquivo(id) });
        fotos.push(r.id);
      }
      const params = { message: mensagem };
      fotos.forEach((id, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
      idPost = (await chamar(`${p.fb_page_id}/feed`, { token: p.token, metodo: 'POST', params })).id;
    } else {
      idPost = (await chamar(`${p.fb_page_id}/feed`, { token: p.token, metodo: 'POST', params: { message: mensagem } })).id;
    }
    let link = null;
    try { link = (await chamar(idPost, { token: p.token, params: { fields: 'permalink_url' } })).permalink_url || null; } catch { /* sem link */ }
    db.prepare('UPDATE posts SET fb_post_id = ?, fb_link = ?, link = COALESCE(link, ?) WHERE id = ?').run(idPost, link, link, post.id);
    log(`[Facebook] post #${post.id} publicado na página ${p.usuario}`);
    return { id: idPost, link };
  }

  return { conectar, desconectar, publicar, impedimento };
}

module.exports = { criarFacebook, ErroFacebook };
