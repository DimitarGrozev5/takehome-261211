import { useRef, useState } from 'react'
import { CircleAlert, FileText, LoaderCircle } from 'lucide-react'
import { MAX_PDF_BYTES } from '../../src/invoice-limits.ts'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { uploadInvoice, UploadError, type ConvertedInvoice } from './invoice-api.ts'
import { InvoiceResults } from './invoice-results.tsx'
import { PdfDropzone } from './pdf-dropzone.tsx'

type UploadState =
  | { kind: 'ready' }
  | { kind: 'processing'; filename: string }
  | { kind: 'error'; message: string; retryFile?: File }
  | { kind: 'success'; filename: string; invoice: ConvertedInvoice }

export function App() {
  const [state, setState] = useState<UploadState>({ kind: 'ready' })
  const inputRef = useRef<HTMLInputElement>(null)
  const inFlight = useRef(false)
  const retryFile = state.kind === 'error' ? state.retryFile : undefined

  function chooseFile() {
    inputRef.current?.click()
  }

  async function submitFiles(files: FileList | File[]) {
    if (inFlight.current || files.length === 0) return

    if (files.length > 1) {
      setState({ kind: 'error', message: 'Choose one PDF at a time.' })
      return
    }

    const [file] = Array.from(files)
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      setState({ kind: 'error', message: 'Choose a PDF file.' })
      return
    }

    if (file.size > MAX_PDF_BYTES) {
      setState({ kind: 'error', message: 'Choose a PDF no larger than 10 MiB.' })
      return
    }

    inFlight.current = true
    setState({ kind: 'processing', filename: file.name })
    try {
      const invoice = await uploadInvoice(file)
      setState({ kind: 'success', filename: file.name, invoice })
    } catch (error) {
      setState({
        kind: 'error',
        message: error instanceof UploadError ? error.message : 'Could not process the invoice. Try again.',
        retryFile: error instanceof UploadError && !error.retryable ? undefined : file,
      })
    } finally {
      inFlight.current = false
    }
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-5 py-5 sm:px-8">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <FileText className="size-[19px]" aria-hidden="true" />
          </div>
          <span className="text-[17px] font-semibold tracking-tight">Invoice Reader</span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 pb-12 pt-9 sm:px-8 sm:pt-12">
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          aria-label="Invoice PDF"
          hidden
          onChange={(event) => {
            if (event.currentTarget.files) void submitFiles(event.currentTarget.files)
            event.currentTarget.value = ''
          }}
        />
        <div role="status" className="sr-only">
          {state.kind === 'processing' && `Reading ${state.filename} and fetching exchange rates.`}
          {state.kind === 'success' && `Invoice ready. Detected currency is ${state.invoice.sourceCurrency}.`}
        </div>

        {state.kind === 'success' ? (
          <InvoiceResults
            invoice={state.invoice}
            filename={state.filename}
            uploadControl={<PdfDropzone compact onChooseFile={chooseFile} onDropFiles={submitFiles} />}
          />
        ) : (
          <div className="mx-auto max-w-2xl">
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Upload an invoice</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base">
              See your invoice amounts in US dollars, euros, and British pounds.
            </p>

            {state.kind === 'error' && (
              <Alert variant="destructive" className="mt-6 gap-y-1 bg-card p-4">
                <CircleAlert aria-hidden="true" />
                <AlertTitle>Couldn’t process the invoice</AlertTitle>
                <AlertDescription>{state.message}</AlertDescription>
                {retryFile && (
                  <Button
                    className="col-start-2 mt-2 h-11 w-fit px-4"
                    variant="outline"
                    onClick={() => void submitFiles([retryFile])}
                  >
                    Try again
                  </Button>
                )}
              </Alert>
            )}

            {state.kind === 'processing' ? (
              <section className="mt-6 flex min-h-64 flex-col items-center justify-center rounded-xl border border-border bg-card px-6 py-10 text-center shadow-sm" aria-busy="true">
                <div className="mb-4 grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground">
                  <LoaderCircle className="size-6 motion-safe:animate-spin" aria-hidden="true" />
                </div>
                <h2 className="text-lg font-semibold">Processing invoice</h2>
                <p className="mt-1 max-w-full break-all text-sm text-muted-foreground">{state.filename}</p>
                <p className="mt-3 text-sm text-muted-foreground">Reading the PDF and fetching current exchange rates.</p>
              </section>
            ) : (
              <PdfDropzone onChooseFile={chooseFile} onDropFiles={submitFiles} />
            )}
          </div>
        )}
      </main>
    </div>
  )
}
