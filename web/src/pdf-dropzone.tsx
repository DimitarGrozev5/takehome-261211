import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function PdfDropzone({ onChooseFile, onDropFiles, compact = false }: {
  onChooseFile: () => void
  onDropFiles: (files: FileList) => void
  compact?: boolean
}) {
  const [isDragging, setIsDragging] = useState(false)
  const dragDepth = useRef(0)

  return (
    <section
      aria-label={compact ? 'Replace invoice PDF' : 'PDF upload'}
      className={cn(
        'flex items-center rounded-xl border border-dashed border-input bg-card transition-colors',
        compact
          ? 'flex-wrap justify-between gap-3 px-4 py-2.5'
          : 'mt-6 min-h-64 flex-col justify-center px-6 py-10 text-center shadow-sm',
        isDragging && 'border-primary bg-accent',
      )}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        dragDepth.current++
        setIsDragging(true)
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setIsDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        dragDepth.current = 0
        setIsDragging(false)
        onDropFiles(event.dataTransfer.files)
      }}
    >
      {!compact && (
        <div className="mb-4 grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground">
          <Upload className="size-5" aria-hidden="true" />
        </div>
      )}
      {compact ? (
        <p className="text-sm font-medium">Drop another PDF here</p>
      ) : (
        <>
          <h2 className="text-lg font-semibold">Drag and drop your PDF here</h2>
          <p className="mt-1 text-sm text-muted-foreground">One PDF up to 10 MiB</p>
        </>
      )}
      <Button
        className={cn('h-11 px-4', !compact && 'mt-5')}
        variant={compact ? 'outline' : 'default'}
        onClick={onChooseFile}
      >
        Choose PDF
      </Button>
    </section>
  )
}
