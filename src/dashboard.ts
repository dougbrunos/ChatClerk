import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { join } from 'node:path'
import QRCode from 'qrcode'
import { z } from 'zod'
import type { Assistant, Responder } from './assistant.ts'
import { createAuth, HttpError, SESSION_DAYS } from './auth.ts'
import type { Account, Database, Language } from './database.ts'
import { toVoice } from './media.ts'
import { MODELS, isGemini } from './models.ts'
import { exchangeRates } from './rates.ts'
import type { WhatsApp } from './whatsapp.ts'

// Built by `npm run build`. Read once: only these files can ever be served.
const DIST = new URL('../dist/', import.meta.url)
const TYPES: Record<string, string> = { js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', svg: 'image/svg+xml' }
const PAGES = new Map([
  ['/', { type: 'text/html; charset=utf-8', body: readFileSync(new URL('index.html', DIST)) }],
  ...readdirSync(new URL('assets/', DIST)).map((name) => [`/assets/${name}`, {
    type: TYPES[name.split('.').at(-1)!] ?? 'application/octet-stream', body: readFileSync(new URL(`assets/${name}`, DIST)),
  }] as const),
])
const MAX_BODY = 1_000_000
const MAX_ATTACHMENT = 16_000_000 // encoded

const phone = z.string().regex(/^\d{10,15}$/, 'Use digits only, with country and area code. E.g. 5549999998888')
const SettingsBody = z.object({
  mode: z.enum(['off', 'test', 'on']),
  testNumbers: z.array(phone).max(50),
  teamNumber: z.union([phone, z.literal('')]),
  groups: z.array(z.object({
    id: z.number().int().positive(), name: z.string().trim().min(1).max(60), number: z.union([phone, z.literal('')]),
    topics: z.string().trim().min(1).max(300), members: z.array(z.number().int().positive()).max(200),
  })).max(30)
    .refine((all) => new Set(all.map((g) => g.name.toLowerCase())).size === all.length, 'Give each group a different name')
    .refine((all) => new Set(all.map((g) => g.id)).size === all.length, 'Invalid data'),
  language: z.enum(['pt', 'en']),
  dailyLimit: z.number().min(0).max(100_000),
})
const FileName = z.object({ name: z.string().regex(/^[\p{L}\p{N}_-]{1,60}\.md$/u, 'Invalid file name') })
const FileBody = FileName.extend({ content: z.string() })
const SignInBody = z.object({ username: z.string().max(200), password: z.string().max(200) })
const AccountBody = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/, 'The username needs 3 to 30 letters without accents, numbers, dots, dashes or underscores'),
  // Customers get it in bold, *like this*.
  name: z.string().trim().min(1).max(60).regex(/^[^*\p{Cc}]+$/u, 'The name cannot contain *'), role: z.enum(['admin', 'agent']), password: z.string().min(8, 'The password needs at least 8 characters').max(200),
})
const Id = z.object({ id: z.number().int() })
const ChatBody = z.object({ chat: z.string() })
const file = z.base64().transform((s) => Buffer.from(s, 'base64'))
const SendBody = z.object({
  chat: z.string(), text: z.string().trim().max(4000),
  // The dashboard turns every image into JPEG before sending it here.
  image: z.object({
    image: file.refine((b) => b.subarray(0, 3).toString('hex') === 'ffd8ff'), thumbnail: z.base64().max(20_000),
    width: z.number().int().positive(), height: z.number().int().positive(),
  }).optional(),
  recording: file.optional(),
}).refine((b) => b.text || b.image || b.recording)
const SimulationBody = z.object({
  history: z.array(z.object({ author: z.enum(['customer', 'bot']), text: z.string().min(1).max(4000) })).min(1).max(30),
})

async function readBody(req: IncomingMessage, max = MAX_BODY) {
  const chunks: Buffer[] = []
  let total = 0
  for await (const c of req) {
    total += c.length
    if (total > max) throw new Error('The file is too large')
    chunks.push(c)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/** Starter files nobody has edited follow the chosen language; anything edited is left alone. */
function translateTemplates(knowledge: string, from: Language, to: Language) {
  const templates = new URL('../templates/', import.meta.url)
  for (const name of readdirSync(new URL(`${from}/`, templates))) {
    const file = join(knowledge, name)
    if (existsSync(file) && readFileSync(file, 'utf8') === readFileSync(new URL(`${from}/${name}`, templates), 'utf8')) {
      writeFileSync(file, readFileSync(new URL(`${to}/${name}`, templates)))
    }
  }
}

/** What agents may use. Everything else, including what is added later, is for administrators. */
const FOR_AGENTS = new Set(['GET /api/state', 'GET /api/messages', 'GET /api/media', 'POST /api/send', 'POST /api/pause', 'POST /api/resume', 'POST /api/group'])
const COOKIE = 'chatclerk_session'

export function createDashboard(d: {
  password: string
  knowledge: string
  db: Database
  respond: Responder
  assistant: Pick<Assistant, 'sendAsTeam' | 'forget' | 'file'>
  whatsapp: Pick<WhatsApp, 'state' | 'logout'>
}) {
  const auth = createAuth(d.db, d.password)

  const routes: Record<string, (req: IncomingMessage, url: URL, account: Account) => unknown> = {
    'GET /api/state': async (_req, _url, account) => {
      const { qr, ...state } = d.whatsapp.state()
      const settings = d.db.settings()
      if (account.role === 'agent') {
        return { ...state, account, settings: { ...settings, testNumbers: [], teamNumber: '', groups: settings.groups.map((g) => ({ ...g, number: '' })) }, geminiKey: false, conversations: d.db.list() }
      }
      return {
        ...state,
        account,
        qr: qr && (await QRCode.toDataURL(qr, { width: 280, margin: 2 })),
        settings,
        geminiKey: !!process.env.GEMINI_API_KEY,
        conversations: d.db.list(),
      }
    },
    'GET /api/messages': (_req, url) => d.db.history(url.searchParams.get('chat') ?? '', 100),
    'GET /api/usage': (_req, url) => ({
      model: d.db.settings().model,
      apiKey: !!process.env.ANTHROPIC_API_KEY,
      ...d.db.usageSince(z.coerce.number().int().min(0).parse(url.searchParams.get('since')), url.searchParams.get('model')),
    }),
    'GET /api/rates': () => exchangeRates(),
    'PUT /api/settings': async (req) => {
      const { language, model } = d.db.settings()
      const settings = SettingsBody.extend({
        // MODEL in .env may be one that isn't on the list.
        model: z.string().refine((m) => m === model || MODELS.some(({ id }) => id === m), 'Invalid data')
          .refine((m) => m === model || !isGemini(m) || !!process.env.GEMINI_API_KEY, 'Gemini needs GEMINI_API_KEY in the .env file'),
      }).parse(await readBody(req))
      d.db.saveSettings(settings)
      if (settings.language !== language) translateTemplates(d.knowledge, language, settings.language)
    },
    'POST /api/send': async (req, _url, account) => {
      const { chat, text, image, recording } = SendBody.parse(await readBody(req, MAX_ATTACHMENT))
      await d.assistant.sendAsTeam(chat, text, recording ? { voice: await toVoice(recording) } : image, account)
    },
    'POST /api/pause': async (req, _url, account) => {
      const { chat } = ChatBody.parse(await readBody(req))
      d.db.pause(chat, Date.now() + 12 * 3_600_000, '', account.id)
    },
    'POST /api/resume': async (req) => d.db.pause(ChatBody.parse(await readBody(req)).chat, 0, ''),
    'POST /api/group': async (req) => {
      const { chat, group } = ChatBody.extend({ group: z.number().int() }).parse(await readBody(req))
      if (group && !d.db.settings().groups.some((g) => g.id === group)) throw new HttpError(400, 'Invalid data')
      d.db.setGroup(chat, group, true)
    },
    'POST /api/forget': async (req) => d.assistant.forget(ChatBody.parse(await readBody(req)).chat),
    'GET /api/gaps': () => d.db.gaps(),
    'DELETE /api/gap': async (req) => d.db.removeGap(Id.parse(await readBody(req)).id),
    'GET /api/accounts': () => d.db.accounts(),
    'POST /api/account': async (req) => auth.add(AccountBody.parse(await readBody(req))),
    'PUT /api/account': async (req) => auth.edit(AccountBody.partial({ password: true }).extend(Id.shape).parse(await readBody(req))),
    'DELETE /api/account': async (req) => d.db.removeAccount(Id.parse(await readBody(req)).id),
    'POST /api/logout': () => d.whatsapp.logout(),
    'POST /api/simulate': async (req) => d.respond(SimulationBody.parse(await readBody(req)).history),
    'GET /api/files': () =>
      readdirSync(d.knowledge).filter((f) => f.endsWith('.md')).sort()
        .map((name) => ({ name, content: readFileSync(join(d.knowledge, name), 'utf8') })),
    'PUT /api/file': async (req) => {
      const { name, content } = FileBody.parse(await readBody(req))
      writeFileSync(join(d.knowledge, name), content)
    },
    'DELETE /api/file': async (req) => rmSync(join(d.knowledge, FileName.parse(await readBody(req)).name), { force: true }),
  }

  return createServer(async (req, res) => {
    const sendJson = (status: number, data: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data ?? { ok: true }))
    }
    res.setHeader('cache-control', 'no-store')
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('content-security-policy',
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")

    // Browsers send the cookie on their own; requiring JSON stops other sites from abusing that (CSRF).
    if (req.method !== 'GET' && req.headers['content-type'] !== 'application/json') {
      return sendJson(415, { error: 'Send application/json' })
    }

    try {
      const url = new URL(req.url ?? '/', 'http://dashboard')
      const page = req.method === 'GET' && PAGES.get(url.pathname)
      if (page) {
        res.writeHead(200, { 'content-type': page.type })
        return res.end(page.body) // open to all: it is only the program, which is public anyway
      }
      const action = `${req.method} ${url.pathname}`
      const setCookie = (value: string, seconds: number) => res.setHeader('set-cookie',
        `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`)
      if (action === 'POST /api/sign-in') {
        const { username, password } = SignInBody.parse(await readBody(req, 10_000))
        setCookie(await auth.signIn(username, password), SESSION_DAYS * 24 * 3600)
        return sendJson(200, undefined)
      }
      const token = req.headers.cookie?.match(new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`))?.[1]
      const account = token && auth.accountOf(token)
      if (!token || !account) return sendJson(401, { error: 'Sign in again' })
      if (action === 'POST /api/sign-out') {
        auth.signOut(token)
        setCookie('', 0)
        return sendJson(200, undefined)
      }
      if (account.role !== 'admin' && !FOR_AGENTS.has(action)) return sendJson(403, { error: 'Only administrators can do this' })
      if (action === 'GET /api/media') {
        const id = url.searchParams.get('id') ?? ''
        const type = d.db.message(id)?.media
        const data = type && await d.assistant.file(id)
        if (!data) return sendJson(404, { error: 'Not found' })
        // Browsers only let people skip through audio that can be asked for in parts.
        const [, from, to] = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/) ?? []
        const start = Number(from ?? 0), end = Math.min(to ? Number(to) : Infinity, data.length - 1)
        const partial = from !== undefined && start <= end
        res.writeHead(partial ? 206 : 200, {
          'content-type': type, 'accept-ranges': 'bytes', ...(partial && { 'content-range': `bytes ${start}-${end}/${data.length}` }),
        })
        return res.end(partial ? data.subarray(start, end + 1) : data)
      }
      const route = routes[action]
      if (!route) return sendJson(404, { error: 'Not found' })
      sendJson(200, await route(req, url, account))
    } catch (e) {
      if (e instanceof z.ZodError) return sendJson(400, { error: e.issues[0]?.message ?? 'Invalid data' })
      if (e instanceof HttpError) return sendJson(e.status, { error: e.message })
      if (e instanceof SyntaxError) return sendJson(400, { error: 'Invalid JSON' })
      console.error('Dashboard error:', e)
      sendJson(500, { error: e instanceof Error ? e.message : 'Internal error' })
    }
  })
}
