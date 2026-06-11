// Posts engagement callbacks to the CRM receipt endpoint, with retry +
// exponential backoff and a dead-letter log for permanent failures.
//
// Real providers retry webhooks against your endpoint; we model the same so
// the CRM side must be idempotent. Each callback carries an idempotency_key
// and a logical event_timestamp so the receiver can dedupe and order.

const RECEIPT_URL =
  process.env.BACKEND_RECEIPT_URL ?? "http://localhost:3000/receipt";
const MAX_ATTEMPTS = 4;

export interface Callback {
  communicationId: number;
  customerId: number;
  channel: string;
  eventType: string;
  eventTimestamp: string; // ISO, logical order
  idempotencyKey: string;
}

const deadLetters: Callback[] = [];
export function deadLetterCount() {
  return deadLetters.length;
}

export async function postCallback(cb: Callback) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(RECEIPT_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(cb),
      });
      if (res.ok) return;
      // 5xx → transient, retry; 4xx → permanent, stop.
      if (res.status < 500) break;
    } catch {
      // network error → transient, retry
    }
    if (attempt < MAX_ATTEMPTS) {
      await sleep(2 ** attempt * 100 + Math.random() * 100); // backoff + jitter
    }
  }
  deadLetters.push(cb);
  console.warn(
    `[DLQ] gave up on ${cb.eventType} for comm ${cb.communicationId} (${deadLetters.length} dead-lettered)`,
  );
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
