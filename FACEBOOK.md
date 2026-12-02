# Ligar a página do Facebook ao ERP

Com a página conectada, o ERP **publica sozinho** os posts em "Agendado" marcados para o Facebook,
na data e no horário escolhidos:

- **só texto** (formato "Só texto");
- **uma foto** (formato Post);
- **várias fotos num mesmo post** (até 10, formato Carrossel).

As fotos são enviadas direto pelo ERP, então funciona **também com o ERP no computador** (diferente do Instagram,
que precisa do ERP na internet). Os números da página continuam sendo lançados à mão em Resultados.

Leva uns 5 minutos, uma vez só por página.

## 1. App na Meta

Use o mesmo app criado para o Instagram ([INSTAGRAM.md](INSTAGRAM.md)) ou crie um em
**https://developers.facebook.com → Meus apps → Criar app**. Para as suas próprias páginas não precisa enviar
o app para análise da Meta.

## 2. Gerar o token

1. Abra o **Explorador da API Graph**: https://developers.facebook.com/tools/explorer/
2. À direita, escolha o seu app em **Aplicativo da Meta**.
3. Em **Permissões**, adicione: `pages_manage_posts`, `pages_read_engagement` e `pages_show_list`.
4. Clique em **Generate Access Token**, entre com o Facebook de quem administra a página e marque a página (ou as páginas).
5. **Para o acesso não vencer:** clique no ícone ⓘ ao lado do token → **Abrir na Ferramenta de token de acesso** →
   **Estender token de acesso**. Copie o token novo (começa com `EAA…`).
   Com o token estendido, o acesso da página não expira (a não ser que você troque a senha ou tire a permissão).

## 3. Colar no ERP

**Conteúdo → Resultados → Novo perfil** (rede Facebook, escolha o cliente ou "Da própria agência")
→ **Conectar Facebook** → cole o token → **Conectar**. Se o token der acesso a várias páginas, o ERP pergunta qual é.

Para páginas de clientes, crie um perfil ligado ao cliente e conecte com a página dele. O ERP publica cada post
na página do cliente do post.

## Publicar

No post: marque **Facebook** em "Onde publicar", adicione as imagens, marque **Publicar sozinho** e deixe em **Agendado**
com data e horário. Legenda própria para o Facebook é opcional (sem ela, vai a legenda principal).

Também dá para clicar em **Publicar agora no Facebook** dentro do post.

Se o post estiver marcado para Instagram e Facebook, o ERP publica nos dois. Se uma rede falhar, a outra é publicada
assim mesmo; o motivo da falha aparece no post e o ERP tenta de novo até 3 vezes (ao salvar o post, as tentativas recomeçam).
O post só passa para "Publicado" quando sair nas duas redes.

Reels, vídeos e stories: publique pelo app.
