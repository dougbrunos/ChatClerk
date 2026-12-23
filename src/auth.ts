import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { Account, Database } from './database.ts'

const MINUTE = 60_000
export const SESSION_DAYS = 30
const MAX_TRIES = 5
const LOCK = 5 * MINUTE

/** Always exists, with the password from DASHBOARD_PASSWORD: whoever has the machine can't be locked out. Has no name to show customers. */
const OWNER: Account = { id: 0, username: 'admin', name: '', role: 'admin' }

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) =>
  scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 14, r: 8, p: 5 }, (e, key) => e ? reject(e) : resolve(key)))

async function hash(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`
}

async function matches(password: string, stored: string) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'))
  return timingSafeEqual(await derive(password, salt!), key!)
}

export function createAuth(db: Database, ownerPassword: string) {
  // Keyed with the owner's password: changing it signs everyone out, and a copy of the database holds no usable token.
  const digest = (s: string) => createHmac('sha256', ownerPassword).update(s).digest()
  const sessionKey = (token: string) => digest(token).toString('hex')
  /** Wrong passwords per account. Unknown usernames share one entry, so this can't grow without end. */
  const tries = new Map<number, { count: number; lockedUntil: number }>()

  function assertFree(username: string, id?: number) {
    if (username === OWNER.username || db.accounts().some((a) => a.id !== id && a.username === username)) throw new HttpError(400, 'This username is already in use')
  }

  return {
    /** Returns the token of a new session. */
    async signIn(typed: string, password: string) {
      const username = typed.trim().toLowerCase()
      const account = username === OWNER.username ? OWNER : db.accounts().find((a) => a.username === username)
      const id = account?.id ?? -1
      const t = tries.get(id) ?? { count: 0, lockedUntil: 0 }
      if (t.lockedUntil > Date.now()) throw new HttpError(429, 'Too many attempts. Wait 5 minutes and try again')
      // Counted before checking, so that many attempts at once don't get through.
      const count = t.count + 1
      tries.set(id, count >= MAX_TRIES ? { count: 0, lockedUntil: Date.now() + LOCK } : { count, lockedUntil: 0 })

      const right = id === OWNER.id
        ? timingSafeEqual(digest(password), digest(ownerPassword))
        // Unknown usernames take as long as wrong passwords.
        : await matches(password, (account && db.passwordOf(id)) ?? `00:${'00'.repeat(32)}`)
      if (!account || !right) throw new HttpError(401, 'Wrong username or password')
      tries.delete(id)

      const token = randomBytes(32).toString('base64url')
      db.addSession(sessionKey(token), id, Date.now() + SESSION_DAYS * 24 * 60 * MINUTE)
      return token
    },
    /** Read on every request, so removing someone or changing their role applies at once. */
    accountOf(token: string): Account | undefined {
      const id = db.sessionAccount(sessionKey(token))
      return id === OWNER.id ? OWNER : db.accounts().find((a) => a.id === id)
    },
    signOut: (token: string) => db.removeSession(sessionKey(token)),
    async add({ password, ...account }: Omit<Account, 'id'> & { password: string }) {
      const hashed = await hash(password)
      assertFree(account.username)
      db.addAccount(account, hashed)
    },
    /** A new password signs that person out everywhere. */
    async edit({ password, ...account }: Account & { password?: string }) {
      const hashed = password ? await hash(password) : undefined
      assertFree(account.username, account.id)
      db.editAccount(account, hashed)
      if (hashed) tries.delete(account.id)
    },
  }
}
