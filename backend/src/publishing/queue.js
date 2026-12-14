// Queue-based background work with BullMQ (Redis):
//  publish    — one job per target; jobId = idempotency key → duplicates are impossible
//  automation — workflow runs and delayed resumes
//  analytics  — daily incremental sync (repeatable)
//  reports    — scheduled report generation (repeatable)
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';

export const QUEUE = 'sampbuzz-publish';
export const QUEUES = { publish: QUEUE, automation: 'sampbuzz-automation', analytics: 'sampbuzz-analytics', reports: 'sampbuzz-reports' };
const jobIdOf = (key) => key.replace(/:/g, '_');

export function createConnection(url) {
  return new IORedis(url, { maxRetriesPerRequest: null });
}

export function createPublishQueue(connection, name = QUEUE) {
  return new Queue(name, { connection, defaultJobOptions: { removeOnComplete: 1000, removeOnFail: 5000 } });
}

export async function enqueuePublish(queue, { idempotencyKey, runAt, payload, attempts = 3, backoffMs = 120000 }) {
  const delay = Math.max(0, new Date(runAt).getTime() - Date.now());
  // BullMQ ignores add() when a job with the same jobId exists → duplicate prevention.
  return queue.add('publish', { idempotencyKey, ...payload }, { jobId: jobIdOf(idempotencyKey), delay, attempts, backoff: { type: 'exponential', delay: backoffMs } });
}

// All queue operations the API needs, behind one object (easy to fake in tests).
export function createQueueApi(connection, { attempts, backoffMs }) {
  const q = Object.fromEntries(Object.entries(QUEUES).map(([k, n]) => [k, createPublishQueue(connection, n)]));
  return {
    queues: q,
    enqueue: (j) => enqueuePublish(q.publish, { ...j, attempts, backoffMs }),
    async reschedule(key, runAt) { const job = await q.publish.getJob(jobIdOf(key)); if (job && (await job.isDelayed())) await job.changeDelay(Math.max(0, new Date(runAt) - Date.now())); },
    async remove(key) { const job = await q.publish.getJob(jobIdOf(key)); if (job) await job.remove().catch(() => {}); },
    automationEvent: (workspaceId, event) => q.automation.add('event', { workspaceId: String(workspaceId), event }, { removeOnComplete: 500, removeOnFail: 1000 }),
    automationResume: (executionId, delayMs) => q.automation.add('resume', { executionId: String(executionId) }, { delay: delayMs, jobId: `resume_${executionId}_${Date.now()}` }),
    scheduleReport: (reportRunId, cron) => q.reports.add('scheduled', { reportRunId }, { repeat: { pattern: cron, tz: 'UTC' }, jobId: `report_${reportRunId}` }),
    // Daily incremental analytics sync at 02:00 IST (20:30 UTC); low priority, one pass per account.
    ensureAnalyticsSchedule: () => q.analytics.add('sync-all', {}, { repeat: { pattern: '30 20 * * *', tz: 'UTC' }, jobId: 'analytics_daily' }),
  };
}

// handler(job) → result. Throwing an error with retryable=false fails the job immediately.
export function createPublishWorker(connection, handler, { concurrency = 4, name = QUEUE } = {}) {
  return new Worker(name, async (job) => {
    try {
      return await handler(job);
    } catch (e) {
      if (e && e.retryable === false) await job.discard();
      throw e;
    }
  }, { connection, concurrency, limiter: { max: 20, duration: 1000 } });
}
