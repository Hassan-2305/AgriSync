import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { format, parseISO } from 'date-fns'
import { CHART_COLORS } from '../../utils/constants'
import { EmptyState } from '../ui'
import { BarChart3 } from 'lucide-react'

const tickDate = (d) => format(parseISO(d), 'd MMM')

/** Bookings created vs completed per day (dashboard `activity`, last 14 days). */
export function ActivityChart({ data }) {
  const total = data.reduce((n, d) => n + d.created + d.completed, 0)
  if (!data.length || total === 0) {
    return <EmptyState icon={BarChart3} title="No booking activity yet" description="Created and completed bookings will appear here day by day." />
  }
  const summary = `Bookings created and completed per day for the last ${data.length} days`
  return (
    <div role="img" aria-label={summary} className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="#E4E1D5" />
          <XAxis dataKey="date" type="category" scale="band" tickFormatter={tickDate} tick={{ fontSize: 11, fill: '#5C665F' }} tickLine={false} axisLine={{ stroke: '#D2CEBF' }} interval="preserveStartEnd" minTickGap={12} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5C665F' }} tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ fill: '#F1EFE7' }} labelFormatter={tickDate}
            contentStyle={{ borderRadius: 6, border: '1px solid #E4E1D5', fontSize: 12, boxShadow: 'none' }}
          />
          <Legend iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
          <Bar dataKey="created" name="Created" fill={CHART_COLORS.created} radius={[2, 2, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="completed" name="Completed" fill={CHART_COLORS.completed} radius={[2, 2, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
