import express, { type ErrorRequestHandler, type RequestHandler, type Response } from 'express'
import multer from 'multer'
import { ExchangeRateError } from './exchange-rates.ts'
import { InvoiceExtractionError, MAX_PDF_BYTES } from './extract-invoice.ts'
import { processInvoice } from './process-invoice.ts'

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES, files: 1, fields: 0, parts: 1 },
}).single('file')

const extractionStatus: Record<Exclude<InvoiceExtractionError['code'], 'CONFIGURATION_ERROR'>, number> = {
  INVALID_PDF: 415,
  PDF_TOO_LARGE: 413,
  UNREADABLE_PDF: 422,
  NOT_AN_INVOICE: 422,
  UNKNOWN_CURRENCY: 422,
  UNSUPPORTED_CURRENCY: 422,
  INCOMPLETE_INVOICE: 422,
  INVALID_RESPONSE: 502,
  ANTHROPIC_ERROR: 502,
  RATE_LIMITED: 503,
}

function sendError(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ error: { code, message } })
}

const readUpload: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) {
    return sendError(res, 400, 'INVALID_UPLOAD', 'Send the PDF in a multipart form field named file.')
  }

  upload(req, res, (error: unknown) => {
    if (!error) return next()
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return sendError(res, 413, 'PDF_TOO_LARGE', 'Choose a PDF no larger than 10 MiB.')
    }
    sendError(res, 400, 'INVALID_UPLOAD', 'Upload exactly one PDF in the file field.')
  })
}

const handleError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) return next(error)
  if (error instanceof InvoiceExtractionError && error.code !== 'CONFIGURATION_ERROR') {
    return sendError(res, extractionStatus[error.code], error.code, error.message)
  }
  if (error instanceof ExchangeRateError) {
    return sendError(res, error.code === 'RATE_LIMITED' ? 503 : 502, error.code, error.message)
  }
  sendError(res, 500, 'INTERNAL_ERROR', 'Could not process the invoice. Try again.')
}

export function createApp() {
  const app = express()

  app.post('/api/invoices/convert', readUpload, async (req, res) => {
    if (!req.file) {
      return sendError(res, 400, 'MISSING_FILE', 'Choose a PDF to upload.')
    }

    const invoice = await processInvoice(req.file.buffer)
    res.json(invoice)
  })

  app.use(handleError)
  return app
}
