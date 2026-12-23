import type { ReactNode } from 'react'

/** Title bar at the top of every pane, so that neighbouring panes line up. */
export function Bar({ title, before, detail, children }: { title: string; before?: ReactNode; detail?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex min-h-16 shrink-0 items-center gap-3 border-b px-4 py-2 md:px-6">
      {before}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-lg leading-tight font-semibold tracking-tight">{title}</h2>
        {detail && <p className="truncate text-muted-foreground">{detail}</p>}
      </div>
      {children}
    </header>
  )
}
