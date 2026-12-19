import { api, unwrap } from './api'

// Every response is labelled SIMULATED by the API. Manager only.
export const listScenarios = () => unwrap(api.get('/simulator/scenarios/'))
export const runScenario = (scenario, params) => unwrap(api.post('/simulator/run/', { scenario, params }, { timeout: 120000 }))
export const listRuns = () => unwrap(api.get('/simulator/runs/'))
export const getRun = (id) => unwrap(api.get(`/simulator/runs/${id}/`))
export const deleteRun = (id) => unwrap(api.delete(`/simulator/runs/${id}/`))
export const resetSimulator = () => unwrap(api.post('/simulator/reset/'))
