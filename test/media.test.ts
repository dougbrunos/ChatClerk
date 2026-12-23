import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createMediaStore, secondsOf, toVoice } from '../src/media.ts'

test('a message id never becomes a path', () => {
  const folder = mkdtempSync(join(tmpdir(), 'chatclerk-'))
  const store = createMediaStore(folder)
  store.save('../../outside', Buffer.from('x'))
  assert.match(readdirSync(folder).join(), /^[0-9a-f]{64}$/)
  assert.equal(String(store.read('../../outside')), 'x')
  store.remove('../../outside')
  assert.equal(store.read('../../outside'), undefined)
})

test('turns what browsers record into a WhatsApp voice message', { skip: spawnSync('ffmpeg', ['-version']).error && 'needs ffmpeg' }, async () => {
  const recording = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=3', '-c:a', 'libopus', '-f', 'webm', 'pipe:1'])
  const voice = await toVoice(recording)
  assert.equal(voice.subarray(0, 4).toString(), 'OggS')
  assert.equal(secondsOf(voice), 3)
  await assert.rejects(toVoice(Buffer.from('#EXTM3U\nhttp://127.0.0.1/')), /Could not read/)
})
