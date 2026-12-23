import { DatabaseSync } from 'node:sqlite'

export type Autor = 'cliente' | 'robo' | 'equipe'
export type Mensagem = { id: string; chat: string; autor: Autor; texto: string; quando: number }
export type Conversa = { chat: string; jid: string; nome: string; pausado_ate: number; motivo: string }
export type Modo = 'desligado' | 'teste' | 'ligado'
export type Ajustes = { modo: Modo; numerosTeste: string[]; numeroEquipe: string }

const PADRAO: Ajustes = { modo: 'desligado', numerosTeste: [], numeroEquipe: '' }

export function abrirBanco(arquivo: string) {
  const db = new DatabaseSync(arquivo)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS conversas (
      chat TEXT PRIMARY KEY, jid TEXT NOT NULL, nome TEXT NOT NULL DEFAULT '',
      pausado_ate INTEGER NOT NULL DEFAULT 0, motivo TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS mensagens (
      id TEXT PRIMARY KEY, chat TEXT NOT NULL REFERENCES conversas(chat),
      autor TEXT NOT NULL, texto TEXT NOT NULL, quando INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS mensagens_chat ON mensagens (chat, quando);
    CREATE TABLE IF NOT EXISTS ajustes (id INTEGER PRIMARY KEY CHECK (id = 1), valor TEXT NOT NULL);
  `)

  const q = {
    conversa: db.prepare('SELECT * FROM conversas WHERE chat = ?'),
    tocar: db.prepare(`INSERT INTO conversas (chat, jid, nome) VALUES (?, ?, ?)
      ON CONFLICT (chat) DO UPDATE SET jid = excluded.jid, nome = COALESCE(NULLIF(excluded.nome, ''), nome)`),
    salvar: db.prepare('INSERT OR IGNORE INTO mensagens (id, chat, autor, texto, quando) VALUES (?, ?, ?, ?, ?)'),
    apagar: db.prepare('DELETE FROM mensagens WHERE id = ?'),
    texto: db.prepare('SELECT texto FROM mensagens WHERE id = ?'),
    historico: db.prepare(`SELECT * FROM (SELECT *, rowid AS n FROM mensagens WHERE chat = ?
      ORDER BY quando DESC, n DESC LIMIT ?) ORDER BY quando, n`),
    pausar: db.prepare('UPDATE conversas SET pausado_ate = ?, motivo = ? WHERE chat = ?'),
    respostas: db.prepare("SELECT count(*) AS n FROM mensagens WHERE chat = ? AND autor = 'robo' AND quando > ?"),
    lista: db.prepare(`SELECT c.*, m.texto AS ultima, m.autor AS ultimo_autor, max(m.quando) AS quando
      FROM conversas c JOIN mensagens m USING (chat) GROUP BY c.chat ORDER BY quando DESC LIMIT 200`),
    lerAjustes: db.prepare('SELECT valor FROM ajustes WHERE id = 1'),
    gravarAjustes: db.prepare(`INSERT INTO ajustes (id, valor) VALUES (1, ?)
      ON CONFLICT (id) DO UPDATE SET valor = excluded.valor`),
  }

  return {
    fechar: () => db.close(),
    conversa: (chat: string) => q.conversa.get(chat) as Conversa | undefined,
    tocar: (chat: string, jid: string, nome = '') => void q.tocar.run(chat, jid, nome),
    /** Devolve false quando a mensagem já existia. */
    salvar: (m: Mensagem) => q.salvar.run(m.id, m.chat, m.autor, m.texto, m.quando).changes === 1,
    apagar: (id: string) => void q.apagar.run(id),
    texto: (id: string) => (q.texto.get(id) as { texto: string } | undefined)?.texto,
    historico: (chat: string, limite = 30) => q.historico.all(chat, limite) as unknown as Mensagem[],
    pausar: (chat: string, ate: number, motivo: string) => void q.pausar.run(ate, motivo, chat),
    respostasDesde: (chat: string, desde: number) => (q.respostas.get(chat, desde) as { n: number }).n,
    lista: () => q.lista.all() as unknown as (Conversa & { ultima: string; ultimo_autor: Autor; quando: number })[],
    ajustes: (): Ajustes => {
      const linha = q.lerAjustes.get() as { valor: string } | undefined
      return linha ? { ...PADRAO, ...JSON.parse(linha.valor) } : PADRAO
    },
    gravarAjustes: (a: Ajustes) => void q.gravarAjustes.run(JSON.stringify(a)),
  }
}

export type Banco = ReturnType<typeof abrirBanco>
