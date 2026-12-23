import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { abrirBanco } from '../src/banco.ts'
import { criarPainel } from '../src/painel.ts'
import { textoDe } from '../src/whatsapp.ts'

const pasta = mkdtempSync(join(tmpdir(), 'chatclerk-'))
const banco = abrirBanco(':memory:')
const painel = criarPainel({
  senha: 'seg:redo', conhecimento: pasta, banco,
  responder: async () => ({ resposta: 'oi', transferir: false, motivo: '' }),
  whatsapp: { estado: () => ({ conexao: 'qr', qr: 'abc' }), sair: async () => {} },
})
let base = ''
before(async () => {
  writeFileSync(join(pasta, 'empresa.md'), 'a')
  await new Promise<void>((r) => painel.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(painel.address() as AddressInfo).port}`
})
after(() => painel.close())

const pedir = (rota: string, { senha = 'seg:redo', ...o }: RequestInit & { senha?: string } = {}) =>
  fetch(base + rota, { ...o, headers: { 'content-type': 'application/json', authorization: `Basic ${btoa(`x:${senha}`)}`, ...o.headers } })
const put = (rota: string, d: unknown) => pedir(rota, { method: 'PUT', body: JSON.stringify(d) })

test('exige senha em tudo', async () => {
  for (const r of ['/', '/api/estado', '/api/mensagens?chat=1']) {
    assert.equal((await fetch(base + r)).status, 401)
    assert.equal((await pedir(r, { senha: 'errada' })).status, 401)
    assert.equal((await pedir(r)).status, 200)
  }
})

test('recusa formulário vindo de outro site', async () => {
  const r = await pedir('/api/sair', { method: 'POST', body: '{}', headers: { 'content-type': 'text/plain' } })
  assert.equal(r.status, 415)
})

test('arquivo não escapa da pasta de conhecimento', async () => {
  for (const nome of ['../fora.md', '/etc/x.md', 'a/b.md', '.md', 'x.txt']) {
    assert.equal((await put('/api/arquivo', { nome, conteudo: 'x' })).status, 400, nome)
  }
  assert.equal((await put('/api/arquivo', { nome: 'preços.md', conteudo: 'b' })).status, 200)
  assert.equal(readFileSync(join(pasta, 'preços.md'), 'utf8'), 'b')
})

test('valida ajustes', async () => {
  assert.equal((await put('/api/ajustes', { modo: 'ligado', numerosTeste: ['123'], numeroEquipe: '' })).status, 400)
  assert.equal(banco.ajustes().modo, 'desligado')
  assert.equal((await put('/api/ajustes', { modo: 'teste', numerosTeste: ['5549999998888'], numeroEquipe: '' })).status, 200)
  assert.equal(banco.ajustes().modo, 'teste')
})

test('lê texto, legenda e mídia; ignora reação', () => {
  assert.equal(textoDe({ message: { conversation: 'oi' } }), 'oi')
  assert.equal(textoDe({ message: { ephemeralMessage: { message: { extendedTextMessage: { text: 'temporária' } } } } }), 'temporária')
  assert.equal(textoDe({ message: { imageMessage: { caption: 'laudo' } } }), '[imagem] laudo')
  assert.equal(textoDe({ message: { audioMessage: {} } }), '[áudio]')
  assert.equal(textoDe({ message: { reactionMessage: { text: '👍' } } }), undefined)
})
