import { toast } from 'sonner'
import { useText } from './i18n.ts'

/** Runs an action and shows any failure to the user. */
export function useAttempt() {
  const { t, fromServer } = useText()
  return async (action: () => Promise<unknown>) => {
    try {
      await action()
    } catch (e) {
      toast.error(t('Something went wrong'), { description: fromServer(e instanceof Error ? e.message : String(e)) })
    }
  }
}
