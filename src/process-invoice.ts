import { convertInvoice } from './convert-invoice.ts'
import { fetchRates } from './exchange-rates.ts'
import { extractInvoice } from './extract-invoice.ts'

export async function processInvoice(pdf: Buffer) {
  const invoice = await extractInvoice(pdf)
  const rates = await fetchRates(invoice.sourceCurrency)
  return convertInvoice(invoice, rates)
}
