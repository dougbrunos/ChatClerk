import { useCallback, useEffect, useRef, useState } from 'react'
import logoDark from '@/assets/logo-dark.svg'
import logo from '@/assets/logo.svg'
import { ConfirmProvider } from '@/components/confirm.tsx'
import { Conversations } from '@/components/conversations.tsx'
import { Knowledge } from '@/components/knowledge.tsx'
import { Rehearsal } from '@/components/rehearsal.tsx'
import { SettingsForm } from '@/components/settings-form.tsx'
import { Usage } from '@/components/usage.tsx'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Toaster } from '@/components/ui/sonner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api, type Settings, type State } from '@/lib/api.ts'
import { LanguageContext, useText, type Text } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'
import { cn } from '@/lib/utils'

const TABS = [['conversations', 'Conversations'], ['test', 'Test'], ['knowledge', 'Knowledge'], ['usage', 'Usage'], ['settings', 'Settings']] as const
const CONNECTION: Record<State['connection'], Text> = {
  connecting: 'Connecting to WhatsApp…', qr: 'WhatsApp not connected', connected: 'Connected',
  replaced: 'Session open elsewhere. Close the other one and restart ChatClerk',
}
const MODE: Record<Settings['mode'], Text> = { off: 'bot off', test: 'bot in test mode', on: 'bot on' }

export function App() {
  const [state, setState] = useState<State>()
  const [offline, setOffline] = useState(false)
  const latest = useRef(0)

  const refresh = useCallback(async () => {
    const turn = ++latest.current
    try {
      const next = await api.state()
      if (turn !== latest.current) return // a newer request is on its way
      setState(next)
      setOffline(false)
    } catch {
      if (turn === latest.current) setOffline(true)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => { if (!document.hidden) void refresh() }, 3000)
    return () => clearInterval(timer)
  }, [refresh])

  const language = state?.settings.language ?? 'pt'
  useEffect(() => { document.documentElement.lang = language === 'pt' ? 'pt-BR' : 'en' }, [language])

  return (
    <LanguageContext value={language}>
      <ConfirmProvider>
        <Dashboard state={state} offline={offline} refresh={refresh} />
      </ConfirmProvider>
      <Toaster position="bottom-center" />
    </LanguageContext>
  )
}

function Dashboard({ state, offline, refresh }: { state?: State; offline: boolean; refresh: () => Promise<void> }) {
  const { t, language } = useText()
  const attempt = useAttempt()
  const [tab, setTab] = useState(() => TABS.find(([id]) => id === location.hash.slice(1))?.[0] ?? 'conversations')

  const status = offline ? t('Cannot reach ChatClerk. Is it running?')
    : !state ? t('Loading…')
    : `${t(CONNECTION[state.connection])}${state.number ? `: ${state.number}` : ''} · ${t(MODE[state.settings.mode])}`

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1>
          <picture>
            <source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
            <img src={logo} alt="ChatClerk" width={1102} height={255} className="h-8 w-auto" />
          </picture>
        </h1>
        <p role="status" className="order-last flex w-full items-center gap-2 text-sm text-muted-foreground sm:order-none sm:w-auto sm:flex-1">
          <span aria-hidden className={cn('size-2 shrink-0 rounded-full', offline || state?.connection === 'qr' || state?.connection === 'replaced' ? 'bg-destructive' : state?.connection === 'connected' ? 'bg-brand' : 'bg-muted-foreground')} />
          {status}
        </p>
        <Select value={language} disabled={!state} onValueChange={(next) => attempt(async () => {
          await api.saveSettings({ ...state!.settings, language: next as Settings['language'] })
          await refresh()
        })}>
          <SelectTrigger aria-label={t('Language')} className="ml-auto"><SelectValue /></SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="pt" lang="pt-BR">Português</SelectItem>
            <SelectItem value="en" lang="en">English</SelectItem>
          </SelectContent>
        </Select>
      </header>

      {state && (
        <Tabs value={tab} onValueChange={(next) => { history.replaceState(0, '', `#${next}`); setTab(next as typeof tab) }} className="gap-4">
          <TabsList className="w-full sm:w-fit">
            {TABS.map(([id, label]) => <TabsTrigger key={id} value={id} className="px-1 text-xs sm:px-3 sm:text-sm">{t(label)}</TabsTrigger>)}
          </TabsList>
          {/* Every tab stays mounted so that switching never loses what was typed. */}
          {TABS.map(([id]) => (
            <TabsContent key={id} value={id} forceMount className="data-[state=inactive]:hidden">
              {id === 'conversations' && <Conversations state={state} refresh={refresh} />}
              {id === 'test' && <Rehearsal />}
              {id === 'knowledge' && <Knowledge />}
              {id === 'usage' && <Usage active={tab === 'usage'} version={state.conversations[0]?.sent_at} />}
              {id === 'settings' && <SettingsForm state={state} refresh={refresh} />}
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  )
}
