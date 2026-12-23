import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Images and audio of the conversations, one file per message.
 * ponytail: kept until the conversation is erased; delete by age if the disk fills up.
 */
export function createMediaStore(folder: string) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  // Message ids come from whoever sent them, so they can't be used as file names.
  const path = (id: string) => join(folder, createHash('sha256').update(id).digest('hex'))
  return {
    save: (id: string, data: Buffer) => writeFileSync(path(id), data, { mode: 0o600 }),
    read: (id: string): Buffer | undefined => existsSync(path(id)) ? readFileSync(path(id)) : undefined,
    remove: (id: string) => rmSync(path(id), { force: true }),
  }
}
export type MediaStore = ReturnType<typeof createMediaStore>

export const VOICE = 'audio/ogg; codecs=opus'

/** Each browser records in its own format; WhatsApp voice messages are always Ogg with Opus. */
export function toVoice(recording: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    // Only the pipe: some formats could make ffmpeg open other files or addresses.
    const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-protocol_whitelist', 'pipe', '-i', 'pipe:0', '-vn', '-map_metadata', '-1',
      '-ac', '1', '-c:a', 'libopus', '-b:a', '32k', '-f', 'ogg', 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'], timeout: 60_000 })
    const chunks: Buffer[] = []
    ffmpeg.stdout.on('data', (c) => chunks.push(c))
    ffmpeg.stdin.on('error', () => {}) // it may stop reading early; the exit code tells what happened
    ffmpeg.on('error', () => reject(new Error('Install ffmpeg to send voice messages')))
    ffmpeg.on('close', (code) => code === 0 && chunks.length ? resolve(Buffer.concat(chunks)) : reject(new Error('Could not read the recording')))
    ffmpeg.stdin.end(recording)
  })
}

/** Length in seconds: the last Ogg page says how many samples came before it, always at 48 kHz. */
export function secondsOf(voice: Buffer) {
  const page = voice.lastIndexOf('OggS')
  return page < 0 ? 0 : Math.round(Number(voice.readBigInt64LE(page + 6)) / 48_000)
}
