// Rule-based automation engine: trigger → condition → action → delay → approval → completion.
// Steps run in order. A delay or approval pauses the run and returns a resume point; the caller
// persists it (automation_executions) and resumes later via a BullMQ delayed job or an approval.
export const TRIGGERS = ['blog_published', 'campaign_created', 'publish_failed', 'schedule_weekly', 'content_uploaded', 'link_clicks_threshold'];
export const ACTIONS = ['create_social_task', 'apply_templates', 'submit_for_approval', 'publish_to_accounts', 'generate_tracking_links', 'create_schedule', 'assign_executives', 'record_error', 'retry_publish', 'notify', 'collect_analytics', 'generate_report', 'create_drafts'];

const OPS = {
  eq: (a, b) => a === b, neq: (a, b) => a !== b, gt: (a, b) => a > b, gte: (a, b) => a >= b, lt: (a, b) => a < b, lte: (a, b) => a <= b,
  contains: (a, b) => (Array.isArray(a) ? a.includes(b) : String(a ?? '').includes(b)), exists: (a) => a != null,
};
const get = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);

export function validateWorkflow(w) {
  const errors = [];
  if (!TRIGGERS.includes(w.trigger?.event)) errors.push('Unknown trigger');
  (w.steps || []).forEach((s, i) => {
    if (s.kind === 'action' && !ACTIONS.includes(s.params?.type)) errors.push(`Step ${i + 1}: unknown action`);
    if (s.kind === 'condition' && !OPS[s.params?.op]) errors.push(`Step ${i + 1}: unknown operator`);
    if (s.kind === 'delay' && !(s.params?.ms > 0)) errors.push(`Step ${i + 1}: delay must be > 0`);
  });
  return errors;
}

// run({ workflow, event, startAt=0, context={} }, execute(actionType, params, ctx) → Promise<partialCtx>)
export async function runWorkflow({ workflow, event, startAt = 0, context = {} }, execute) {
  if (!workflow.enabled) return { status: 'skipped', reason: 'disabled' };
  if (startAt === 0 && workflow.trigger.event !== event.type) return { status: 'skipped', reason: 'trigger_mismatch' };
  let ctx = { event, ...context };
  const log = [];
  for (let i = startAt; i < workflow.steps.length; i++) {
    const s = workflow.steps[i];
    if (s.kind === 'condition') {
      const ok = OPS[s.params.op](get(ctx, s.params.field), s.params.value);
      log.push({ step: i, kind: 'condition', ok });
      if (!ok) return { status: 'stopped', at: i, log, context: ctx };
    } else if (s.kind === 'action') {
      const out = await execute(s.params.type, s.params, ctx);
      ctx = { ...ctx, ...(out || {}) };
      log.push({ step: i, kind: 'action', type: s.params.type });
    } else if (s.kind === 'delay') {
      log.push({ step: i, kind: 'delay', ms: s.params.ms });
      return { status: 'waiting', resumeAt: i + 1, delayMs: s.params.ms, log, context: ctx };
    } else if (s.kind === 'approval') {
      log.push({ step: i, kind: 'approval' });
      return { status: 'awaiting_approval', resumeAt: i + 1, approverLevel: s.params?.level || 'manager', log, context: ctx };
    } else if (s.kind === 'complete') {
      break;
    }
  }
  return { status: 'completed', log, context: ctx };
}
