// Simulates the lifecycle of one communication and emits callbacks.
//
// We model a realistic funnel with branch probabilities, assign each event a
// monotonic *logical* event_timestamp, then DELIBERATELY perturb how the
// callbacks arrive at the CRM:
//   - out-of-order: real-world arrival order is shuffled vs logical order
//   - duplicates:   some events are delivered twice (same idempotency_key)
//   - (transient receiver 5xx is handled by callback.ts retry/backoff)
// The CRM must therefore be idempotent and order-independent — which it is.
import { postCallback, type Callback } from "./callback.js";
import type { Job } from "./queue.js";

const P = {
  delivered: 0.9, // else failed
  opened: 0.7,
  read: 0.85, // given opened
  clicked: 0.45, // given opened
  converted: 0.3, // given clicked
};

function chance(p: number) {
  return Math.random() < p;
}

// Build the ordered list of events this communication will experience.
function lifecycle(job: Job): Callback[] {
  const types: string[] = ["sent"];
  if (chance(P.delivered)) {
    types.push("delivered");
    if (chance(P.opened)) {
      types.push("opened");
      if (chance(P.read)) types.push("read");
      if (chance(P.clicked)) {
        types.push("clicked");
        if (chance(P.converted)) types.push("converted");
      }
    }
  } else {
    types.push("failed");
  }

  const t0 = Date.now();
  return types.map((eventType, i) => ({
    communicationId: job.communicationId,
    customerId: job.customerId,
    channel: job.channel,
    eventType,
    eventTimestamp: new Date(t0 + i * 1000).toISOString(), // logical order
    idempotencyKey: `${job.communicationId}:${eventType}`,
  }));
}

export function simulate(job: Job) {
  const events = lifecycle(job);

  // Schedule each callback at a real-time delay. Add jitter so arrivals can
  // overlap/reorder, and occasionally fire a duplicate.
  events.forEach((cb, i) => {
    const baseDelay = (i + 1) * 600;
    const jitter = Math.random() * 800; // can push an event past its successor
    setTimeout(() => void postCallback(cb), baseDelay + jitter);

    if (Math.random() < 0.1) {
      // duplicate callback — CRM should dedupe on idempotency_key
      setTimeout(() => void postCallback(cb), baseDelay + jitter + 300);
    }
  });
}
