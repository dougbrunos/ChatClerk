import { useEffect, useState } from 'react'
import { Bar } from '@/components/bar.tsx'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, CURRENCIES, isGemini, MODELS, type Currency, type Usage as UsageData } from '@/lib/api.ts'
import { formatPhone } from '@/lib/phone.ts'
import { useText, type Text } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

const PERIODS: Text[] = ['Today', 'Last 7 days', 'This month']

/** Period starts in the browser's time zone: the server may run in another one (Docker uses UTC). */
function periodStarts() {
  const now = new Date()
  const day = (year: number, month: number, date: number) => new Date(year, month, date).getTime()
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
  return [day(y, m, d), day(y, m, d - 6), day(y, m, 1)]
}

/** `version` changes when there may be something new to load. */
export function Usage({ active, version }: { active: boolean; version: unknown }) {
  const { t, locale } = useText()
  const attempt = useAttempt()
  const [filter, setFilter] = useState<string>()
  const [periods, setPeriods] = useState<UsageData[]>()
  const [currency, setCurrency] = useState<Currency>(() => CURRENCIES.find((c) => c === localStorage.getItem('currency')) ?? 'USD')
  const [rates, setRates] = useState<Awaited<ReturnType<typeof api.rates>>>({})
  const converting = currency !== 'USD'
  useEffect(() => { if (active && converting) void attempt(async () => setRates(await api.rates())) }, [active, converting])
  // Dollars until the rate arrives, or if it never does: never a wrong amount.
  const quote = converting ? rates[currency] : undefined

  useEffect(() => {
    if (!active) return
    let current = true
    void attempt(async () => {
      const next = await Promise.all(periodStarts().map((since) => api.usage(since, filter)))
      if (current) setPeriods(next)
    })
    return () => { current = false }
  }, [active, version, filter])

  // Most calls cost less than a cent.
  const money = (dollars: number) => {
    const value = dollars * (quote?.rate ?? 1)
    return new Intl.NumberFormat(locale, {
      style: 'currency', currency: quote ? currency : 'USD', minimumFractionDigits: value > 0 && value < 1 ? 4 : undefined,
    }).format(value)
  }
  const currencyName = new Intl.DisplayNames(locale, { type: 'currency' })
  const count = (value: number) => new Intl.NumberFormat(locale).format(value)

  const compact = (value: number) => new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
  const nameOf = (model: string) => MODELS.find((m) => m.id === model)?.name ?? model

  const month = periods?.[2]
  // The last 7 days may start before the month does.
  const models = [...new Set([month, periods?.[1]].flatMap((p) => p?.models.map((m) => m.model) ?? []))]
  const highest = Math.max(...(month?.conversations.map((c) => c.cost) ?? []))
  const rows: [Text, (p: UsageData) => string][] = [
    ['Calls to the AI', (p) => count(p.customers.calls)],
    ['Average per call', (p) => p.customers.calls ? money(p.customers.cost / p.customers.calls) : '–'],
    ['Tokens read', (p) => count(p.customers.input)],
    ['Tokens written', (p) => count(p.customers.output)],
    ['Tests, not included above', (p) => money(p.tests.cost)],
  ]

  return (
    <div className="flex h-full flex-col">
      <Bar title={t('Usage')}>
        <Select value={currency} onValueChange={(c) => { setCurrency(c as Currency); localStorage.setItem('currency', c) }}>
          <SelectTrigger aria-label={t('Currency')}><SelectValue>{currency}</SelectValue></SelectTrigger>
          <SelectContent position="popper" align="end">
            {CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}, {currencyName.of(c)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filter ?? 'all'} onValueChange={(v) => setFilter(v === 'all' ? undefined : v)}>
          <SelectTrigger aria-label={t('Filter by model')}><SelectValue /></SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="all">{t('All models')}</SelectItem>
            {[...new Set([...MODELS.map((m) => m.id), ...models])].map((model) => <SelectItem key={model} value={model}>{nameOf(model)}</SelectItem>)}
          </SelectContent>
        </Select>
      </Bar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!periods || !month ? <p className="p-6 text-muted-foreground">{t('Loading…')}</p> : (
          <div className="mx-auto flex max-w-4xl flex-col gap-10 p-4 md:p-6">
            <section className="grid gap-4">
              {/* One table instead of a card per period: the point is to compare them. */}
              <table className="w-full text-right tabular-nums [&_td]:py-2.5 [&_td]:pl-2 [&_th]:py-2.5 [&_th]:font-normal [&_th]:text-muted-foreground">
                <thead>
                  <tr><td />{PERIODS.map((period) => <th key={period} scope="col" className="pl-2">{t(period)}</th>)}</tr>
                </thead>
                <tbody className="[&_tr]:border-t">
                  <tr>
                    <th scope="row" className="text-left">{t('Cost')}</th>
                    {periods.map((p, i) => <td key={i} className="text-sm font-semibold tracking-tight sm:py-5! sm:text-2xl lg:text-3xl">{money(p.customers.cost)}</td>)}
                  </tr>
                  {rows.map(([label, value]) => (
                    <tr key={label}><th scope="row" className="text-left">{t(label)}</th>{periods.map((p, i) => <td key={i}>{value(p)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
              <p className="max-w-prose text-muted-foreground">
                {t('AI in use')}: {nameOf(month.model)}.{' '}
                {t('Estimates, recorded in US dollars. The official bill is in the Anthropic Console, for Claude, and in Google AI Studio, for Gemini.')}
                {!month.apiKey && [month.model, ...models].some((m) => !isGemini(m)) && ` ${t('Claude has no API key, so it uses the account logged in on this machine. On a subscription its amounts are not charged: they show what the same usage would cost through the API.')}`}
              </p>
              {quote && (
                <p className="max-w-prose text-muted-foreground">
                  US$ 1 = {new Intl.NumberFormat(locale, { style: 'currency', currency, maximumSignificantDigits: 5 }).format(quote.rate)} ({new Date(`${quote.date}T12:00`).toLocaleDateString(locale)}).{' '}
                  {t('Reference rate, applied to past days too. The bank or card may charge another one, plus taxes.')}
                </p>
              )}
            </section>
            {!filter && models.length > 0 && (
              <section className="grid gap-3">
                <h3 className="text-base font-semibold">{t('By model, tests included')}</h3>
                <table className="w-full text-right tabular-nums [&_td]:py-3 [&_td]:pl-2 [&_td]:align-top [&_th]:font-normal [&_tr]:border-t [&_thead_tr]:border-0">
                  <thead className="text-muted-foreground">
                    <tr><td />{PERIODS.map((period) => <th key={period} scope="col" className="pl-2">{t(period)}</th>)}</tr>
                  </thead>
                  <tbody>
                    {models.map((model) => {
                      const { cost, calls } = month.models.find((m) => m.model === model) ?? { cost: 0, calls: 0 }
                      return (
                        <tr key={model}>
                          <th scope="row" className="py-3 text-left align-top">
                            <span className="block">{nameOf(model)}</span>
                            {calls > 0 && <span className="block text-xs text-muted-foreground">{t('Average this month')}: {money(cost / calls)}</span>}
                          </th>
                          {periods.map((p, i) => {
                            const used = p.models.find((m) => m.model === model)
                            return (
                              <td key={i}>
                                {!used ? '–' : <>
                                  <span className="block font-medium">{money(used.cost)}</span>
                                  <span className="block text-xs text-muted-foreground">{t('Calls')}: {count(used.calls)}</span>
                                  <span className="block text-xs text-muted-foreground">Tokens: {compact(used.input + used.output)}</span>
                                </>}
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                    <tr className="font-semibold">
                      <th scope="row" className="py-3 text-left font-semibold!">{t('Total')}</th>
                      {periods.map((p, i) => <td key={i}>{money(p.models.reduce((n, m) => n + m.cost, 0))}</td>)}
                    </tr>
                  </tbody>
                </table>
              </section>
            )}
            <section className="grid gap-3">
              <h3 className="text-base font-semibold">{t('By conversation, this month')}</h3>
              {!month.conversations.length ? <p className="text-muted-foreground">{t('Nothing recorded yet. Usage counts from this version on.')}</p> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('Customer')}</TableHead>
                      <TableHead className="text-right">{t('Calls to the AI')}</TableHead>
                      <TableHead className="text-right">{t('Cost')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {month.conversations.map((c) => (
                      <TableRow key={c.chat}>
                        <TableCell className="w-full max-w-0 py-3">
                          <span className="block truncate">{c.name || formatPhone(c.chat) || t('Deleted conversations')}</span>
                          <span aria-hidden className="mt-1.5 block h-1.5 rounded-full bg-brand" style={{ width: `${highest ? (c.cost / highest) * 100 : 0}%` }} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{count(c.calls)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(c.cost)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              <p className="max-w-prose text-muted-foreground">{t('Every call sends all of Knowledge and the recent messages, so long pages make every reply more expensive.')}</p>
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
