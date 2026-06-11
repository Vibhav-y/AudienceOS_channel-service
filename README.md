# AudienceOS Channel Service

A compact, production-style take-home assignment implementation for an async outbound communication service. The service accepts a batch of messages, places them into an in-memory rate-limited queue, simulates downstream engagement events, and posts callbacks to a CRM-style receipt endpoint with retry/backoff and dead-letter handling.

---

## 1. What this service does

This project is designed to demonstrate the following real-world concerns in a small, runnable codebase:

- Async ingestion of campaign messages via HTTP
- Backpressure-aware queue processing with a configurable drain rate
- Simulation of a realistic communication lifecycle (sent → delivered → opened → read → clicked → converted / failed)
- Outbox-style callback delivery to a CRM endpoint
- Retry + exponential backoff for transient failures
- Dead-letter capture for permanent failures
- Idempotent callback semantics via `idempotencyKey`

This is intentionally built as a simplified “take-home assignment” version of a larger channel orchestration system.

---

## 2. High-level architecture

```mermaid
flowchart LR
    A[CRM / Campaign Launcher] -->|POST /send| B[Hono HTTP API]
    B --> C[In-memory Queue]
    C --> D[Rate-limited Worker]
    D --> E[Lifecycle Simulator]
    E --> F[Callback Poster]
    F --> G[CRM Receipt Endpoint]
    F --> H[Dead-Letter Log]
```

### Flow summary

1. A caller sends a batch of communications to `POST /send`.
2. The API validates the payload and enqueues the jobs.
3. A background worker drains the queue in small batches.
4. Each job is simulated through an engagement lifecycle.
5. Callback events are posted to the CRM receipt endpoint.
6. Retry logic handles transient failures, and unrecoverable events are recorded as dead letters.

---

## 3. End-to-end event flow

```mermaid
sequenceDiagram
    participant Client as Caller / CRM
    participant API as channel-service
    participant Queue as In-memory Queue
    participant Worker as Worker
    participant Sim as Simulator
    participant CB as Callback Poster
    participant CRM as Receipt Endpoint

    Client->>API: POST /send { messages: [...] }
    API->>Queue: enqueue(messages)
    API-->>Client: 202 Accepted

    loop every CHANNEL_TICK_MS
        Worker->>Queue: drain up to CHANNEL_DRAIN_RATE
        Worker->>Sim: simulate(job)
        Sim->>CB: postCallback(event)
        CB->>CRM: POST /receipt
        alt success
            CRM-->>CB: 2xx
        else transient failure
            CB->>CB: retry with exponential backoff
        else permanent failure
            CB->>CB: add to dead-letter log
        end
    end
```

---

## 4. Why this design matters

The assignment simulates a realistic production constraint: the CRM should not be overwhelmed by a large burst of outgoing events.

### Design choices

- The queue is intentionally small and in-memory to keep the assignment easy to run locally.
- The worker drains a bounded number of jobs per tick (`CHANNEL_DRAIN_RATE`) to introduce backpressure.
- The simulator injects randomness to mimic real-world event timing, duplicates, and reordering.
- Callbacks include `idempotencyKey` and `eventTimestamp`, which are essential for safe retry semantics in the downstream CRM system.

This turns the assignment into a practical demonstration of:

- asynchronous delivery
- rate limiting
- resiliency under flaky network conditions
- observability via queue depth and dead-letter counts

---

## 5. Project structure

```text
src/
  callback.ts   # HTTP callback posting, retries, DLQ
  index.ts       # Hono API entry point
  queue.ts       # In-memory queue + worker
  simulator.ts   # Generates lifecycle events and schedules callbacks
```

### Responsibilities

| File | Responsibility |
| --- | --- |
| `src/index.ts` | Starts the HTTP server and exposes the `/health` and `/send` endpoints |
| `src/queue.ts` | Holds the in-memory queue and manages the worker loop |
| `src/simulator.ts` | Creates realistic event lifecycles and schedules posting of callbacks |
| `src/callback.ts` | Sends callbacks to the CRM endpoint, retries, and records dead letters |

---

## 6. API contract

### Health check

GET `/health`

Returns basic service status and queue metrics.

Example response:

```json
{
  "ok": true,
  "service": "channel-service",
  "queueDepth": 12,
  "deadLetters": 1
}
```

### Enqueue a batch of communications

POST `/send`

Request body:

```json
{
  "messages": [
    {
      "communicationId": 101,
      "customerId": 42,
      "channel": "email",
      "message": "Welcome to the campaign"
    }
  ]
}
```

Response:

```json
{
  "accepted": 1,
  "queueDepth": 1
}
```

Status code:

- `202 Accepted` when the batch is accepted for async processing
- `400 Bad Request` if `messages[]` is missing or empty

---

## 7. Runtime behavior and key logic

### Queue behavior

The worker drains the queue in batches of `CHANNEL_DRAIN_RATE` every `CHANNEL_TICK_MS` milliseconds.

Default values:

- `CHANNEL_DRAIN_RATE = 25`
- `CHANNEL_TICK_MS = 500`

This means the service processes jobs gradually instead of firing everything at once.

### Simulation behavior

The simulator generates a realistic sequence of events for each communication:

- `sent`
- `delivered`
- `opened`
- `read`
- `clicked`
- `converted`
- or `failed`

The event probabilities are configurable in code and intentionally mimic real engagement distributions.

### Callback delivery behavior

Each callback is sent to:

- `BACKEND_RECEIPT_URL` (default: `http://localhost:3000/receipt`)

Retry policy:

- up to 4 attempts total
- exponential backoff (`100ms`, `200ms`, `400ms`, etc.) with jitter

If the endpoint returns a 4xx error, the delivery is treated as permanent and stops retrying.
If the endpoint returns 5xx or the request fails due to network issues, retry is attempted.

A failed callback after all retries goes into the dead-letter log.

---

## 8. Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `CHANNEL_PORT` | `4000` | Port used by the HTTP server |
| `CHANNEL_DRAIN_RATE` | `25` | Number of jobs drained per tick |
| `CHANNEL_TICK_MS` | `500` | Worker interval in milliseconds |
| `BACKEND_RECEIPT_URL` | `http://localhost:3000/receipt` | CRM callback destination |

---

## 9. How to run locally

### Prerequisites

- Node.js 22+
- npm

### Install dependencies

```sh
npm install
```

### Start the service

```sh
npm run dev
```

The service will start on port `4000` by default.

### Build for production

```sh
npm run build
```

### Start the production build

```sh
npm start
```

---

## 10. Docker support

This project includes a Dockerfile for containerized execution.

### Build the image

```sh
docker build -t audienceos-channel-service .
```

### Run the container

```sh
docker run -p 4000:4000 audienceos-channel-service
```

---

## 11. Example usage

### 1. Health check

```sh
curl http://localhost:4000/health
```

### 2. Submit a batch of messages

```sh
curl -X POST http://localhost:4000/send \
  -H 'Content-Type: application/json' \
  -d '{
    "messages": [
      {"communicationId": 1, "customerId": 101, "channel": "email", "message": "Hello"}
    ]
  }'
```

### 3. Observe queue depth

```sh
curl http://localhost:4000/health
```

You will see queue depth increase immediately after enqueueing jobs and then decrease as the worker processes them.

---

## 12. What to highlight in a take-home assignment submission

If you are presenting this project as a take-home assignment, these are the strongest talking points:

1. The system is asynchronous by design, which avoids blocking the caller on slow downstream operations.
2. The queue and worker provide controlled throughput and simulate real-world backpressure management.
3. The callback path is resilient: retries, jitter, and dead-letter handling are all built in.
4. The implementation is intentionally simple enough to reason about quickly, while still reflecting production concerns.

A strong summary statement would be:

> This service accepts bursts of campaign communications, applies controlled asynchronous processing, simulates realistic engagement events, and delivers callbacks with retry resilience and dead-letter handling — all in a compact, runnable implementation suitable for a take-home assignment.

---

## 13. Next improvement ideas

If you want to extend this assignment further, good next steps would be:

- Replace the in-memory queue with Redis, RabbitMQ, Kafka, or SQS
- Add structured logs and metrics (Prometheus/OpenTelemetry)
- Persist dead letters to disk or a database
- Add tests for queue draining, retries, and idempotent callback behavior
- Add OpenAPI documentation for the HTTP API

---

This README is intentionally comprehensive so the project can be understood quickly by reviewers, interviewers, or grading teams while still remaining easy to run and explore locally.
