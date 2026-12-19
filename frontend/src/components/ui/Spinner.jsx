import { Loader2 } from 'lucide-react'
import { cn } from '../../utils/cn'

export const Spinner = ({ className }) => <Loader2 role="status" aria-label="Loading" className={cn('h-5 w-5 animate-spin text-ink-muted', className)} />
