import { Hammer } from 'lucide-react'
import { EmptyState, PageHeader, Panel } from '../components/ui'

/** Honest stand-in used by pages that are still being built. */
export function PlaceholderPage({ title, description }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <Panel>
        <EmptyState icon={Hammer} title={`${title} is under construction`} description="This screen is being built right now. The API for it already exists - check back shortly." />
      </Panel>
    </>
  )
}
