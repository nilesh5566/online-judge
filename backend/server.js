const express = require("express");
const cors = require("cors");
const path = require("path");

const db = require("./db");
const { judgeSubmission } = require("./services/judgeService");
const { checkPlagiarism } = require("./services/plagiarismService");
const submissionQueue = require("./services/submissionQueue");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const PORT = process.env.PORT || 4000;

// ---------------------------------------------------------------------
// Problems
// ---------------------------------------------------------------------
app.get("/api/problems", (req, res) => {
  const problems = db.getAllProblems().map((p) => ({
    id: p.id,
    title: p.title,
    difficulty: p.difficulty,
    tags: p.tags,
  }));
  res.json(problems);
});

app.get("/api/problems/:id", (req, res) => {
  const problem = db.getProblem(req.params.id);
  if (!problem) return res.status(404).json({ error: "Problem not found" });
  res.json(db.publicProblem(problem));
});

// ---------------------------------------------------------------------
// Submissions
// This endpoint plays the role of: "Next.js -> Spring Boot -> Submission
// Queue -> Kafka -> Judge Worker" from the architecture diagram. In demo
// mode `submissionQueue` is an in-process async queue; in production it
// is replaced by a Kafka producer (see infra/kafka).
// ---------------------------------------------------------------------
app.post("/api/submit", async (req, res) => {
  const { username, problemId, language, code, contestId } = req.body;
  if (!username || !problemId || !language || !code) {
    return res.status(400).json({ error: "username, problemId, language, code are required" });
  }
  const problem = db.getProblem(problemId);
  if (!problem) return res.status(404).json({ error: "Problem not found" });

  const user = db.getOrCreateUser(username);

  const submission = {
    id: `sub_${Date.now()}_${Math.round(Math.random() * 1e6)}`,
    userId: user.id,
    username: user.username,
    problemId,
    language,
    code,
    contestId: contestId || null,
    status: "QUEUED",
    createdAt: new Date().toISOString(),
  };
  db.addSubmission(submission);

  // enqueue -> a worker (simulating the Kafka consumer) will judge it
  submissionQueue.enqueue(submission.id);

  res.status(202).json({ submissionId: submission.id, status: "QUEUED" });
});

app.get("/api/submissions/:id", (req, res) => {
  const sub = db.getSubmissions().find((s) => s.id === req.params.id);
  if (!sub) return res.status(404).json({ error: "Submission not found" });
  res.json(sub);
});

app.get("/api/users/:username/submissions", (req, res) => {
  const user = db.getOrCreateUser(req.params.username);
  res.json(db.getSubmissionsForUser(user.id));
});

// ---------------------------------------------------------------------
// Leaderboard (global): ranks users by # of distinct problems solved,
// tie-broken by total accepted runtime (ascending).
// ---------------------------------------------------------------------
app.get("/api/leaderboard", (req, res) => {
  const subs = db.getSubmissions().filter((s) => s.status === "JUDGED" && s.verdict === "ACCEPTED");
  const byUser = {};
  for (const s of subs) {
    if (!byUser[s.username]) byUser[s.username] = { username: s.username, solved: new Set(), totalTimeMs: 0 };
    byUser[s.username].solved.add(s.problemId);
    byUser[s.username].totalTimeMs += s.totalTimeMs || 0;
  }
  const board = Object.values(byUser)
    .map((u) => ({ username: u.username, solved: u.solved.size, totalTimeMs: u.totalTimeMs }))
    .sort((a, b) => b.solved - a.solved || a.totalTimeMs - b.totalTimeMs);
  res.json(board);
});

// ---------------------------------------------------------------------
// Contests
// ---------------------------------------------------------------------
app.get("/api/contests", (req, res) => {
  res.json(db.getContests());
});

app.post("/api/contests", (req, res) => {
  const { title, problemIds, startTime, endTime } = req.body;
  if (!title || !Array.isArray(problemIds) || !startTime || !endTime) {
    return res.status(400).json({ error: "title, problemIds[], startTime, endTime are required" });
  }
  const contests = db.getContests();
  const contest = {
    id: `c_${Date.now()}`,
    title,
    problemIds,
    startTime,
    endTime,
    participants: [],
  };
  contests.push(contest);
  db.saveContests(contests);
  res.status(201).json(contest);
});

app.post("/api/contests/:id/join", (req, res) => {
  const { username } = req.body;
  const contests = db.getContests();
  const contest = contests.find((c) => c.id === req.params.id);
  if (!contest) return res.status(404).json({ error: "Contest not found" });
  const user = db.getOrCreateUser(username);
  if (!contest.participants.includes(user.id)) contest.participants.push(user.id);
  db.saveContests(contests);
  res.json(contest);
});

// Contest leaderboard: points = sum over problems of (100 - penalty for
// wrong attempts), classic competitive-programming style scoring.
app.get("/api/contests/:id/leaderboard", (req, res) => {
  const contest = db.getContest(req.params.id);
  if (!contest) return res.status(404).json({ error: "Contest not found" });

  const subs = db
    .getSubmissions()
    .filter((s) => s.contestId === contest.id && s.status === "JUDGED")
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  const perUser = {}; // username -> { problemId -> {solved, attempts, solveTimeMs} }
  for (const s of subs) {
    perUser[s.username] = perUser[s.username] || {};
    const entry = (perUser[s.username][s.problemId] = perUser[s.username][s.problemId] || {
      solved: false,
      attempts: 0,
      solveTimeMs: null,
    });
    if (entry.solved) continue; // already solved, later attempts don't count
    entry.attempts += 1;
    if (s.verdict === "ACCEPTED") {
      entry.solved = true;
      entry.solveTimeMs = new Date(s.createdAt) - new Date(contest.startTime);
    }
  }

  const board = Object.entries(perUser).map(([username, problems]) => {
    let points = 0;
    let totalPenaltyMs = 0;
    for (const p of Object.values(problems)) {
      if (p.solved) {
        points += Math.max(100 - (p.attempts - 1) * 10, 20);
        totalPenaltyMs += p.solveTimeMs + (p.attempts - 1) * 5 * 60 * 1000; // +5min penalty/wrong try
      }
    }
    return { username, points, totalPenaltyMs, problems };
  });

  board.sort((a, b) => b.points - a.points || a.totalPenaltyMs - b.totalPenaltyMs);
  res.json(board);
});

// ---------------------------------------------------------------------
app.get("/api/health", (req, res) => res.json({ status: "ok", mode: "demo-in-process-worker" }));

app.listen(PORT, () => {
  console.log(`Online Judge backend listening on http://localhost:${PORT}`);
  console.log(`Demo mode: judging happens in-process (no Kafka/Docker required).`);
  console.log(`See infra/ for the production Kafka + Docker-sandbox worker setup.`);
});
