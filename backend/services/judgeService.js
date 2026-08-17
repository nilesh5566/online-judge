/**
 * judgeService.js
 * -----------------------------------------------------------------------
 * DEMO-MODE JUDGE ENGINE (runs in-process, no Kafka / no Docker daemon).
 *
 * In PRODUCTION this exact logic runs inside `infra/judge-worker/worker.js`,
 * which is executed *inside a locked-down Docker container per submission*
 * (see infra/docker/judge-sandbox.Dockerfile) and is invoked by a Kafka
 * consumer instead of being called directly from the API layer.
 *
 * The judging algorithm (compile -> run each test case -> enforce limits ->
 * compare output -> measure time/memory) is IDENTICAL in both modes. Only
 * the *isolation boundary* changes:
 *   Demo mode:  child_process on the host, ulimit for soft limits.
 *   Prod mode:  child_process inside a --network none, --pids-limit,
 *               --memory, --cpus limited Docker container, so a malicious
 *               submission can never touch the host.
 * -----------------------------------------------------------------------
 */
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const IS_WINDOWS = process.platform === "win32";
const DEFAULT_TIME_LIMIT_MS = 2000; // per test case wall clock
const DEFAULT_MEMORY_LIMIT_KB = 256 * 1024; // 256 MB
const EXE_EXT = IS_WINDOWS ? ".exe" : ".out";

const LANGUAGES = {
  python: {
    ext: "py",
    compile: null,
    run: (fileBase) => ({ cmd: "python3", args: [`${fileBase}.py`] }),
  },
  cpp: {
    ext: "cpp",
    compile: (fileBase) => ({
      cmd: "g++",
      args: ["-O2", "-std=c++17", "-o", `${fileBase}${EXE_EXT}`, `${fileBase}.cpp`],
    }),
    run: (fileBase) => ({ cmd: `${fileBase}${EXE_EXT}`, args: [] }),
  },
  java: {
    ext: "java",
    // Java requires the public class to be named Main for this simplified judge
    compile: (fileBase) => ({
      cmd: "javac",
      args: [`${fileBase}.java`],
    }),
    run: (fileBase) => ({
      cmd: "java",
      args: ["-Xmx256m", "-cp", path.dirname(fileBase), "Main"],
    }),
  },
};

/**
 * Poll /proc/<pid>/status for VmRSS to approximate peak memory usage of the
 * child process. Linux/macOS only (no /proc on Windows) — on Windows this
 * silently reports 0 KB; the memory *limit* is still soft-enforced by the
 * language runtime (-Xmx for Java) and hard-enforced in production by the
 * Docker container's --memory flag regardless of host OS.
 */
function trackPeakMemoryKb(pid) {
  if (IS_WINDOWS) return { stop: () => 0 };
  let peakKb = 0;
  const statusPath = `/proc/${pid}/status`;
  const interval = setInterval(() => {
    try {
      const status = fs.readFileSync(statusPath, "utf8");
      const match = status.match(/VmRSS:\s+(\d+)\s+kB/);
      if (match) {
        const kb = parseInt(match[1], 10);
        if (kb > peakKb) peakKb = kb;
      }
    } catch (e) {
      // process already exited
    }
  }, 5);
  return {
    stop: () => {
      clearInterval(interval);
      return peakKb;
    },
  };
}

function runWithLimits({ cmd, args, cwd, input, timeLimitMs, memoryLimitKb }) {
  return new Promise((resolve) => {
    const startedAt = process.hrtime.bigint();
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let killedForMemory = false;
    let spawnError = null;

    // Soft memory guard via `ulimit` (POSIX only — Windows has no equivalent
    // shell builtin, so we run the command directly there and rely on the
    // language runtime's own limit, e.g. Java's -Xmx256m). In production,
    // the Docker container's --memory flag hard-enforces this on every OS.
    let wrappedCmd = cmd;
    let wrappedArgs = args;
    if (!IS_WINDOWS) {
      wrappedCmd = "bash";
      wrappedArgs = ["-c", `ulimit -v ${memoryLimitKb * 2}; exec "$0" "$@"`, cmd, ...args];
    }

    let child;
    try {
      child = spawn(wrappedCmd, wrappedArgs, { cwd });
    } catch (err) {
      resolve({
        stdout: "", stderr: String(err), exitCode: 1,
        timedOut: false, killedForMemory: false, timeMs: 0, memoryKb: 0,
      });
      return;
    }

    child.on("error", (err) => {
      spawnError = err;
    });

    const memTracker = trackPeakMemoryKb(child.pid);

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeLimitMs);

    if (input && child.stdin) child.stdin.write(input);
    if (child.stdin) child.stdin.end();

    if (child.stdout) child.stdout.on("data", (d) => (stdout += d.toString()));
    if (child.stderr) child.stderr.on("data", (d) => (stderr += d.toString()));

    child.on("close", (code) => {
      clearTimeout(timer);
      const peakMemoryKb = memTracker.stop();
      const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      if (peakMemoryKb > memoryLimitKb) killedForMemory = true;
      resolve({
        stdout: stdout.trim(),
        stderr: spawnError ? String(spawnError) : stderr.trim(),
        exitCode: spawnError ? 1 : code,
        timedOut,
        killedForMemory,
        timeMs: Math.round(elapsedMs),
        memoryKb: peakMemoryKb,
      });
    });
  });
}

async function compileIfNeeded(lang, fileBase, cwd) {
  const langCfg = LANGUAGES[lang];
  if (!langCfg.compile) return { success: true };
  const { cmd, args } = langCfg.compile(fileBase);
  const result = await runWithLimits({
    cmd,
    args,
    cwd,
    input: "",
    timeLimitMs: 10000,
    memoryLimitKb: 512 * 1024,
  });
  return {
    success: result.exitCode === 0,
    stderr: result.stderr,
  };
}

/**
 * Removes the per-submission temp directory. On Windows, a just-exited
 * child process (java.exe / the compiled .exe) can hold the directory
 * handle open for a few extra milliseconds (antivirus scanning, delayed
 * handle release), which makes an immediate rmSync fail with EPERM/EBUSY.
 * `maxRetries`/`retryDelay` make rmSync retry through that window, and any
 * remaining failure is logged but never thrown — a leftover temp dir must
 * not fail the submission that already has a valid verdict.
 */
function safeCleanup(workDir) {
  try {
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (err) {
    console.warn(`Could not remove temp dir ${workDir} (non-fatal):`, err.message);
  }
}

/**
 * Runs `code` (in `lang`) against every test case in `testCases`.
 * testCases: [{ input, expectedOutput, hidden }]
 * Returns per-test-case verdicts + aggregate time/memory + overall verdict.
 */
async function judgeSubmission({ code, language, testCases, timeLimitMs, memoryLimitKb }) {
  const lang = LANGUAGES[language];
  if (!lang) throw new Error(`Unsupported language: ${language}`);

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "judge-"));
  const fileBase = path.join(workDir, language === "java" ? "Main" : "solution");
  fs.writeFileSync(`${fileBase}.${lang.ext}`, code);

  const compileResult = await compileIfNeeded(language, fileBase, workDir);
  if (!compileResult.success) {
    safeCleanup(workDir);
    return {
      verdict: "COMPILE_ERROR",
      compileError: compileResult.stderr,
      results: [],
      totalTimeMs: 0,
      maxMemoryKb: 0,
    };
  }

  const results = [];
  let totalTimeMs = 0;
  let maxMemoryKb = 0;
  let verdict = "ACCEPTED";

  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    const { cmd, args } = lang.run(fileBase);
    const runResult = await runWithLimits({
      cmd,
      args,
      cwd: workDir,
      input: tc.input,
      timeLimitMs: timeLimitMs || DEFAULT_TIME_LIMIT_MS,
      memoryLimitKb: memoryLimitKb || DEFAULT_MEMORY_LIMIT_KB,
    });

    totalTimeMs += runResult.timeMs;
    maxMemoryKb = Math.max(maxMemoryKb, runResult.memoryKb);

    let caseVerdict = "PASS";
    if (runResult.timedOut) caseVerdict = "TIME_LIMIT_EXCEEDED";
    else if (runResult.killedForMemory) caseVerdict = "MEMORY_LIMIT_EXCEEDED";
    else if (runResult.exitCode !== 0) caseVerdict = "RUNTIME_ERROR";
    else if (normalize(runResult.stdout) !== normalize(tc.expectedOutput))
      caseVerdict = "WRONG_ANSWER";

    if (caseVerdict !== "PASS" && verdict === "ACCEPTED") verdict = caseVerdict;

    results.push({
      testCaseIndex: i,
      hidden: !!tc.hidden,
      verdict: caseVerdict,
      timeMs: runResult.timeMs,
      memoryKb: runResult.memoryKb,
      // never leak hidden expected/actual output back to the client
      stdout: tc.hidden ? undefined : runResult.stdout,
      stderr: tc.hidden ? undefined : runResult.stderr,
    });

    // stop early on first failure (typical LeetCode-style judging)
    if (caseVerdict !== "PASS") break;
  }

  safeCleanup(workDir);

  return { verdict, results, totalTimeMs, maxMemoryKb };
}

function normalize(s) {
  return (s || "").trim().replace(/\r\n/g, "\n").replace(/\s+$/gm, "");
}

module.exports = { judgeSubmission, LANGUAGES };

