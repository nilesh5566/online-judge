/**
 * submissionQueue.js
 * -----------------------------------------------------------------------
 * DEMO MODE: an in-process FIFO queue + single async worker loop that
 * plays the role of "Submission Queue -> Kafka -> Judge Worker" from the
 * architecture diagram.
 *
 * PRODUCTION MODE: replace `enqueue()` with a Kafka producer call
 * (topic: "submissions"), and replace the worker loop below with the
 * Kafka consumer in infra/judge-worker/worker.js, which does the exact
 * same `processSubmission()` logic but inside a Docker container per
 * submission and reads/writes to Postgres instead of JSON files.
 * -----------------------------------------------------------------------
 */
const db = require("../db");
const { judgeSubmission } = require("./judgeService");
const { checkPlagiarism } = require("./plagiarismService");

const queue = [];
let processing = false;

function enqueue(submissionId) {
  queue.push(submissionId);
  drain();
}

async function drain() {
  if (processing) return;
  processing = true;
  while (queue.length > 0) {
    const submissionId = queue.shift();
    try {
      await processSubmission(submissionId);
    } catch (err) {
      console.error(`Error judging submission ${submissionId}:`, err);
      updateSubmission(submissionId, { status: "JUDGED", verdict: "INTERNAL_ERROR" });
    }
  }
  processing = false;
}

function updateSubmission(submissionId, patch) {
  const subs = db.getSubmissions();
  const idx = subs.findIndex((s) => s.id === submissionId);
  if (idx === -1) return;
  subs[idx] = { ...subs[idx], ...patch };
  require("fs").writeFileSync(
    require("path").join(__dirname, "..", "data", "submissions.json"),
    JSON.stringify(subs, null, 2)
  );
  return subs[idx];
}

async function processSubmission(submissionId) {
  const subs = db.getSubmissions();
  const submission = subs.find((s) => s.id === submissionId);
  if (!submission) return;

  updateSubmission(submissionId, { status: "RUNNING" });

  const problem = db.getProblem(submission.problemId);
  const judgeResult = await judgeSubmission({
    code: submission.code,
    language: submission.language,
    testCases: problem.testCases,
    timeLimitMs: problem.timeLimitMs,
    memoryLimitKb: problem.memoryLimitKb,
  });

  let plagiarism = { score: 0, flagged: false, matchedSubmissionId: null, matchedUserId: null };
  if (judgeResult.verdict === "ACCEPTED") {
    const priorAccepted = db
      .getSubmissionsForProblem(submission.problemId)
      .filter((s) => s.id !== submission.id && s.verdict === "ACCEPTED");
    plagiarism = checkPlagiarism(submission, priorAccepted);
  }

  updateSubmission(submissionId, {
    status: "JUDGED",
    verdict: judgeResult.verdict,
    compileError: judgeResult.compileError || null,
    results: judgeResult.results,
    totalTimeMs: judgeResult.totalTimeMs,
    maxMemoryKb: judgeResult.maxMemoryKb,
    plagiarism,
    judgedAt: new Date().toISOString(),
  });
}

module.exports = { enqueue };
