import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The hexagon of the logo. Decorative: whatever it shows must also be written next to it. */
export function Hex({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span aria-hidden className={cn('grid size-11 shrink-0 place-items-center bg-brand font-semibold text-white [clip-path:polygon(50%_0,93.3%_25%,93.3%_75%,50%_100%,6.7%_75%,6.7%_25%)] [&_svg]:size-5', className)}>
      {children}
    </span>
  )
}
