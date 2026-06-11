// A tiny in-memory job queue with a rate-limited worker.
//
// At scale this is SQS/Kafka + a consumer group; here it's an in-process
// FIFO drained at CHANNEL_DRAIN_RATE jobs every CHANNEL_TICK_MS. That's
// enough to demonstrate backpressure (a 1000-recipient campaign doesn't
// fan out 1000 simultaneous callbacks) without standing up a broker.

export interface Job {
  communicationId: number;
  customerId: number;
  channel: string;
  message: string;
}

const DRAIN_RATE = Number(process.env.CHANNEL_DRAIN_RATE ?? 25);
const TICK_MS = Number(process.env.CHANNEL_TICK_MS ?? 500);

const queue: Job[] = [];
let worker: NodeJS.Timeout | null = null;
let handler: ((job: Job) => void) | null = null;

export function onJob(fn: (job: Job) => void) {
  handler = fn;
}

export function enqueue(jobs: Job[]) {
  queue.push(...jobs);
  ensureWorker();
}

export function depth() {
  return queue.length;
}

function ensureWorker() {
  if (worker) return;
  worker = setInterval(() => {
    if (queue.length === 0) {
      clearInterval(worker!);
      worker = null;
      return;
    }
    const batch = queue.splice(0, DRAIN_RATE);
    for (const job of batch) handler?.(job);
  }, TICK_MS);
}
