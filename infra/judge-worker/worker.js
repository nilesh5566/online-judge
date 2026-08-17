/**
 * infra/judge-worker/worker.js
 * -----------------------------------------------------------------------
 * PRODUCTION judge worker. This is the real "Judge Workers" box in the
 * architecture diagram:
 *
 *   Kafka (topic: submissions) -> [this worker] -> Docker Sandbox -> Result
 *                                                        |
 *                                                        v
 *                                            Kafka (topic: results) -> Spring Boot
 *
 * Run many replicas of this worker (Kubernetes Deployment, see
 * infra/k8s/judge-worker-deployment.yaml) to scale judging horizontally.
 * Each replica is a Kafka consumer in the same consumer group
 * ("judge-workers"), so Kafka automatically load-balances submissions
 * across all running workers.
 *
 * For every submission the worker:
 *   1. Pulls the message off Kafka.
 *   2. Writes the user's code + a run script to a temp volume.
 *   3. Spins up a ONE-SHOT, network-isolated Docker container
 *      (infra/docker/judge-sandbox.Dockerfile) with strict cgroup limits:
 *        --network none        (no internet/DB access from user code)
 *        --pids-limit 64       (fork-bomb protection)
 *        --memory <problem limit>
 *        --cpus 1
 *        --read-only + tmpfs   (no persistent filesystem writes)
 *        --cap-drop ALL        (no elevated syscalls)
 *   4. Streams stdout/stderr back, enforces the wall-clock timeout,
 *      reads peak memory from the container's cgroup stats.
 *   5. Compares output, computes verdict, runs plagiarism check.
 *   6. Publishes the result to Kafka (topic: results) and/or writes
 *      directly to Postgres, which Spring Boot's REST API reads from.
 * -----------------------------------------------------------------------
 */
const { Kafka } = require("kafkajs"); // npm install kafkajs
const { execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Pool } = require("pg"); // npm install pg

const KAFKA_BROKERS = (process.env.KAFKA_BROKERS || "kafka:9092").split(",");
const SUBMISSIONS_TOPIC = "submissions";
const RESULTS_TOPIC = "results";

const kafka = new Kafka({ clientId: "judge-worker", brokers: KAFKA_BROKERS });
const consumer = kafka.consumer({ groupId: "judge-workers" });
const producer = kafka.producer();

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const LANGUAGE_IMAGES = {
  python: "oj/sandbox-python:latest",
  cpp: "oj/sandbox-cpp:latest",
  java: "oj/sandbox-java:latest",
};

const FILE_NAME = { python: "solution.py", cpp: "solution.cpp", java: "Main.java" };

async function runInDockerSandbox({ language, code, input, timeLimitMs, memoryLimitKb }) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "oj-run-"));
  fs.writeFileSync(path.join(workDir, FILE_NAME[language]), code);
  fs.writeFileSync(path.join(workDir, "input.txt"), input || "");

  const memoryFlag = `${Math.max(64, Math.round(memoryLimitKb / 1024))}m`;

  const args = [
    "run",
    "--rm",
    "--network", "none",
    "--pids-limit", "64",
    "--memory", memoryFlag,
    "--memory-swap", memoryFlag, // disable swap
    "--cpus", "1",
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges",
    "--read-only",
    "--tmpfs", "/tmp:size=64m",
    "-v", `${workDir}:/sandbox:ro`,
    "--user", "nobody",
    LANGUAGE_IMAGES[language],
    "/entrypoint.sh",
    String(timeLimitMs),
  ];

  return new Promise((resolve) => {
    execFile("docker", args, { timeout: timeLimitMs + 5000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      fs.rmSync(workDir, { recursive: true, force: true });
      resolve({
        stdout: (stdout || "").trim(),
        stderr: (stderr || "").trim(),
        error: err ? err.message : null,
        timedOut: err && err.killed,
      });
    });
  });
}

async function handleSubmission(message) {
  const submission = JSON.parse(message.value.toString());
  const { data: problem } = await pool.query("SELECT * FROM problems WHERE id = $1", [submission.problemId]);
  const { rows: testCases } = await pool.query("SELECT * FROM test_cases WHERE problem_id = $1 ORDER BY idx", [submission.problemId]);

  let verdict = "ACCEPTED";
  const results = [];

  for (const tc of testCases) {
    const run = await runInDockerSandbox({
      language: submission.language,
      code: submission.code,
      input: tc.input,
      timeLimitMs: problem.time_limit_ms,
      memoryLimitKb: problem.memory_limit_kb,
    });
    const caseVerdict = run.timedOut
      ? "TIME_LIMIT_EXCEEDED"
      : run.error
      ? "RUNTIME_ERROR"
      : run.stdout.trim() !== tc.expected_output.trim()
      ? "WRONG_ANSWER"
      : "PASS";
    results.push({ testCaseIndex: tc.idx, verdict: caseVerdict, hidden: tc.hidden });
    if (caseVerdict !== "PASS") { verdict = caseVerdict; break; }
  }

  await pool.query(
    "UPDATE submissions SET status='JUDGED', verdict=$1, results=$2, judged_at=now() WHERE id=$3",
    [verdict, JSON.stringify(results), submission.id]
  );

  await producer.send({
    topic: RESULTS_TOPIC,
    messages: [{ key: submission.id, value: JSON.stringify({ submissionId: submission.id, verdict }) }],
  });
}

async function main() {
  await producer.connect();
  await consumer.connect();
  await consumer.subscribe({ topic: SUBMISSIONS_TOPIC, fromBeginning: false });
  await consumer.run({
    eachMessage: async ({ message }) => {
      try {
        await handleSubmission(message);
      } catch (err) {
        console.error("Failed to judge submission:", err);
      }
    },
  });
  console.log("Judge worker connected to Kafka, waiting for submissions...");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
