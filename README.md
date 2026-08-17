# Online Judge — Simplified LeetCode Clone

A full-stack online judge: submit Java/C++/Python solutions, get judged
against visible + hidden test cases with real time/memory limits,
compete on a leaderboard, run contests, and get flagged for plagiarism.

Two ways to run it:

| Mode | What it uses | Setup time | Use for |
|---|---|---|---|
| **Demo mode** | Node/Express + Next.js, judging runs in-process via `child_process` | ~2 min | Local dev, trying it out, coding interviews prep |
| **Production mode** | Kafka + Docker-sandboxed judge workers + Postgres, horizontally scalable | ~5 min (needs Docker) | Deploying for real users |

The judging *algorithm* (compile → run each test case → enforce limits →
compare output → measure time/memory → check plagiarism) is identical in
both modes — only the isolation boundary changes. See
[`ARCHITECTURE.md`](./docs/ARCHITECTURE.md) for the full breakdown of how
demo mode maps onto the target architecture:

```
User → Next.js → Spring Boot/API → Submission Queue → Kafka →
Judge Workers → Docker Sandbox → Result
```

---

## Quick start — Demo mode (no Docker/Kafka required)

Requires: Node.js 18+, Python 3, g++ (all standard on Linux/macOS; for
Windows use WSL). Java grading requires a JDK (`javac`) — Python and C++
work out of the box.

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env
npm start
# → Online Judge backend listening on http://localhost:4000

# 2. Frontend (new terminal)
cd frontend
npm install
cp .env.example .env.local
npm run dev
# → http://localhost:3000
```

Open **http://localhost:3000**, pick a problem, write code, hit Submit.
Judging happens for real: your code is compiled/run in a temp directory
via `child_process`, killed on timeout, measured for memory via
`/proc/<pid>/status`, and compared against the problem's test cases
(including hidden ones you never see the input/output for).

Try submitting the same accepted solution under two different usernames
on the same problem — you'll see the plagiarism similarity score fire on
the second submission.

---

## Production mode (Kafka + Docker sandbox, horizontally scalable)

Requires: Docker + Docker Compose.

```bash
docker compose up --build
```

This brings up:
- **Zookeeper + Kafka** — the submission/result queue
- **Postgres** — replaces the demo's JSON files (schema: `infra/sql/schema.sql`)
- **backend** — REST API (port 4000), publishes submissions to Kafka
- **judge-worker** (×2 by default) — Kafka consumer group; for each
  submission, launches a **fresh, disposable, network-isolated Docker
  container** (`infra/docker/judge-sandbox.*.Dockerfile`) with:
  - `--network none` — no internet/DB access from user code
  - `--pids-limit 64` — fork-bomb protection
  - `--memory <problem limit>` `--memory-swap` same — hard memory cap
  - `--cap-drop ALL --security-opt no-new-privileges` — no privilege escalation
  - `--read-only` + tmpfs — no persistent writes
  - runs as non-root `nobody`
- **frontend** — Next.js (port 3000)

Scale judging independently of everything else:
```bash
docker compose up --scale judge-worker=8
```
In Kubernetes, `infra/k8s/judge-worker-deployment.yaml` does the same
with an HPA that autoscales 2→20 replicas on CPU. Kafka's consumer-group
rebalancing spreads submissions across all running workers automatically
— this is *why* Kafka sits in the pipeline instead of a simple queue: it
gives you replayable, horizontally-scalable, at-least-once delivery of
submissions to however many judge workers you're running.

---

## Features

- ✅ **Java / C++ / Python** submissions, each with real compile + run steps
- ✅ **Visible + hidden test cases** — hidden inputs/outputs are never sent to the client, even in the results payload
- ✅ **Execution time** measured per test case (`process.hrtime` in demo mode; container stats in prod)
- ✅ **Memory usage** measured per test case (`/proc/pid/status` RSS polling in demo mode; cgroup stats in prod)
- ✅ **CPU/memory/time limits enforced** — `SIGKILL` on timeout, `ulimit`/`--memory` on memory
- ✅ **Leaderboard** — ranked by problems solved, tie-broken by total accepted runtime
- ✅ **Contest system** — create a contest with a problem set + time window, join, live points leaderboard (ACM-style: 100 pts − 10/wrong attempt, min 20, penalty time added for tie-breaks)
- ✅ **Plagiarism detection** — k-gram shingling + Jaccard similarity over tokenized code (robust to variable renaming), flags submissions ≥75% similar to another user's accepted solution on the same problem
- ✅ **Submission history** per user, with full per-test-case breakdown

## Project layout

```
online-judge/
├── backend/                  # Demo-mode API + in-process judge engine
│   ├── server.js             # Express routes
│   ├── services/
│   │   ├── judgeService.js   # compile/run/limit-enforce/compare, 3 languages
│   │   ├── plagiarismService.js
│   │   └── submissionQueue.js
│   └── data/problems/*.json  # seeded problems + test cases
├── frontend/                 # Next.js 14 app router UI
│   └── app/
│       ├── page.js                 # problem list
│       ├── problems/[id]/page.js   # editor + live verdict polling
│       ├── leaderboard/page.js
│       ├── contests/page.js
│       └── submissions/page.js
├── infra/                    # PRODUCTION architecture
│   ├── judge-worker/worker.js      # Kafka consumer -> Docker sandbox
│   ├── docker/                     # sandbox images per language + service Dockerfiles
│   ├── sql/schema.sql              # Postgres schema (replaces JSON files)
│   └── k8s/judge-worker-deployment.yaml
├── docker-compose.yml         # full prod stack: Kafka+Zookeeper+Postgres+API+workers+frontend
└── docs/ARCHITECTURE.md
```

## Adding a new problem

Drop a new JSON file in `backend/data/problems/`, e.g. `my-problem.json`,
following the shape of the existing ones (`id`, `title`, `difficulty`,
`tags`, `statement`, `timeLimitMs`, `memoryLimitKb`, `starterCode` per
language, `testCases` with `hidden: true/false`). It's picked up
automatically — no code changes needed. In production, insert into the
`problems` and `test_cases` tables instead.

## Known limitations of demo mode (by design, for zero-setup local use)

- No real container isolation — user code runs via `child_process` on
  your machine with `ulimit`/timeout guards. **Do not expose demo mode
  to untrusted users on the public internet** — use production mode
  (Docker sandbox) for that.
- Data is stored in flat JSON files, not a real database — fine for a
  single instance, not for concurrent writes at scale.
- Java submissions require a JDK (`javac`) on the host; if you only have
  a JRE, Python/C++ still work fully.
