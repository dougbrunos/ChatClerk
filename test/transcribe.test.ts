import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { createTranscriber } from '../src/transcribe.ts'

test('sends the audio in the OpenAI format; without a URL there is no transcription', async () => {
  let body = '', auth: string | undefined, status = 200, answer: object = { text: ' how much is it? ' }
  const server = createServer(async (req, res) => {
    for await (const c of req) body += c
    auth = req.headers.authorization
    res.writeHead(req.url === '/v1/audio/transcriptions' ? status : 404).end(JSON.stringify(answer))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const transcribe = createTranscriber(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/`, 'key', 'some-model', 'pt')!
  assert.equal(await transcribe(Buffer.from('voice'), 'audio/ogg; codecs=opus'), 'how much is it?')
  assert.equal(auth, 'Bearer key')
  assert.match(body, /some-model[\s\S]*name="language"\r\n\r\npt[\s\S]*filename="audio\.ogg"[\s\S]*voice/)
  answer = { text: 'x', segments: [{ text: ' Hi,', no_speech_prob: 0.4 }, { text: ' Ana.', no_speech_prob: 0.4 }, { text: ' noise', no_speech_prob: 0.8 }] }
  assert.equal(await transcribe(Buffer.from('voice'), 'audio/ogg'), 'Hi, Ana.')
  status = 401
  await assert.rejects(transcribe(Buffer.from('voice'), 'audio/ogg'), /401/)
  server.close()
  assert.equal(createTranscriber(''), undefined)
})
