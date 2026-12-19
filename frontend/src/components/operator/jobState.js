/** Where is this job in the operator's flow?  start -> work -> confirm -> done */
export function jobStage(job) {
  const ex = job.execution
  if (job.status === 'completed' || ex?.farmer_confirmed) return 'done'
  if (!ex) return 'start'
  if (ex.status === 'running' || ex.status === 'paused') return 'work'
  return 'confirm' // completed / disputed / verified without confirmation
}

export const STAGE_LABEL = { start: 'Ready to start', work: 'In progress', confirm: 'Farmer confirmation', done: 'Done' }
export const STEPS = [
  { key: 'start', en: 'Start', hi: 'शुरू' },
  { key: 'work', en: 'Work', hi: 'काम' },
  { key: 'confirm', en: 'Confirm', hi: 'पुष्टि' },
  { key: 'done', en: 'Done', hi: 'पूर्ण' },
]
export const stageIndex = (stage) => STEPS.findIndex((s) => s.key === stage)

export const unitLabel = (unit) => ({ acre: 'acres', hour: 'hours', day: 'days' }[unit] || unit)

export const OP_LABEL = {
  start: 'Start job', pause: 'Pause', resume: 'Resume', downtime: 'Downtime', fuel: 'Fuel fill', breakdown: 'Breakdown report',
  complete: 'Finish job', confirm: 'Farmer confirmation', photo: 'Photo',
}
