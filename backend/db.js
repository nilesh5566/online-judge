/**
 * db.js
 * -----------------------------------------------------------------------
 * Minimal file-backed "database" so the demo runs with zero external
 * services. Swap this module for a real Postgres/Prisma layer in
 * production (see infra/sql/schema.sql for the equivalent relational
 * schema: users, problems, test_cases, submissions, submission_results,
 * contests, contest_problems, contest_participants).
 * -----------------------------------------------------------------------
 */
const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "data");
const SUBMISSIONS_FILE = path.join(DATA_DIR, "submissions.json");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const CONTESTS_FILE = path.join(DATA_DIR, "contests.json");
const PROBLEMS_DIR = path.join(DATA_DIR, "problems");

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function ensureSeed() {
  if (!fs.existsSync(SUBMISSIONS_FILE)) writeJson(SUBMISSIONS_FILE, []);
  if (!fs.existsSync(USERS_FILE)) writeJson(USERS_FILE, []);
  if (!fs.existsSync(CONTESTS_FILE)) writeJson(CONTESTS_FILE, []);
}
ensureSeed();

// ---- Problems -----------------------------------------------------------
function getAllProblems() {
  return fs
    .readdirSync(PROBLEMS_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(PROBLEMS_DIR, f), "utf8")));
}
function getProblem(id) {
  const file = path.join(PROBLEMS_DIR, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
// strips hidden test case expected outputs before sending to the client
function publicProblem(problem) {
  return {
    ...problem,
    testCases: problem.testCases.map((tc) =>
      tc.hidden ? { hidden: true, input: undefined, expectedOutput: undefined } : tc
    ),
  };
}

// ---- Users ----------------------------------------------------------------
function getOrCreateUser(username) {
  const users = readJson(USERS_FILE, []);
  let user = users.find((u) => u.username === username);
  if (!user) {
    user = { id: `u_${Date.now()}_${Math.round(Math.random() * 1e5)}`, username, createdAt: new Date().toISOString() };
    users.push(user);
    writeJson(USERS_FILE, users);
  }
  return user;
}

// ---- Submissions ------------------------------------------------------
function addSubmission(sub) {
  const subs = readJson(SUBMISSIONS_FILE, []);
  subs.push(sub);
  writeJson(SUBMISSIONS_FILE, subs);
  return sub;
}
function getSubmissions() {
  return readJson(SUBMISSIONS_FILE, []);
}
function getSubmissionsForUser(userId) {
  return getSubmissions()
    .filter((s) => s.userId === userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}
function getSubmissionsForProblem(problemId) {
  return getSubmissions().filter((s) => s.problemId === problemId);
}

// ---- Contests -----------------------------------------------------------
function getContests() {
  return readJson(CONTESTS_FILE, []);
}
function getContest(id) {
  return getContests().find((c) => c.id === id) || null;
}
function saveContests(contests) {
  writeJson(CONTESTS_FILE, contests);
}

module.exports = {
  getAllProblems,
  getProblem,
  publicProblem,
  getOrCreateUser,
  addSubmission,
  getSubmissions,
  getSubmissionsForUser,
  getSubmissionsForProblem,
  getContests,
  getContest,
  saveContests,
};
