/**
 * plagiarismService.js
 * -----------------------------------------------------------------------
 * Lightweight plagiarism / code-similarity detector.
 *
 * Approach (good enough for a demo, same idea MOSS/JPlag use at a smaller
 * scale):
 *   1. Strip comments, string literals, and collapse whitespace.
 *   2. Tokenize the code (identifiers, keywords, operators).
 *   3. Build k-gram "shingles" (sliding windows of N tokens) - this makes
 *      the fingerprint robust to variable renaming and reordering of
 *      unrelated statements while still catching structural copying.
 *   4. Compare two submissions with Jaccard similarity over their shingle
 *      sets. Score close to 1.0 => near-identical structure.
 *
 * In production this runs as an async job (also a Kafka consumer,
 * `plagiarism-check` topic) after every ACCEPTED submission, comparing the
 * new submission against all prior accepted submissions for the same
 * problem, and only against submissions from *different* users.
 * -----------------------------------------------------------------------
 */

const K_GRAM_SIZE = 5;
const FLAG_THRESHOLD = 0.75;

function tokenize(code) {
  return (code || "")
    .replace(/\/\/.*$/gm, "") // line comments
    .replace(/\/\*[\s\S]*?\*\//g, "") // block comments
    .replace(/#.*$/gm, "") // python comments
    .replace(/"(?:[^"\\]|\\.)*"/g, '""') // string literals -> placeholder
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .match(/[A-Za-z_][A-Za-z0-9_]*|[{}()\[\];,<>=+\-*/%!&|^~.:]+/g) || [];
}

function shingles(tokens, k = K_GRAM_SIZE) {
  const set = new Set();
  for (let i = 0; i + k <= tokens.length; i++) {
    set.add(tokens.slice(i, i + k).join(" "));
  }
  return set;
}

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) if (setB.has(item)) intersection++;
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function similarityScore(codeA, codeB) {
  const shinglesA = shingles(tokenize(codeA));
  const shinglesB = shingles(tokenize(codeB));
  return jaccardSimilarity(shinglesA, shinglesB);
}

/**
 * Compares `submission` against a list of prior submissions for the same
 * problem (excluding the same user) and returns the best match + score.
 */
function checkPlagiarism(submission, priorSubmissions) {
  let best = { score: 0, matchedSubmissionId: null, matchedUserId: null };
  for (const prior of priorSubmissions) {
    if (prior.userId === submission.userId) continue;
    if (prior.language !== submission.language) continue; // cross-language similarity is a v2 feature
    const score = similarityScore(submission.code, prior.code);
    if (score > best.score) {
      best = { score, matchedSubmissionId: prior.id, matchedUserId: prior.userId };
    }
  }
  return {
    ...best,
    score: Math.round(best.score * 1000) / 1000,
    flagged: best.score >= FLAG_THRESHOLD,
  };
}

module.exports = { checkPlagiarism, similarityScore, FLAG_THRESHOLD };
