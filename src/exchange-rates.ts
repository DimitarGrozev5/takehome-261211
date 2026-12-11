import { z } from 'zod'
import { CURRENCIES, type Currency } from './currencies.ts'

const currency = z.enum(CURRENCIES)
const frankfurterResponse = z.array(z.object({
  base: currency,
  quote: currency,
  rate: z.number().positive(),
  date: z.iso.date(),
}))

export type ExchangeRates = {
  provider: 'Frankfurter'
  base: Currency
  quotes: ReadonlyArray<{ quote: Currency; rate: number; date: string }>
}

type ExchangeRateErrorCode = 'RATES_UNAVAILABLE' | 'RATE_LIMITED' | 'INVALID_RATES'

export class ExchangeRateError extends Error {
  readonly code: ExchangeRateErrorCode

  constructor(code: ExchangeRateErrorCode, message: string) {
    super(message)
    this.name = 'ExchangeRateError'
    this.code = code
  }
}

export async function fetchRates(base: Currency, request: typeof fetch = fetch): Promise<ExchangeRates> {
  const targets = CURRENCIES.filter((currency) => currency !== base)
  const url = new URL('https://api.frankfurter.dev/v2/rates')
  url.searchParams.set('base', base)
  url.searchParams.set('quotes', targets.join(','))
  const signal = AbortSignal.timeout(8_000)

  const response = await request(url, { signal }).catch(() => {
    throw new ExchangeRateError('RATES_UNAVAILABLE', signal.aborted
      ? 'Frankfurter timed out. Try again.'
      : 'Could not reach Frankfurter. Check your connection and try again.')
  })
  if (response.status === 429) {
    throw new ExchangeRateError('RATE_LIMITED', 'Frankfurter rate-limited the request. Try again in a moment.')
  }
  if (!response.ok) {
    throw new ExchangeRateError('RATES_UNAVAILABLE', `Frankfurter could not provide exchange rates (HTTP ${response.status}).`)
  }

  const body: unknown = await response.json().catch(() => {
    if (signal.aborted) throw new ExchangeRateError('RATES_UNAVAILABLE', 'Frankfurter timed out. Try again.')
    throw new ExchangeRateError('INVALID_RATES', 'Frankfurter returned an unreadable exchange rate response.')
  })
  const parsed = frankfurterResponse.safeParse(body)
  if (!parsed.success || parsed.data.length !== targets.length ||
      !targets.every((target) => parsed.data.some((row) => row.base === base && row.quote === target))) {
    throw new ExchangeRateError('INVALID_RATES', 'Frankfurter did not return valid rates for both target currencies.')
  }

  const quotes = parsed.data.map(({ quote, rate, date }) => ({ quote, rate, date }))
  return { provider: 'Frankfurter', base, quotes }
}
