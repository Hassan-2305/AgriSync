import { Link } from 'react-router-dom'
import { buttonVariants, Furrow } from '../components/ui'

export default function NotFoundPage() {
  return (
    <div className="relative overflow-hidden rounded-md border border-stone-200 bg-white px-6 py-20 text-center">
      <Furrow className="text-stone-300/70" lines={10} />
      <div className="relative">
        <p className="micro-label">Error 404</p>
        <h1 className="mt-2 font-display text-3xl font-extrabold">This field is not on the map</h1>
        <p className="mx-auto mt-2 max-w-md text-ink-muted">The page you are looking for does not exist or has moved.</p>
        <Link to="/" className={`${buttonVariants({ variant: 'primary' })} mt-6`}>Back to dashboard</Link>
      </div>
    </div>
  )
}
