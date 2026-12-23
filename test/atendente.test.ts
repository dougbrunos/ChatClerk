import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as dormir } from 'node:timers/promises'
import { criarAtendente, normalizar, type Entrada, type Resposta } from '../src/atendente.ts'
import { abrirBanco, type Ajustes } from '../src/banco.ts'

const CLIENTE = '5549999998888'
const EQUIPE = '5549911112222'

function cenario(ajustes: Partial<Ajustes> = {}, pensar: () => Promise<Resposta> | Resposta = () => ok('Olá!')) {
  const banco = abrirBanco(':memory:')
  banco.gravarAjustes({ modo: 'ligado', numerosTeste: [], numeroEquipe: EQUIPE, ...ajustes })
  const enviados: string[] = [], avisos: string[] = [], idsAvisos: string[] = [], vistos: string[][] = []
  let n = 0
  const falha = { enviar: false }
  const atendente = criarAtendente(banco, async (h) => { vistos.push(h.map((m) => m.texto)); return pensar() }, {
    novoId: () => `robo-${++n}`,
    async enviar(_jid, texto) { if (falha.enviar) throw new Error('desconectado'); enviados.push(texto) },
    async digitando() {},
    async avisar(_numero, texto, id) { avisos.push(texto); idsAvisos.push(id) },
  }, { esperaMs: 10 })
  const chega = (texto: string, extra: Partial<Entrada> = {}) => atendente.receber({
    id: `m-${++n}`, chat: CLIENTE, jid: `${CLIENTE}@s.whatsapp.net`, nome: 'Ana', autor: 'cliente', texto, quando: Date.now(), ...extra })
  return { banco, atendente, enviados, avisos, idsAvisos, vistos, falha, chega }
}
const ok = (resposta: string): Resposta => ({ resposta, transferir: false, motivo: '' })

test('junta mensagens seguidas em uma resposta', async () => {
  const c = cenario()
  c.chega('oi'); c.chega('tudo bem?')
  await dormir(50)
  assert.deepEqual(c.vistos, [['oi', 'tudo bem?']])
  assert.deepEqual(c.enviados, ['Olá!'])
})

test('desligado, fora do teste ou número da equipe: não responde nem grava', async () => {
  for (const a of [{ modo: 'desligado' }, { modo: 'teste', numerosTeste: ['5511900000000'] }, { numeroEquipe: CLIENTE }] as const) {
    const c = cenario(a as Partial<Ajustes>)
    c.chega('oi')
    await dormir(40)
    assert.deepEqual([c.enviados, c.banco.lista()], [[], []])
  }
})

test('modo teste atende o número dos avisos, e o eco do aviso não conta como resposta da equipe', async () => {
  const c = cenario({ modo: 'teste', numerosTeste: [CLIENTE], numeroEquipe: CLIENTE },
    () => ({ resposta: 'Vou chamar alguém.', transferir: true, motivo: 'orçamento' }))
  c.chega('quanto custa?')
  await dormir(40)
  c.chega(c.avisos[0]!, { id: c.idsAvisos[0]!, autor: 'equipe' })
  assert.equal(c.enviados.length, 1)
  assert.equal(c.banco.conversa(CLIENTE)!.motivo, 'orçamento')
  assert.equal(c.banco.historico(CLIENTE).length, 2)
})

test('modo teste reconhece o celular com e sem o nono dígito', async () => {
  assert.equal(normalizar('+55 (49) 99999-8888'), normalizar('554999998888'))
  const c = cenario({ modo: 'teste', numerosTeste: [CLIENTE] })
  c.chega('oi', { chat: '554999998888' })
  await dormir(40)
  assert.equal(c.enviados.length, 1)
})

test('resposta da equipe pelo celular cala o robô, mesmo com o Claude pensando', async () => {
  const c = cenario({}, async () => { await dormir(40); return ok('tarde demais') })
  c.chega('oi')
  await dormir(25)
  c.chega('Oi, aqui é a Bia', { autor: 'equipe' })
  c.chega('obrigada')
  await dormir(100)
  assert.deepEqual(c.enviados, [])
})

test('eco da própria mensagem não conta como resposta da equipe', async () => {
  const c = cenario()
  c.chega('oi')
  await dormir(40)
  const eco = c.banco.historico(CLIENTE).at(-1)!
  c.chega(eco.texto, { id: eco.id, autor: 'equipe' })
  c.chega('e o preço?')
  await dormir(40)
  assert.equal(c.enviados.length, 2)
})

test('transferência avisa a equipe e pausa; falha do Claude também', async () => {
  for (const pensar of [() => ({ resposta: 'Vou chamar alguém.', transferir: true, motivo: 'orçamento' }), () => { throw new Error('limite') }]) {
    const c = cenario({}, pensar)
    const original = console.error; console.error = () => {}
    c.chega('quero orçamento')
    await dormir(40)
    c.chega('alô?')
    await dormir(40)
    console.error = original
    assert.equal(c.avisos.length, 1)
    assert.equal(c.vistos.length, 1)
  }
})

test('envio que falha não fica no histórico como enviado', async () => {
  const c = cenario()
  c.falha.enviar = true
  const original = console.error; console.error = () => {}
  c.chega('oi')
  await dormir(40)
  console.error = original
  assert.deepEqual(c.banco.historico(CLIENTE).map((m) => m.autor), ['cliente'])
  assert.equal(c.avisos.length, 1)
})

test('mensagem que chega durante a resposta ganha nova rodada', async () => {
  const c = cenario({}, async () => { await dormir(40); return ok('certo') })
  c.chega('oi')
  await dormir(25)
  c.chega('mais uma coisa')
  await dormir(150)
  assert.equal(c.enviados.length, 2)
})

test('mensagem antiga é guardada, mas não respondida', async () => {
  const c = cenario()
  c.chega('oi', { quando: Date.now() - 3_600_000 })
  await dormir(40)
  assert.equal(c.enviados.length, 0)
  assert.equal(c.banco.lista().length, 1)
})

test('para depois de 20 respostas em uma hora', async () => {
  const c = cenario()
  c.banco.tocar(CLIENTE, 'j')
  for (let i = 0; i < 20; i++) c.banco.salvar({ id: `x${i}`, chat: CLIENTE, autor: 'robo', texto: 'a', quando: Date.now() })
  c.chega('oi')
  await dormir(40)
  assert.equal(c.enviados.length, 0)
  assert.equal(c.avisos.length, 1)
})
