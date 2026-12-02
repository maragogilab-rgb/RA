'use strict';

// Imagens e legendas dos posts, usadas por todas as redes na hora de publicar.

const MAX_IMAGENS = 10;

// Ids dos arquivos das imagens do post, na ordem (a primeira é a capa).
function imagensDoPost(db, postId) {
  return db.prepare('SELECT arquivo_id FROM post_imagens WHERE post_id = ? ORDER BY ordem, rowid').all(postId).map((r) => r.arquivo_id);
}

// Legenda própria da rede ou, se vazia, a legenda principal.
function legendaDaRede(post, rede, max = 5000) {
  let extra = {};
  try { extra = JSON.parse(post.legendas_rede || '{}'); } catch { /* ignora */ }
  return (extra[rede] || post.legenda || '').slice(0, max);
}

module.exports = { MAX_IMAGENS, imagensDoPost, legendaDaRede };
