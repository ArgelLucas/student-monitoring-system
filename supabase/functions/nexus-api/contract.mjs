export const ROLES = ['orchestrator','project-manager','developer','qa','security'];
const STATES = ['running','completed','tested','blocked','error','revision_requested','awaiting_human_review'];
export function runId(value) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Invalid run ID');
  return value;
}
export function validateEvents(value) {
  if (!Array.isArray(value) || !value.length || value.length > 100) throw new Error('Invalid mission events');
  return value.map(e => {
    if (!e || !ROLES.includes(e.agent) || !STATES.includes(e.state) ||
      typeof e.detail !== 'string' || e.detail.length > 5000 ||
      typeof e.at !== 'string' || !Number.isFinite(Date.parse(e.at))) throw new Error('Invalid mission event');
    return {agent:e.agent,state:e.state,detail:e.detail,at:e.at};
  });
}
export function missionState(events) {
  return events.filter(e=>e.agent==='orchestrator').at(-1)?.state || 'unknown';
}
export function canReview(run, events, decision) {
  const state=missionState(events);
  return run.status==='completed' && run.conclusion==='success' &&
    ['blocked','awaiting_human_review'].includes(state) &&
    (decision==='reject' || (decision==='acknowledge' && state==='awaiting_human_review'));
}
export function normalizeRun(run) {
  return {id:runId(run.id),attempt:Number(run.run_attempt)||1,status:String(run.status),conclusion:run.conclusion||null,
    created_at:run.created_at,updated_at:run.updated_at,started_at:run.run_started_at||run.created_at,
    sha:String(run.head_sha||'').slice(0,40),url:'https://github.com/ArgelLucas/gh-aw-trial/actions/runs/'+run.id};
}
export function isOfficeRun(run) {
  return run.head_branch==='main' && String(run.path||'').split('@')[0]==='.github/workflows/nexus-office.yml';
}

export function missionProfile(value='overnight') {
  if(!['overnight','hardened','audit'].includes(value))throw new Error('Invalid mission profile');
  return value;
}
