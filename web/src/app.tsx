import { ActivityIcon, BookOpenIcon, FlaskConicalIcon, LogOutIcon, MessagesSquareIcon, SettingsIcon, UsersIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import logo from '@/assets/logo-dark.svg'
import { ConfirmProvider } from '@/components/confirm.tsx'
import { Conversations } from '@/components/conversations.tsx'
import { Knowledge } from '@/components/knowledge.tsx'
import { Rehearsal } from '@/components/rehearsal.tsx'
import { SettingsForm } from '@/components/settings-form.tsx'
import { SignIn } from '@/components/sign-in.tsx'
import { Team } from '@/components/team.tsx'
import { Usage } from '@/components/usage.tsx'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Toaster } from '@/components/ui/sonner'
import { alertTeam } from '@/lib/alerts.ts'
import { api, concernsMe, needsHelp, SignedOut, type Settings, type State } from '@/lib/api.ts'
import { LanguageContext, useText, type Text } from '@/lib/i18n.ts'
import { formatPhone } from '@/lib/phone.ts'
import { useAttempt } from '@/lib/use-attempt.ts'
import { cn } from '@/lib/utils'

const TABS = [
  ['conversations', 'Conversations', MessagesSquareIcon], ['test', 'Test', FlaskConicalIcon], ['knowledge', 'Knowledge', BookOpenIcon],
  ['team', 'Team', UsersIcon], ['usage', 'Usage', ActivityIcon], ['settings', 'Settings', SettingsIcon],
] as const
const tabInUrl = () => TABS.find(([id]) => id === location.hash.slice(1))?.[0] ?? 'conversations'
const CONNECTION: Record<State['connection'], Text> = {
  connecting: 'Connecting to WhatsApp…', qr: 'WhatsApp not connected', connected: 'Connected',
  replaced: 'Session open elsewhere. Close the other one and restart ChatClerk',
}
const MODE: Record<Settings['mode'], Text> = { off: 'Bot is off', test: 'Bot in test mode', on: 'Bot is on' }

export function App() {
  const [state, setState] = useState<State>()
  const [offline, setOffline] = useState(false)
  const [signedOut, setSignedOut] = useState(false)
  const latest = useRef(0)

  const refresh = useCallback(async () => {
    const turn = ++latest.current
    try {
      const next = await api.state()
      if (turn !== latest.current) return // a newer request is on its way
      setState(next)
      setOffline(false)
      setSignedOut(false)
    } catch (e) {
      if (turn !== latest.current) return
      setOffline(!(e instanceof SignedOut))
      if (e instanceof SignedOut) { setSignedOut(true); setState(undefined) }
    }
  }, [])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => { // also in the background, to alert the team
      void refresh() }, 3000)
    return () => clearInterval(timer)
  }, [refresh])

  // The server keeps the choice; this copy only avoids a flash of English until it answers.
  const language = state?.settings.language ?? (localStorage.getItem('language') === 'pt' ? 'pt' : 'en')
  useEffect(() => {
    localStorage.setItem('language', language)
    document.documentElement.lang = language === 'pt' ? 'pt-BR' : 'en'
  }, [language])

  return (
    <LanguageContext value={language}>
      <ConfirmProvider>
        {signedOut ? <SignIn refresh={refresh} /> : <Dashboard state={state} offline={offline} refresh={refresh} />}
      </ConfirmProvider>
      <Toaster position="top-center" className="font-sans!" />
    </LanguageContext>
  )
}

function Dashboard({ state, offline, refresh }: { state?: State; offline: boolean; refresh: () => Promise<void> }) {
  const { t, language } = useText()
  const attempt = useAttempt()
  const [wanted, setTab] = useState(tabInUrl)
  const isAdmin = state?.account.role === 'admin'
  const tabs = TABS.filter(([id]) => isAdmin || id === 'conversations')
  const tab = isAdmin ? wanted : 'conversations'
  useEffect(() => {
    const follow = () => setTab(tabInUrl())
    addEventListener('hashchange', follow)
    return () => removeEventListener('hashchange', follow)
  }, [])

  const waiting = state?.conversations.filter((c) => needsHelp(c) && concernsMe(c, state)) ?? []
  const known = useRef<Set<string>>(undefined)
  useEffect(() => {
    if (!state) return
    document.title = waiting.length ? `(${waiting.length}) ChatClerk` : 'ChatClerk'
    const fresh = known.current && waiting.filter((c) => !known.current!.has(c.chat)) // nothing is new on the first load
    known.current = new Set(waiting.map((c) => c.chat))
    if (fresh?.length) alertTeam(t('Needs assistance'), fresh.map((c) => `${c.name || formatPhone(c.chat)}: ${c.reason}`).join('\n'))
  }, [state])
  const broken = offline || state?.connection === 'qr' || state?.connection === 'replaced'

  return (
    <div className="shell text-sm">
      <h1 className="[grid-area:logo]"><img src={logo} alt="ChatClerk" width={1102} height={255} className="h-7 w-auto lg:h-8" /></h1>

      <nav aria-label={t('Sections')} className="flex [grid-area:nav] lg:flex-col lg:gap-1">
        {tabs.map(([id, label, Icon]) => (
          <a key={id} href={`#${id}`} aria-current={tab === id ? 'page' : undefined}
            className="relative flex min-w-0 flex-auto flex-col items-center gap-1 rounded-lg py-2 text-[0.6875rem] font-medium text-white/65 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset aria-[current]:text-white lg:flex-none lg:flex-row lg:gap-3 lg:px-3 lg:py-2.5 lg:text-sm lg:aria-[current]:bg-white/12 aria-[current]:[&_svg]:text-[#7f92ff]">
            <Icon aria-hidden className="size-5 shrink-0 lg:size-4.5" />
            {t(label)}
            {id === 'conversations' && waiting.length > 0 && (
              <span className="absolute top-1 left-1/2 ml-1.5 min-w-4.5 rounded-full bg-white px-1 text-center text-[0.6875rem] leading-4.5 font-semibold text-black tabular-nums lg:static lg:ml-auto lg:min-w-5 lg:px-1.5 lg:leading-5">
                {waiting.length}<span className="sr-only"> {t('Needs assistance')}</span>
              </span>
            )}
          </a>
        ))}
      </nav>

      <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/65 [grid-area:status] lg:grid lg:px-3 lg:text-sm">
        <p className="flex items-baseline gap-2 text-white">
          <span aria-hidden className={cn('size-2 shrink-0 rounded-full', broken ? 'bg-red-400' : state?.connection === 'connected' ? 'bg-[#7f92ff]' : 'bg-white/50')} />
          {offline ? t('Cannot reach ChatClerk. Is it running?') : state ? t(CONNECTION[state.connection]) : t('Loading…')}
        </p>
        {state && !offline && <>
          {state.number && <p className="tabular-nums lg:pl-4">{formatPhone(state.number)}</p>}
          <p className="lg:pl-4">{t(MODE[state.settings.mode])}</p>
          <p className="truncate lg:pl-4">{t('Signed in as')} {state.account.name || state.account.username}</p>
        </>}
      </div>

      <div className="flex justify-end gap-2 [grid-area:language]">
        {isAdmin && <Select value={language} disabled={!state} onValueChange={(next) => attempt(async () => {
          await api.saveSettings({ ...state!.settings, language: next as Settings['language'] })
          await refresh()
        })}>
          <SelectTrigger aria-label={t('Language')} className="border-white/20 bg-transparent text-white focus-visible:border-white focus-visible:ring-white/40 lg:flex-1 dark:bg-transparent [&_svg]:text-white/65!"><SelectValue /></SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="en" lang="en">English</SelectItem>
            <SelectItem value="pt" lang="pt-BR">Português</SelectItem>
          </SelectContent>
        </Select>}
        {state && <Button variant="ghost" size="icon" aria-label={t('Sign out')} title={t('Sign out')} className="text-white/65 hover:bg-white/12 hover:text-white focus-visible:ring-white dark:hover:bg-white/12"
          onClick={() => attempt(async () => { await api.signOut(); await refresh() })}><LogOutIcon /></Button>}
      </div>

      <main className="min-h-0 min-w-0 overflow-hidden bg-background [grid-area:main]">
        {/* Every section stays mounted so that switching never loses what was typed. */}
        {state && tabs.map(([id]) => (
          <div key={id} hidden={tab !== id} className="h-full">
            {id === 'conversations' && <Conversations state={state} refresh={refresh} />}
            {id === 'test' && <Rehearsal />}
            {id === 'knowledge' && <Knowledge active={tab === 'knowledge'} />}
            {id === 'team' && <Team active={tab === 'team'} state={state} refresh={refresh} />}
            {id === 'usage' && <Usage active={tab === 'usage'} version={Math.max(0, ...state.conversations.map((c) => c.sent_at))} />}
            {id === 'settings' && <SettingsForm state={state} refresh={refresh} />}
          </div>
        ))}
      </main>
    </div>
  )
}
