import { createContext, useContext, useState, type ReactNode } from 'react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useText, type Text } from '@/lib/i18n.ts'

type Question = { title: Text; description: Text; action: Text; destructive?: boolean }
const ConfirmContext = createContext<(question: Question) => Promise<boolean>>(async () => false)

/** Like window.confirm, with the shadcn dialog. */
export const useConfirm = () => useContext(ConfirmContext)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useText()
  const [open, setOpen] = useState(false)
  // Kept after closing, so the text doesn't vanish during the exit animation.
  const [pending, setPending] = useState<Question & { answer: (yes: boolean) => void }>()

  const ask = (question: Question) => new Promise<boolean>((answer) => { setPending({ ...question, answer }); setOpen(true) })

  return (
    <ConfirmContext value={ask}>
      {children}
      <AlertDialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) pending?.answer(false) }}>
        {pending && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t(pending.title)}</AlertDialogTitle>
              <AlertDialogDescription>{t(pending.description)}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
              {/* Runs before onOpenChange, and a promise keeps its first answer. */}
              <AlertDialogAction variant={pending.destructive ? 'destructive' : 'default'} onClick={() => pending.answer(true)}>{t(pending.action)}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </ConfirmContext>
  )
}
