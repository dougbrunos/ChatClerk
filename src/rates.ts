/** What Usage can be shown in. Costs are always recorded in US dollars. */
export const CURRENCIES = ['USD', 'BRL', 'EUR', 'GBP', 'ARS', 'AUD', 'CAD', 'CHF', 'CLP', 'COP', 'INR', 'JPY', 'MXN', 'PEN', 'PYG', 'UYU'] as const
export type Currency = (typeof CURRENCIES)[number]
/** How much one US dollar buys, and the day of that rate. */
export type Rates = Partial<Record<Currency, { rate: number; date: string }>>

const URL = `https://api.frankfurter.dev/v2/rates?base=USD&quotes=${CURRENCIES.slice(1).join(',')}`
const FRESH = 6 * 3_600_000

let last: { rates: Rates; at: number } | undefined

/** Official reference rates, free and without a key. When the service fails, the last ones still serve: each carries its date. */
export async function exchangeRates(): Promise<Rates> {
  if (last && Date.now() - last.at < FRESH) return last.rates
  try {
    const r = await fetch(URL, { signal: AbortSignal.timeout(10_000) })
    if (!r.ok) throw new Error(`exchange rate service answered ${r.status}`)
    const rates: Rates = {}
    for (const { quote, rate, date } of await r.json() as { quote: Currency; rate: number; date: string }[]) {
      if (CURRENCIES.includes(quote) && Number.isFinite(rate) && rate > 0) rates[quote] = { rate, date: String(date) }
    }
    if (!Object.keys(rates).length) throw new Error('exchange rate service sent no rates')
    last = { rates, at: Date.now() }
  } catch (e) {
    console.error('Could not get exchange rates:', e)
    if (!last) throw new Error('Could not get the exchange rate')
  }
  return last!.rates
}
