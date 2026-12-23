import { randomBytes } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { criarAtendente } from './atendente.ts'
import { abrirBanco } from './banco.ts'
import { criarResponder } from './claude.ts'
import { criarPainel } from './painel.ts'
import { criarWhatsApp } from './whatsapp.ts'

const dados = resolve(process.env.DADOS || 'dados')
const host = process.env.HOST || '127.0.0.1'
const porta = Number(process.env.PORTA || 3333)

mkdirSync(dados, { recursive: true })
chmodSync(dados, 0o700) // sessão do WhatsApp e conversas de clientes
const conhecimento = join(dados, 'conhecimento')
if (!existsSync(conhecimento)) cpSync(new URL('../modelo', import.meta.url), conhecimento, { recursive: true })

function lerSenha() {
  if (process.env.PAINEL_SENHA) return process.env.PAINEL_SENHA
  const arquivo = join(dados, 'senha.txt')
  if (!existsSync(arquivo)) {
    writeFileSync(arquivo, randomBytes(12).toString('base64url'), { mode: 0o600 })
    console.log(`Senha do painel criada: ${readFileSync(arquivo, 'utf8')}`)
  }
  return readFileSync(arquivo, 'utf8').trim()
}

const banco = abrirBanco(join(dados, 'chatclerk.db'))
const responder = criarResponder(dados, process.env.MODELO || 'sonnet')
const whatsapp = criarWhatsApp(join(dados, 'whatsapp'), {
  mensagem: (e) => atendente.receber(e),
  conectado: () => atendente.retomar(),
  textoEnviado: (id) => banco.texto(id),
})
const atendente = criarAtendente(banco, responder, whatsapp.canal)
const painel = criarPainel({ senha: lerSenha(), conhecimento, banco, responder, whatsapp })

painel.listen(porta, host, () => console.log(`Painel do ChatClerk: http://localhost:${porta} (usuário: qualquer)`))
whatsapp.iniciar()

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sinal, () => {
    atendente.parar()
    whatsapp.fechar()
    banco.fechar()
    process.exit(0)
  })
}
