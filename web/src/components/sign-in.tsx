import { useEffect, useState, type FormEvent } from 'react'
import logo from '@/assets/logo-dark.svg'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api.ts'
import { useText } from '@/lib/i18n.ts'

export function SignIn({ refresh }: { refresh: () => Promise<void> }) {
  const { t, fromServer } = useText()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { document.title = 'ChatClerk' }, [])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      await api.signIn(String(data.get('username')), String(data.get('password')))
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }

  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-8 bg-[#0a0a0a] p-4 text-sm">
      <h1><img src={logo} alt="ChatClerk" width={1102} height={255} className="h-9 w-auto" /></h1>
      <form onSubmit={submit} className="grid w-[min(22rem,calc(100vw-2rem))] gap-4 rounded-2xl border bg-background p-6">
        <div className="grid gap-2">
          <Label htmlFor="signInUsername">{t('Username')}</Label>
          <Input id="signInUsername" name="username" required autoFocus autoComplete="username" autoCapitalize="none" maxLength={60} className="h-9" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="signInPassword">{t('Password')}</Label>
          <Input id="signInPassword" name="password" type="password" required autoComplete="current-password" maxLength={200} className="h-9" />
        </div>
        <p role="alert" className="text-destructive empty:hidden">{fromServer(error)}</p>
        <Button type="submit" size="lg" disabled={busy}>{t('Sign in')}</Button>
      </form>
    </main>
  )
}
