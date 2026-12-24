import { AtSign, Loader2 } from 'lucide-react'
import * as React from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useSetProfileHandle } from '@/features/squad/hooks'
import { buildProfileLink } from '@/lib/squad-invites'
import { HANDLE_PATTERN, handleProblem } from '@/lib/squads'

export interface EditHandleDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentHandle: string | null
}

export function EditHandleDialog({
  open,
  onOpenChange,
  currentHandle,
}: EditHandleDialogProps) {
  const setHandleMutation = useSetProfileHandle()
  const inputId = React.useId()
  const helpId = React.useId()
  const errorId = React.useId()
  const [draft, setDraft] = React.useState(currentHandle ?? '')
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!open) return
    setDraft(currentHandle ?? '')
    setError(null)
  }, [open, currentHandle])

  const clean = draft.replace(/^@/, '').trim()
  const isValid = HANDLE_PATTERN.test(clean)
  const isUnchanged = Boolean(currentHandle) && clean === currentHandle
  const isEditing = Boolean(currentHandle)

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (isUnchanged) {
      onOpenChange(false)
      return
    }
    const problem = handleProblem(clean)
    if (problem) {
      setError(problem)
      return
    }
    setError(null)
    setHandleMutation.mutate(clean, {
      onSuccess: () => onOpenChange(false),
      onError: (err) =>
        setError(err instanceof Error ? err.message : 'Could not save username.'),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit username' : 'Set up your username'}</DialogTitle>
          <DialogDescription>
            Choose a public @username for your profile link, QR card, and squads — your real name
            and email stay private.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor={inputId}>Username</Label>
              <span className="text-muted-foreground text-xs tabular-nums">
                {clean.length}/20
              </span>
            </div>
            <div className="relative">
              <AtSign
                aria-hidden
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              />
              <Input
                id={inputId}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value)
                  if (error) setError(null)
                }}
                maxLength={20}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder="e.g. night_owl"
                className="pl-9"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? `${helpId} ${errorId}` : helpId}
              />
            </div>

            {isValid ? (
              <p id={helpId} className="text-muted-foreground text-xs break-all">
                Profile link:{' '}
                <span className="text-foreground font-mono">{buildProfileLink(clean)}</span>
              </p>
            ) : (
              <p id={helpId} className="text-muted-foreground text-xs">
                Use 3 to 20 letters, numbers, or underscores (no spaces).
              </p>
            )}

            {error ? (
              <p id={errorId} role="alert" className="text-destructive text-xs">
                {error}
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={setHandleMutation.isPending}>
              {setHandleMutation.isPending ? <Loader2 className="animate-spin" /> : null}
              {isEditing ? 'Save username' : 'Claim username'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
