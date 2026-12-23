import { createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { join } from 'node:path'
import QRCode from 'qrcode'
import { z } from 'zod'
import type { Responder } from './atendente.ts'
import type { Banco } from './banco.ts'
import type { WhatsApp } from './whatsapp.ts'

const HTML = readFileSync(new URL('../public/index.html', import.meta.url))
const LIMITE_CORPO = 1_000_000

const numero = z.string().regex(/^\d{10,15}$/, 'Use só dígitos, com DDI e DDD. Ex.: 5549999998888')
const Ajustes = z.object({
  modo: z.enum(['desligado', 'teste', 'ligado']),
  numerosTeste: z.array(numero).max(50),
  numeroEquipe: z.union([numero, z.literal('')]),
})
const Arquivo = z.object({ nome: z.string().regex(/^[\p{L}\p{N}_-]{1,60}\.md$/u, 'Nome de arquivo inválido'), conteudo: z.string() })
const Chat = z.object({ chat: z.string() })
const Simulacao = z.object({
  historico: z.array(z.object({ autor: z.enum(['cliente', 'robo']), texto: z.string().min(1).max(4000) })).min(1).max(30),
})

async function corpo(req: IncomingMessage) {
  const partes: Buffer[] = []
  let total = 0
  for await (const p of req) {
    total += p.length
    if (total > LIMITE_CORPO) throw new SyntaxError('corpo grande demais')
    partes.push(p)
  }
  return JSON.parse(Buffer.concat(partes).toString('utf8'))
}

const resumo = (s: string) => createHash('sha256').update(s).digest()

export function criarPainel(d: {
  senha: string
  conhecimento: string
  banco: Banco
  responder: Responder
  whatsapp: Pick<WhatsApp, 'estado' | 'sair'>
}) {
  const esperado = resumo(d.senha)

  const rotas: Record<string, (req: IncomingMessage, url: URL) => unknown> = {
    'GET /api/estado': async () => {
      const { qr, ...estado } = d.whatsapp.estado()
      return {
        ...estado,
        qr: qr && (await QRCode.toDataURL(qr, { width: 280, margin: 2 })),
        ajustes: d.banco.ajustes(),
        conversas: d.banco.lista(),
      }
    },
    'GET /api/mensagens': (_req, url) => d.banco.historico(url.searchParams.get('chat') ?? '', 100),
    'PUT /api/ajustes': async (req) => d.banco.gravarAjustes(Ajustes.parse(await corpo(req))),
    'POST /api/pausar': async (req) => {
      const { chat } = Chat.parse(await corpo(req))
      d.banco.pausar(chat, Date.now() + 12 * 3_600_000, '')
    },
    'POST /api/devolver': async (req) => d.banco.pausar(Chat.parse(await corpo(req)).chat, 0, ''),
    'POST /api/sair': () => d.whatsapp.sair(),
    'POST /api/simular': async (req) => d.responder(Simulacao.parse(await corpo(req)).historico),
    'GET /api/arquivos': () =>
      readdirSync(d.conhecimento).filter((f) => f.endsWith('.md')).sort()
        .map((nome) => ({ nome, conteudo: readFileSync(join(d.conhecimento, nome), 'utf8') })),
    'PUT /api/arquivo': async (req) => {
      const { nome, conteudo } = Arquivo.parse(await corpo(req))
      writeFileSync(join(d.conhecimento, nome), conteudo)
    },
  }

  return createServer(async (req, res) => {
    const responderJson = (status: number, dados: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(dados ?? { ok: true }))
    }
    res.setHeader('cache-control', 'no-store')
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('content-security-policy',
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")

    const [, credencial = ''] = (req.headers.authorization ?? '').split(' ')
    const senha = Buffer.from(credencial, 'base64').toString('utf8').replace(/^[^:]*:/, '')
    if (!timingSafeEqual(resumo(senha), esperado)) {
      res.setHeader('www-authenticate', 'Basic realm="ChatClerk", charset="UTF-8"')
      return responderJson(401, { erro: 'Senha incorreta' })
    }
    // O navegador reenvia a senha sozinho; exigir JSON impede que outro site use isso (CSRF).
    if (req.method !== 'GET' && req.headers['content-type'] !== 'application/json') {
      return responderJson(415, { erro: 'Envie application/json' })
    }

    try {
      const url = new URL(req.url ?? '/', 'http://painel')
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return res.end(HTML)
      }
      const rota = rotas[`${req.method} ${url.pathname}`]
      if (!rota) return responderJson(404, { erro: 'Não encontrado' })
      responderJson(200, await rota(req, url))
    } catch (e) {
      if (e instanceof z.ZodError) return responderJson(400, { erro: e.issues[0]?.message ?? 'Dados inválidos' })
      if (e instanceof SyntaxError) return responderJson(400, { erro: 'JSON inválido' })
      console.error('Erro no painel:', e)
      responderJson(500, { erro: e instanceof Error ? e.message : 'Erro interno' })
    }
  })
}
