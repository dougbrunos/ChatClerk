import type { Autor, Banco, Mensagem } from './banco.ts'

export type Resposta = { resposta: string; transferir: boolean; motivo: string }
export type Responder = (historico: Pick<Mensagem, 'autor' | 'texto'>[]) => Promise<Resposta>
export type Entrada = Mensagem & { jid: string; nome?: string; autor: Exclude<Autor, 'robo'> }
export type Canal = {
  novoId(): string
  enviar(jid: string, texto: string, id: string): Promise<void>
  digitando(jid: string): Promise<void>
  avisar(numero: string, texto: string, id: string): Promise<void>
}

const MINUTO = 60_000
const HORA = 60 * MINUTO
/** Mensagem mais velha que isso (o ChatClerk estava fora do ar) entra no histórico, mas fica para a equipe. */
const VALIDADE = 10 * MINUTO
const MAX_POR_HORA = 20
const MAX_SIMULTANEAS = 2

/** Só dígitos e, no Brasil, sem o nono dígito: o WhatsApp usa as duas formas para o mesmo celular. */
export function normalizar(numero: string) {
  return numero.replace(/\D/g, '').replace(/^(55\d{2})9(\d{8})$/, '$1$2')
}

export function criarAtendente(
  banco: Banco,
  responder: Responder,
  canal: Canal,
  { esperaMs = 6000, horasPausa = 12 } = {},
) {
  const timers = new Map<string, NodeJS.Timeout>()
  const ocupados = new Set<string>()
  const fila: (() => void)[] = []
  const avisos = new Set<string>()
  let ativas = 0

  const pausada = (chat: string) => (banco.conversa(chat)?.pausado_ate ?? 0) > Date.now()

  function atende(chat: string) {
    const a = banco.ajustes()
    // No teste vale a lista, mesmo que inclua o número dos avisos: quem testa sozinho usa o mesmo nos dois.
    if (a.modo === 'teste') return a.numerosTeste.some((n) => normalizar(n) === normalizar(chat))
    if (a.numeroEquipe && normalizar(a.numeroEquipe) === normalizar(chat)) return false
    return a.modo === 'ligado'
  }

  async function comVaga<T>(f: () => Promise<T>) {
    if (ativas >= MAX_SIMULTANEAS) await new Promise<void>((ok) => fila.push(ok))
    else ativas++
    try {
      return await f()
    } finally {
      const proximo = fila.shift()
      if (proximo) proximo()
      else ativas--
    }
  }

  function agendar(chat: string) {
    clearTimeout(timers.get(chat))
    timers.set(chat, setTimeout(() => {
      timers.delete(chat)
      processar(chat).catch((e) => console.error(`[${chat}]`, e))
    }, esperaMs))
  }

  async function transferir(chat: string, motivo: string) {
    banco.pausar(chat, Date.now() + horasPausa * HORA, motivo)
    const { numeroEquipe } = banco.ajustes()
    if (!numeroEquipe) return
    const nome = banco.conversa(chat)?.nome || 'Cliente'
    const id = canal.novoId()
    avisos.add(id)
    await canal.avisar(numeroEquipe, `ChatClerk: ${nome} (${chat}) precisa de atendimento.\nMotivo: ${motivo}`, id)
      .catch((e) => console.error('Não consegui avisar a equipe:', e))
  }

  async function processar(chat: string) {
    if (ocupados.has(chat) || pausada(chat) || !atende(chat)) return
    ocupados.add(chat)
    let ultima: string | undefined
    try {
      if (banco.respostasDesde(chat, Date.now() - HORA) >= MAX_POR_HORA) {
        return await transferir(chat, 'muitas mensagens em uma hora')
      }
      const historico = banco.historico(chat)
      ultima = historico.at(-1)?.id
      const jid = banco.conversa(chat)!.jid
      canal.digitando(jid).catch(() => {})

      const r = await comVaga(() => responder(historico))

      // A equipe pode ter respondido, ou o robô ter sido desligado, enquanto o Claude pensava.
      if (pausada(chat) || !atende(chat)) return

      const texto = r.resposta.trim()
      if (texto) {
        // Gravar antes de enviar: o eco desta mensagem não pode parecer resposta da equipe.
        const id = canal.novoId()
        banco.salvar({ id, chat, autor: 'robo', texto, quando: Date.now() })
        try {
          await canal.enviar(jid, texto, id)
        } catch (e) {
          banco.apagar(id)
          throw e
        }
      }
      if (r.transferir || !texto) await transferir(chat, r.motivo || 'o robô não soube responder')
    } catch (e) {
      console.error(`[${chat}] falha ao responder:`, e)
      await transferir(chat, 'falha ao responder')
    } finally {
      ocupados.delete(chat)
      // Chegou mensagem do cliente enquanto o Claude pensava: responde numa nova rodada.
      const historico = banco.historico(chat)
      const visto = historico.findIndex((m) => m.id === ultima)
      if (ultima && historico.slice(visto + 1).some((m) => m.autor === 'cliente')) agendar(chat)
    }
  }

  return {
    transferir,
    receber(e: Entrada) {
      if (avisos.delete(e.id)) return // eco do aviso que o próprio robô mandou
      // Quem não é atendido também não tem a conversa gravada.
      if (!atende(e.chat)) return
      banco.tocar(e.chat, e.jid, e.nome)
      if (!banco.salvar(e)) return
      if (e.autor === 'equipe') {
        clearTimeout(timers.get(e.chat))
        timers.delete(e.chat)
        const ate = Math.max(e.quando + horasPausa * HORA, banco.conversa(e.chat)!.pausado_ate)
        banco.pausar(e.chat, ate, '')
        return
      }
      if (Date.now() - e.quando > VALIDADE || pausada(e.chat)) return
      agendar(e.chat)
    },
    /** Ao conectar: retoma quem ficou sem resposta há pouco. */
    retomar() {
      for (const c of banco.lista()) {
        if (c.ultimo_autor === 'cliente' && Date.now() - c.quando < VALIDADE && !timers.has(c.chat)) agendar(c.chat)
      }
    },
    parar() {
      for (const t of timers.values()) clearTimeout(t)
      timers.clear()
    },
  }
}

export type Atendente = ReturnType<typeof criarAtendente>
