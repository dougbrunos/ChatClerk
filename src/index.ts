import { chmodSync, cpSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createAssistant, signed } from './assistant.ts'
import { createDashboard } from './dashboard.ts'
import { openDatabase } from './database.ts'
import { createMediaStore } from './media.ts'
import { createResponder } from './responder.ts'
import { createTranscriber } from './transcribe.ts'
import { createWhatsApp } from './whatsapp.ts'

// Version 0.1.0 used Portuguese names for variables and files: keep existing installs working.
for (const [old, current] of [['DADOS', 'DATA_DIR'], ['PORTA', 'PORT'], ['MODELO', 'MODEL'], ['PAINEL_SENHA', 'DASHBOARD_PASSWORD']] as const) {
  if (process.env[old]) process.env[current] ||= process.env[old]
}
// Before touching any file: without a password, nothing starts.
const password = process.env.DASHBOARD_PASSWORD ?? ''
if (password.length < 8) {
  console.error('Set DASHBOARD_PASSWORD in the .env file, with at least 8 characters, and start ChatClerk again. It is the password of the "admin" user.')
  process.exit(1)
}
// The programs ChatClerk runs (Claude Code, ffmpeg) inherit the environment and have no use for it.
delete process.env.DASHBOARD_PASSWORD
delete process.env.PAINEL_SENHA

function renameOld(old: string, current: string) {
  if (existsSync(old) && !existsSync(current)) renameSync(old, current)
}
if (!process.env.DATA_DIR) renameOld('dados', 'data')

const dataDir = resolve(process.env.DATA_DIR || 'data')
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3333)
const knowledge = join(dataDir, 'knowledge')

mkdirSync(dataDir, { recursive: true })
chmodSync(dataDir, 0o700) // WhatsApp session and customer conversations
renameOld(join(dataDir, 'conhecimento'), knowledge)
renameOld(join(knowledge, 'empresa.md'), join(knowledge, 'company.md'))
renameOld(join(knowledge, 'instrucoes.md'), join(knowledge, 'instructions.md'))
renameOld(join(dataDir, 'vazio'), join(dataDir, 'empty'))

const db = openDatabase(join(dataDir, 'chatclerk.db'), process.env.MODEL || undefined)
if (!existsSync(knowledge)) {
  cpSync(new URL(`../templates/${db.settings().language}`, import.meta.url), knowledge, { recursive: true })
}
const respond = createResponder(dataDir, db.settings, (call) => db.addUsage(call))
const whatsapp = createWhatsApp(join(dataDir, 'whatsapp'), {
  message: (m) => assistant.receive(m),
  connected: () => assistant.resume(),
  sentText: (id) => {
    const m = db.message(id)
    return !m || m.media ? undefined : signed(m.text, m.sender)
  },
})
const { TRANSCRIPTION_URL, TRANSCRIPTION_KEY, TRANSCRIPTION_MODEL, TRANSCRIPTION_LANGUAGE } = process.env
const assistant = createAssistant(db, respond, whatsapp.channel, createMediaStore(join(dataDir, 'media')), {
  transcribe: createTranscriber(TRANSCRIPTION_URL, TRANSCRIPTION_KEY, TRANSCRIPTION_MODEL || undefined, TRANSCRIPTION_LANGUAGE),
})
const dashboard = createDashboard({ password, knowledge, db, respond, assistant, whatsapp })

dashboard.listen(port, host, () => console.log(`ChatClerk dashboard: http://localhost:${port} (name: admin)`))
whatsapp.start()

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    assistant.stop()
    whatsapp.close()
    db.close()
    process.exit(0)
  })
}
