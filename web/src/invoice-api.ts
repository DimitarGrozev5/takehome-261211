import type { processInvoice } from '../../src/process-invoice.ts'

export type ConvertedInvoice = Awaited<ReturnType<typeof processInvoice>>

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

  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const message = body?.error?.message
    throw new UploadError(
      typeof message === 'string' ? message : 'The invoice service is unavailable. Try again.',
      response.status >= 500 || response.status === 429,
    )
  }

  if (!body) {
    throw new UploadError('The invoice service returned an unreadable response. Try again.', true)
  }

  return body
}
