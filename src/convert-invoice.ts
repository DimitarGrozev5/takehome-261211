import { Decimal } from 'decimal.js'
import { CURRENCIES, type Currency } from './currencies.ts'
import { ExchangeRateError, type ExchangeRates } from './exchange-rates.ts'
import type { Invoice } from './extract-invoice.ts'

type CurrencyValues = Record<Currency, string>

export function convertInvoice(invoice: Invoice, exchangeRates: ExchangeRates) {
  if (invoice.sourceCurrency !== exchangeRates.base) {
    throw new ExchangeRateError('INVALID_RATES', 'The exchange-rate base does not match the invoice currency.')
  }

  const rateByCurrency = new Map(exchangeRates.quotes.map(({ quote, rate }) => [quote, new Decimal(rate)]))
  const targetRates = CURRENCIES.filter((currency) => currency !== invoice.sourceCurrency).map((currency) => {
    const rate = rateByCurrency.get(currency)
    if (!rate) throw new ExchangeRateError('INVALID_RATES', `The ${currency} exchange rate is missing.`)
    return [currency, rate] as const
  })
  const maxRateDigits = Math.max(...targetRates.map(([, rate]) => rate.sd()))

  function convertAmount(amount: string): CurrencyValues {
    const [, fraction = ''] = amount.split('.')
    const places = Math.max(2, fraction.length)
    // Keep every product digit until the final rounding step.
    const Money = Decimal.clone({ precision: amount.length + maxRateDigits })
    const sourceAmount = new Money(amount)
    return Object.fromEntries([
      [invoice.sourceCurrency, amount],
      ...targetRates.map(([currency, rate]) => [
        currency, sourceAmount.times(rate).toFixed(places, Decimal.ROUND_HALF_UP),
      ]),
    ]) as CurrencyValues
  }

  function convertField({ label, amount }: Invoice['summaryAmounts'][number]) {
    return { label, values: convertAmount(amount) }
  }

  return {
    ...invoice,
    lineItems: invoice.lineItems.map((item) => ({ ...item, amounts: item.amounts.map(convertField) })),
    itemTotals: (invoice.itemTotals ?? []).map(({ description, amount, calculated }) => ({
      description,
      values: amount === null ? null : convertAmount(amount),
      calculated,
    })),
    summaryAmounts: invoice.summaryAmounts.map(convertField),
    total: convertAmount(invoice.total),
    exchangeRates,
  }
}
