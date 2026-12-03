import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Borderless round icon button; the label goes in title / aria-label. */
export const ICON_BUTTON =
  "relative inline-flex size-10 flex-none items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground active:scale-90 active:bg-foreground/10 disabled:pointer-events-none [&_svg]:size-[18px]"
export const ICON_BUTTON_ACTIVE = "bg-foreground/[0.07] text-foreground"
