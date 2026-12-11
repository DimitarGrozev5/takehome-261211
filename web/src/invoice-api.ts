import { z } from 'zod'
import { CURRENCIES, DECIMAL_AMOUNT_PATTERN } from '../../src/currencies.ts'
import type { processInvoice } from '../../src/process-invoice.ts'

export type ConvertedInvoice = Awaited<ReturnType<typeof processInvoice>>

const currency = z.enum(CURRENCIES)
const values = z.record(currency, z.string().regex(DECIMAL_AMOUNT_PATTERN))
const amount = z.object({ label: z.string().min(1), values })
const invoiceResponse = z.object({
  sourceCurrency: currency,
  currencyEvidence: z.string().min(1),
  lineItems: z.array(z.object({
    description: z.string().min(1),
    amounts: z.array(amount).min(1),
  })).min(1),
  itemTotals: z.array(z.object({
    description: z.string().min(1),
    values: values.nullable(),
    calculated: z.boolean(),
  })).default([]),
  summaryAmounts: z.array(amount),
  total: values,
  totalOrigin: z.enum(['printed', 'calculated']).default('printed'),
  exchangeRates: z.object({
    provider: z.literal('Frankfurter'),
    base: currency,
    quotes: z.array(z.object({
      quote: currency,
      rate: z.number().positive(),
      date: z.iso.date(),
    })).length(CURRENCIES.length - 1),
  }),
})
const errorResponse = z.object({ error: z.object({ message: z.string() }) })

export class UploadError extends Error {
  readonly retryable: boolean

  constructor(message: string, retryable: boolean) {
    super(message)
    this.retryable = retryable
  }
}

export async function uploadInvoice(file: File): Promise<ConvertedInvoice> {
  const form = new FormData()
  form.append('file', file)

  const response = await fetch('/api/invoices/convert', {
    method: 'POST',
    body: form,
  }).catch(() => {
    throw new UploadError('Could not reach the invoice service. Check your connection and try again.', true)
  })

  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = errorResponse.safeParse(body)
    throw new UploadError(
      error.success ? error.data.error.message : 'The invoice service is unavailable. Try again.',
      response.status >= 500 || response.status === 429,
    )
  }

  const invoice = invoiceResponse.safeParse(body)
  if (!invoice.success) {
    throw new UploadError('The invoice service returned an unreadable response. Try again.', true)
  }

  return invoice.data
}
