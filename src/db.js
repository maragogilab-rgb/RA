'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

// Valores monetários são armazenados em centavos (INTEGER) para evitar erros de arredondamento.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS configuracoes (
  chave TEXT PRIMARY KEY,
  valor TEXT
);

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL DEFAULT 'usuario' CHECK (papel IN ('admin', 'usuario')),
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  documento TEXT,
  email TEXT,
  telefone TEXT,
  endereco TEXT,
  cidade TEXT,
  uf TEXT,
  observacoes TEXT,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fornecedores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  documento TEXT,
  email TEXT,
  telefone TEXT,
  endereco TEXT,
  cidade TEXT,
  uf TEXT,
  observacoes TEXT,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS servicos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  descricao TEXT,
  categoria TEXT,
  unidade TEXT NOT NULL DEFAULT 'projeto',
  preco INTEGER NOT NULL DEFAULT 0,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Um projeto nasce como proposta; ao ser aprovado vira job e gera as contas a receber.
CREATE TABLE IF NOT EXISTS projetos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  titulo TEXT NOT NULL,
  descricao TEXT,
  status TEXT NOT NULL DEFAULT 'proposta'
    CHECK (status IN ('proposta', 'aprovado', 'producao', 'revisao', 'entregue', 'recusado', 'cancelado')),
  data TEXT NOT NULL,
  validade TEXT,
  prazo_entrega TEXT,
  data_aprovacao TEXT,
  data_entrega TEXT,
  subtotal INTEGER NOT NULL DEFAULT 0,
  desconto INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  forma_pagamento TEXT,
  parcelas INTEGER NOT NULL DEFAULT 1,
  primeiro_vencimento TEXT,
  condicoes TEXT,
  observacoes TEXT,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS projeto_itens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE,
  servico_id INTEGER REFERENCES servicos(id),
  descricao TEXT NOT NULL,
  quantidade REAL NOT NULL,
  preco_unitario INTEGER NOT NULL,
  subtotal INTEGER NOT NULL
);

-- Contratos recorrentes (fee mensal): geram uma cobrança por mês de competência.
CREATE TABLE IF NOT EXISTS contratos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  descricao TEXT NOT NULL,
  valor INTEGER NOT NULL,
  dia_vencimento INTEGER NOT NULL DEFAULT 10 CHECK (dia_vencimento BETWEEN 1 AND 28),
  inicio TEXT NOT NULL,
  fim TEXT,
  ativo INTEGER NOT NULL DEFAULT 1,
  observacoes TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS lancamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL CHECK (tipo IN ('receber', 'pagar')),
  descricao TEXT NOT NULL,
  categoria TEXT,
  valor INTEGER NOT NULL,
  vencimento TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'pago', 'cancelado')),
  pago_em TEXT,
  valor_pago INTEGER,
  origem TEXT NOT NULL DEFAULT 'manual',
  cliente_id INTEGER REFERENCES clientes(id),
  fornecedor_id INTEGER REFERENCES fornecedores(id),
  projeto_id INTEGER REFERENCES projetos(id),
  contrato_id INTEGER REFERENCES contratos(id),
  competencia TEXT,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Notas fiscais de serviço (NFS-e).
CREATE TABLE IF NOT EXISTS notas_fiscais (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  referencia TEXT NOT NULL UNIQUE,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  servico_id INTEGER REFERENCES servicos(id),
  projeto_id INTEGER REFERENCES projetos(id),
  lancamento_id INTEGER REFERENCES lancamentos(id),
  discriminacao TEXT NOT NULL,
  valor_servicos INTEGER NOT NULL,
  aliquota REAL NOT NULL DEFAULT 0,
  valor_iss INTEGER NOT NULL DEFAULT 0,
  iss_retido INTEGER NOT NULL DEFAULT 0,
  item_lista_servico TEXT,
  codigo_tributario_municipio TEXT,
  codigo_nbs TEXT,
  cnae TEXT,
  status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'processando', 'emitida', 'erro', 'cancelada')),
  provedor TEXT NOT NULL DEFAULT 'manual',
  numero TEXT,
  codigo_verificacao TEXT,
  data_emissao TEXT,
  url_pdf TEXT,
  url_xml TEXT,
  mensagem TEXT,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Agenda de eventos, gravações e coberturas.
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT NOT NULL,
  tipo TEXT,
  data TEXT NOT NULL,
  hora TEXT,
  local TEXT,
  cliente_id INTEGER REFERENCES clientes(id),
  cliente_texto TEXT,
  projeto_id INTEGER REFERENCES projetos(id),
  notas TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tarefas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT NOT NULL,
  prazo TEXT,
  prioridade TEXT NOT NULL DEFAULT 'media' CHECK (prioridade IN ('alta', 'media', 'baixa')),
  responsavel_id INTEGER REFERENCES usuarios(id),
  feito INTEGER NOT NULL DEFAULT 0,
  feito_em TEXT,
  projeto_id INTEGER REFERENCES projetos(id),
  cliente_id INTEGER REFERENCES clientes(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Arquivos anexados (ex.: PDF da nota fiscal), guardados no próprio banco.
CREATE TABLE IF NOT EXISTS arquivos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL,
  tamanho INTEGER NOT NULL,
  conteudo BLOB NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Conteúdo para redes sociais: cada post passa por ideia → produção → aprovação → agendado → publicado.
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT NOT NULL,
  cliente_id INTEGER REFERENCES clientes(id),
  formato TEXT NOT NULL DEFAULT 'post',
  status TEXT NOT NULL DEFAULT 'ideia' CHECK (status IN ('ideia', 'producao', 'aprovacao', 'agendado', 'publicado')),
  redes TEXT NOT NULL DEFAULT '[]',
  legenda TEXT,
  legendas_rede TEXT NOT NULL DEFAULT '{}',
  data TEXT,
  hora TEXT,
  responsavel_id INTEGER REFERENCES usuarios(id),
  arquivo_id INTEGER REFERENCES arquivos(id),
  link TEXT,
  notas TEXT,
  ordem REAL NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Resultado de cada post publicado, por rede (preenchido à mão a partir do app da rede).
CREATE TABLE IF NOT EXISTS post_metricas (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  rede TEXT NOT NULL,
  alcance INTEGER NOT NULL DEFAULT 0,
  visualizacoes INTEGER NOT NULL DEFAULT 0,
  curtidas INTEGER NOT NULL DEFAULT 0,
  comentarios INTEGER NOT NULL DEFAULT 0,
  compartilhamentos INTEGER NOT NULL DEFAULT 0,
  salvos INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (post_id, rede)
);

-- Perfis nas redes (da agência ou dos clientes) e a evolução dos números ao longo do tempo.
CREATE TABLE IF NOT EXISTS perfis_sociais (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER REFERENCES clientes(id),
  rede TEXT NOT NULL,
  usuario TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS perfil_numeros (
  perfil_id INTEGER NOT NULL REFERENCES perfis_sociais(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  seguidores INTEGER,
  alcance INTEGER,
  visualizacoes INTEGER,
  interacoes INTEGER,
  visitas INTEGER,
  cliques INTEGER,
  PRIMARY KEY (perfil_id, data)
);

-- Imagens do post (carrossel). A primeira (menor ordem) é a capa, espelhada em posts.arquivo_id.
CREATE TABLE IF NOT EXISTS post_imagens (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  arquivo_id INTEGER NOT NULL REFERENCES arquivos(id),
  ordem REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (post_id, arquivo_id)
);

CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status, ordem);
CREATE INDEX IF NOT EXISTS idx_posts_data ON posts(data);

CREATE INDEX IF NOT EXISTS idx_eventos_data ON eventos(data);
CREATE INDEX IF NOT EXISTS idx_tarefas_prazo ON tarefas(feito, prazo);

-- Registro de dados importados de outros sistemas (evita duplicar ao importar de novo).
CREATE TABLE IF NOT EXISTS ids_externos (
  origem TEXT NOT NULL,
  id_externo TEXT NOT NULL,
  tabela TEXT NOT NULL,
  id_local INTEGER NOT NULL,
  PRIMARY KEY (origem, tabela, id_externo)
);

-- Conversas do robô de atendimento do WhatsApp (uma por número; chave = DDD + 8 últimos dígitos).
CREATE TABLE IF NOT EXISTS whatsapp_conversas (
  chave TEXT PRIMARY KEY,
  cliente_id INTEGER REFERENCES clientes(id) ON DELETE CASCADE,
  etapa TEXT NOT NULL,
  dados TEXT,
  invalidas INTEGER NOT NULL DEFAULT 0,
  ultima_resposta TEXT,
  ultima_resposta_em TEXT,
  atualizado_em TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projetos_status ON projetos(status);
CREATE INDEX IF NOT EXISTS idx_lanc_venc ON lancamentos(vencimento);
CREATE INDEX IF NOT EXISTS idx_lanc_status ON lancamentos(tipo, status);
`;

// Índices que dependem de colunas adicionadas por migração.
const INDICES_POS_MIGRACAO = `
CREATE INDEX IF NOT EXISTS idx_lanc_projeto ON lancamentos(projeto_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_projetos_token ON projetos(token_publico) WHERE token_publico IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notas_lancamento ON notas_fiscais(lancamento_id);
CREATE INDEX IF NOT EXISTS idx_notas_status ON notas_fiscais(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_ig ON posts(ig_media_id) WHERE ig_media_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_lanc_competencia ON lancamentos(contrato_id, competencia) WHERE contrato_id IS NOT NULL;
`;

// Colunas acrescentadas depois da criação das tabelas; bancos antigos recebem-nas automaticamente.
const COLUNAS_EXTRAS = {
  lancamentos: {
    area: 'TEXT',
    origem: "TEXT NOT NULL DEFAULT 'manual'",
    projeto_id: 'INTEGER REFERENCES projetos(id)',
    contrato_id: 'INTEGER REFERENCES contratos(id)',
    competencia: 'TEXT',
  },
  contratos: {
    area: 'TEXT',
  },
  notas_fiscais: {
    arquivo_id: 'INTEGER REFERENCES arquivos(id)',
    // 1 = criada pela emissão automática.
    automatica: 'INTEGER NOT NULL DEFAULT 0',
    // API usada na Focus NFe: 'nfse' (prefeitura) ou 'nfsen' (NFS-e Nacional).
    api: 'TEXT',
    // XML oficial da NFS-e devolvido pelo governo (NFS-e Nacional).
    xml_nfse: 'TEXT',
  },
  // Dados exigidos pela NFS-e para o tomador do serviço.
  clientes: {
    tipo_pessoa: "TEXT NOT NULL DEFAULT 'PJ'",
    nome_fantasia: 'TEXT',
    inscricao_municipal: 'TEXT',
    inscricao_estadual: 'TEXT',
    cep: 'TEXT',
    logradouro: 'TEXT',
    numero: 'TEXT',
    complemento: 'TEXT',
    bairro: 'TEXT',
    codigo_municipio: 'TEXT',
    servico_padrao_id: 'INTEGER REFERENCES servicos(id)',
    email_nf: 'TEXT',
    contato: 'TEXT',
    // Relacionamento (funil comercial).
    relacao: "TEXT NOT NULL DEFAULT 'cliente'",
    segmento: 'TEXT',
    estagio: 'TEXT',
    classificacao: 'TEXT',
    origem: 'TEXT',
    prazo_faturamento: 'TEXT',
    proximo_contato: 'TEXT',
  },
  fornecedores: {
    tipo_pessoa: "TEXT NOT NULL DEFAULT 'PJ'",
    chave_pix: 'TEXT',
    cep: 'TEXT',
    logradouro: 'TEXT',
    numero: 'TEXT',
    complemento: 'TEXT',
    bairro: 'TEXT',
    codigo_municipio: 'TEXT',
  },
  // Campos usados no documento de orçamento.
  projetos: {
    area: 'TEXT',
    parceiro_id: 'INTEGER REFERENCES clientes(id)',
    comissao_pct: 'REAL',
    token_publico: 'TEXT',
    pagamento_texto: 'TEXT',
    termos: 'TEXT',
    categoria: 'TEXT',
    prazo_texto: 'TEXT',
    condicoes_titulo: 'TEXT',
  },
  projeto_itens: {
    detalhe: 'TEXT',
    medida: 'TEXT',
  },
  // Integração com o Instagram.
  posts: {
    publicar_auto: 'INTEGER NOT NULL DEFAULT 0',
    ig_media_id: 'TEXT',
    publicacao_erro: 'TEXT',
    publicacao_tentativas: 'INTEGER NOT NULL DEFAULT 0',
    imagem_token: 'TEXT',
    // Facebook (página).
    fb_post_id: 'TEXT',
    fb_link: 'TEXT',
  },
  perfis_sociais: {
    token: 'TEXT',
    ig_user_id: 'TEXT',
    token_renovado_em: 'TEXT',
    sincronizado_em: 'TEXT',
    sync_erro: 'TEXT',
    fb_page_id: 'TEXT',
  },
  // Enquadramento fiscal do serviço.
  servicos: {
    item_lista_servico: 'TEXT',
    codigo_tributario_municipio: 'TEXT',
    codigo_nbs: 'TEXT',
    cnae: 'TEXT',
    aliquota_iss: 'REAL',
  },
};

function migrar(db) {
  for (const [tabela, novas] of Object.entries(COLUNAS_EXTRAS)) {
    const colunas = new Set(db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name));
    for (const [nome, def] of Object.entries(novas)) {
      if (!colunas.has(nome)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${nome} ${def}`);
    }
  }
}

function abrir(arquivo) {
  if (arquivo !== ':memory:') {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  }
  const db = new DatabaseSync(arquivo);
  db.exec('PRAGMA foreign_keys = ON;');
  if (arquivo !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  migrar(db);
  db.exec(INDICES_POS_MIGRACAO);
  // Posts antigos tinham só a capa: ela vira a primeira imagem do post.
  db.exec(`INSERT INTO post_imagens (post_id, arquivo_id, ordem)
    SELECT p.id, p.arquivo_id, 1 FROM posts p
    WHERE p.arquivo_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM post_imagens i WHERE i.post_id = p.id)`);
  return db;
}

// Executa fn dentro de uma transação; desfaz tudo se fn lançar exceção.
function transacao(db, fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { abrir, transacao };
