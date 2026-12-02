'use strict';

// Publicador: na data e horário marcados, publica os posts em "Agendado" com "Publicar sozinho" ligado
// em cada rede escolhida que o ERP sabe publicar (Instagram e Facebook).
// Quando todas essas redes estiverem publicadas, o post passa para "Publicado".

const { agoraLocal } = require('./instagram');

const MAX_TENTATIVAS = 3;
const NOMES = { instagram: 'Instagram', facebook: 'Facebook' };
const CAMPO_ID = { instagram: 'ig_media_id', facebook: 'fb_post_id' };

function criarPublicador(db, { redes, log = console.log }) {
  let timer = null;
  let emAndamento = null;

  const redesDoPost = (post) => JSON.parse(post.redes || '[]').filter((r) => redes[r]);
  const pendentes = (post) => redesDoPost(post).filter((r) => !post[CAMPO_ID[r]]);

  // Situação de cada rede publicável do post, para mostrar na tela.
  function situacao(post) {
    const out = {};
    for (const r of redesDoPost(post)) {
      out[r] = post[CAMPO_ID[r]]
        ? { publicado: true, link: r === 'facebook' ? post.fb_link : post.link }
        : { publicado: false, impedimento: redes[r].impedimento(post) };
    }
    return out;
  }

  // Publica nas redes pendentes (ou só nas pedidas). Erros de uma rede não impedem as outras.
  async function publicar(postId, { somente } = {}) {
    let post = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!post) throw new Error('Post não encontrado');
    const alvo = pendentes(post).filter((r) => !somente || somente.includes(r));
    const publicadas = [];
    const erros = {};
    for (const r of alvo) {
      try {
        await redes[r].publicar(post.id);
        publicadas.push(r);
      } catch (e) {
        erros[r] = e;
        log(`[${NOMES[r]}] post #${post.id} não publicado: ${e.message}`);
      }
    }
    post = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    const falhas = Object.entries(erros);
    if (falhas.length) {
      db.prepare('UPDATE posts SET publicacao_erro = ?, publicacao_tentativas = publicacao_tentativas + 1 WHERE id = ?')
        .run(falhas.map(([r, e]) => `${NOMES[r]}: ${e.message}`).join(' | ').slice(0, 1000), post.id);
    } else if (publicadas.length) {
      db.prepare('UPDATE posts SET publicacao_erro = NULL WHERE id = ?').run(post.id);
    }
    if (publicadas.length && !pendentes(post).length) {
      const agora = agoraLocal();
      db.prepare(`UPDATE posts SET status = 'publicado', data = COALESCE(data, ?), hora = COALESCE(hora, ?) WHERE id = ?`)
        .run(agora.slice(0, 10), agora.slice(11), post.id);
    }
    return { publicadas, erros };
  }

  async function ciclo() {
    const agora = agoraLocal();
    const vencidos = db.prepare(`SELECT * FROM posts WHERE status = 'agendado' AND publicar_auto = 1
      AND publicacao_tentativas < ? AND data IS NOT NULL AND (data || ' ' || COALESCE(hora, '09:00')) <= ? ORDER BY data, hora LIMIT 20`).all(MAX_TENTATIVAS, agora);
    let publicados = 0;
    for (const post of vencidos) {
      if (!pendentes(post).length) continue;
      const r = await publicar(post.id);
      if (r.publicadas.length) publicados++;
    }
    return { publicados };
  }

  function executar() {
    if (!emAndamento) emAndamento = ciclo().finally(() => { emAndamento = null; });
    return emAndamento;
  }
  const seguro = () => executar().catch((e) => log(`[Publicador] erro no ciclo: ${e.message}`));

  return {
    publicar, situacao, executar,
    iniciar(intervaloMs = 60 * 1000) {
      if (timer) return;
      timer = setInterval(seguro, intervaloMs);
      timer.unref?.();
      setTimeout(seguro, 10000).unref?.();
    },
    parar() { clearInterval(timer); timer = null; },
  };
}

module.exports = { criarPublicador, MAX_TENTATIVAS };
