import {
  DisconnectReason, extractMessageContent, generateMessageIDV2, isLidUser, isPnUser, jidDecode,
  jidNormalizedUser, makeWASocket, useMultiFileAuthState, type WAMessage, type WASocket,
} from 'baileys'
import { rmSync } from 'node:fs'
import { pino } from 'pino'
import type { Canal, Entrada } from './atendente.ts'

export type Estado = { conexao: 'conectando' | 'qr' | 'conectado' | 'substituido'; qr?: string; numero?: string }

const MIDIAS: Record<string, string> = {
  audioMessage: '[áudio]', stickerMessage: '[figurinha]', locationMessage: '[localização]',
  contactMessage: '[contato]', contactsArrayMessage: '[contatos]',
}

/** Texto legível da mensagem, ou undefined para o que não é conversa (reação, edição, enquete...). */
export function textoDe(msg: Pick<WAMessage, 'message'>): string | undefined {
  const c = extractMessageContent(msg.message)
  if (!c) return
  const texto = c.conversation || c.extendedTextMessage?.text ||
    c.buttonsResponseMessage?.selectedDisplayText || c.listResponseMessage?.title
  if (texto) return texto.slice(0, 4000)
  const comLegenda = (tipo: string, legenda?: string | null) => `[${tipo}] ${legenda ?? ''}`.trim().slice(0, 4000)
  if (c.imageMessage) return comLegenda('imagem', c.imageMessage.caption)
  if (c.videoMessage) return comLegenda('vídeo', c.videoMessage.caption)
  if (c.documentMessage) return comLegenda('documento', c.documentMessage.caption || c.documentMessage.fileName)
  for (const [tipo, rotulo] of Object.entries(MIDIAS)) if (c[tipo as keyof typeof c]) return rotulo
}

export function criarWhatsApp(
  pasta: string,
  ao: { mensagem(e: Entrada): void; conectado(): void; textoEnviado(id: string): string | undefined },
) {
  const logger = pino({ level: process.env.LOG_BAILEYS ?? 'silent' })
  let sock: WASocket | undefined
  let estado: Estado = { conexao: 'conectando' }
  let tentativas = 0
  let encerrado = false

  async function traduzir(s: WASocket, m: WAMessage): Promise<Entrada | undefined> {
    const jid = m.key.remoteJid
    // Só conversa individual: nada de grupo, status, canal ou lista.
    if (!jid || !m.key.id || !(isPnUser(jid) || isLidUser(jid))) return
    const texto = textoDe(m)
    if (!texto) return
    // O WhatsApp pode identificar a mesma pessoa por telefone ou por LID; a conversa usa o telefone.
    const pn = [jid, m.key.remoteJidAlt].find((j) => isPnUser(j ?? undefined)) ??
      (await s.signalRepository.lidMapping.getPNForLID(jid))
    return {
      id: m.key.id,
      chat: jidDecode(pn ?? undefined)?.user ?? jid,
      jid: jidNormalizedUser(jid),
      nome: m.key.fromMe ? undefined : (m.pushName ?? undefined),
      autor: m.key.fromMe ? 'equipe' : 'cliente',
      texto,
      quando: Number(m.messageTimestamp ?? 0) * 1000 || Date.now(),
    }
  }

  async function conectar() {
    if (encerrado) return
    // ponytail: credenciais em arquivos, bom para um número; muitos números pedem um banco.
    const { state, saveCreds } = await useMultiFileAuthState(pasta)
    const s = makeWASocket({
      auth: state,
      logger,
      markOnlineOnConnect: false, // o celular continua recebendo notificações
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      getMessage: async ({ id }) => {
        const texto = id ? ao.textoEnviado(id) : undefined
        return texto ? { conversation: texto } : undefined
      },
    })
    sock = s
    s.ev.on('creds.update', saveCreds)

    s.ev.on('messages.upsert', async ({ messages }) => {
      for (const m of messages) {
        try {
          const e = await traduzir(s, m)
          if (e) ao.mensagem(e)
        } catch (erro) {
          console.error('Mensagem ignorada por erro:', erro)
        }
      }
    })

    s.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
      if (qr) estado = { conexao: 'qr', qr }
      if (connection === 'open') {
        tentativas = 0
        estado = { conexao: 'conectado', numero: jidDecode(s.user?.id)?.user }
        console.log('WhatsApp conectado.')
        ao.conectado()
      }
      if (connection !== 'close') return
      const codigo = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode
      console.log(`WhatsApp desconectado (${codigo ?? 'sem código'}).`)
      if (codigo === DisconnectReason.connectionReplaced) {
        // Outra instância usa a mesma sessão: insistir faria as duas se derrubarem sem parar.
        estado = { conexao: 'substituido' }
        return
      }
      estado = { conexao: 'conectando' }
      if (codigo === DisconnectReason.loggedOut) rmSync(pasta, { recursive: true, force: true })
      const espera = codigo === DisconnectReason.restartRequired ? 0 : Math.min(2000 * 2 ** tentativas++, 60_000)
      setTimeout(tentar, espera)
    })
  }

  function tentar() {
    conectar().catch((e) => {
      console.error('Falha ao conectar:', e)
      setTimeout(tentar, Math.min(2000 * 2 ** tentativas++, 60_000))
    })
  }

  function pronto() {
    if (!sock || estado.conexao !== 'conectado') throw new Error('WhatsApp desconectado')
    return sock
  }

  const canal: Canal = {
    novoId: () => generateMessageIDV2(sock?.user?.id),
    async enviar(jid, texto, id) {
      await pronto().sendMessage(jid, { text: texto }, { messageId: id })
    },
    async digitando(jid) {
      await pronto().sendPresenceUpdate('composing', jid)
    },
    async avisar(numero, texto, id) {
      const s = pronto()
      const [achado] = (await s.onWhatsApp(numero.replace(/\D/g, ''))) ?? []
      if (!achado?.exists) throw new Error('o número da equipe não tem WhatsApp')
      await s.sendMessage(achado.jid, { text: texto }, { messageId: id })
    },
  }

  return {
    canal,
    iniciar: tentar,
    estado: () => estado,
    async sair() {
      await pronto().logout()
    },
    fechar() {
      encerrado = true
      sock?.end(undefined)
    },
  }
}

export type WhatsApp = ReturnType<typeof criarWhatsApp>
