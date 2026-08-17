# Architecture

## Target production pipeline

```
User
  │
  ▼
Next.js (frontend/)                  — problem UI, code editor, live verdict polling
  │  REST calls
  ▼
Spring Boot / Express API (backend/) — auth, problem CRUD, submission intake
  │  publishes SubmissionCreated event
  ▼
Submission Queue → Kafka (topic: submissions)
  │  consumed by N workers in the same consumer group
  ▼
Judge Workers (infra/judge-worker/)  — one Kafka consumer per replica
  │  for each test case, spins up:
  ▼
Docker Sandbox (infra/docker/judge-sandbox.*.Dockerfile)
  --network none · --pids-limit 64 · --memory <limit> · --cap-drop ALL
  --read-only · runs as non-root
  │  compiles, runs, measures time/memory, compares stdout
  ▼
Result → Kafka (topic: results) → API updates Postgres → frontend polls/websockets
```

## Why each piece exists

**Kafka, not a plain queue.** Submissions need to be durable (a crashed
worker shouldn't lose a submission), replayable (rerun judging after a
judge bugfix), and load-balanced across an elastic worker fleet. Kafka's
consumer groups give you all three for free — add/remove judge-worker
replicas and Kafka rebalances partitions automatically. A Redis list or
SQS queue could work too, but Kafka is the standard choice once you also
want a separate `results` topic and potential future consumers (e.g. an
analytics pipeline reading every submission).

**Docker sandbox per submission, not a shared execution host.**
Untrusted code needs airtight isolation: no network access (can't
exfiltrate data or attack other services), a memory ceiling enforced by
the kernel (cgroups), a process-count ceiling (fork bomb protection), a
read-only filesystem, and no elevated capabilities. A single
long-lived "runner" process executing arbitrary code without these
boundaries is a critical vulnerability. Spinning up a disposable
container per submission (or per test case) and destroying it
immediately (`--rm`) contains any damage to that one container.

**Judge Workers as a separate horizontally-scalable tier.** Judging is
CPU-bound and bursty (contests cause spikes). Decoupling it from the API
tier means the API stays responsive under load, and you scale judging
capacity independently — `docker compose up --scale judge-worker=N` or
the Kubernetes HPA in `infra/k8s/`.

**Postgres for state.** Submissions, results, leaderboard aggregates,
and contest state need transactional consistency and indexed queries
(e.g. "all accepted submissions for this problem" for plagiarism
checks). The demo mode's JSON files are a stand-in for this exact same
relational shape (see `infra/sql/schema.sql`), swapped in so the demo
runs with zero external services.

## How demo mode differs (and why that's OK for local use)

| Concern | Demo mode | Production mode |
|---|---|---|
| Queue | in-process array (`submissionQueue.js`) | Kafka topic `submissions` |
| Isolation | `child_process` + `ulimit` on the host | disposable Docker container, `--network none`, cgroup limits |
| Storage | JSON files (`backend/data/`) | Postgres (`infra/sql/schema.sql`) |
| Worker scaling | single process, sequential | N replicas in a Kafka consumer group, autoscaled |
| Judging algorithm | identical | identical |

Everything under `infra/` is written to production standards and is the
natural upgrade path — swap `submissionQueue.enqueue()` for a Kafka
producer call, swap `db.js` for Postgres queries, and point the frontend
at the production `backend` service. The judging logic itself
(`judgeService.js` ↔ `worker.js`) doesn't change.

## Plagiarism detection design

Uses k-gram shingling (sliding windows of 5 tokens) + Jaccard similarity
over normalized, tokenized source code (comments stripped, string
literals collapsed to placeholders). This is the same family of
technique as MOSS/JPlag, scaled down: it's robust to variable renaming
and reordering of unrelated statements, while still catching
structurally-copied code. Runs only against other users' *accepted*
submissions to the same problem, in the same language, after a new
submission is judged ACCEPTED. Flags at ≥75% similarity; the score and
matched submission ID are surfaced to the submitter (and, in a real
deployment, to admins for review) — nothing is auto-rejected, since
similarity alone isn't proof.

## Contest scoring

ACM/Codeforces-style: each solved problem is worth 100 points minus 10
per wrong attempt on that problem (floor 20), and ties are broken by
total penalty time (time-to-solve + 5 minutes per wrong attempt,
summed across all solved problems). Unsolved problems contribute 0.
