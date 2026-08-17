"use client";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { api, getUsername, setUsername } from "../../lib/api";

export default function ProblemPage() {
  const { id } = useParams();
  const searchParams = useSearchParams();
  const contestId = searchParams.get("contest") || null;
  const [problem, setProblem] = useState(null);
  const [language, setLanguage] = useState("python");
  const [code, setCode] = useState("");
  const [username, setUname] = useState("");
  const [submission, setSubmission] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setUname(getUsername() || "guest");
    api.getProblem(id).then((p) => {
      setProblem(p);
      setCode(p.starterCode?.python || "");
    }).catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    if (problem) setCode(problem.starterCode?.[language] || "");
  }, [language, problem]);

  useEffect(() => {
    if (!submission || submission.status === "JUDGED") return;
    const t = setInterval(async () => {
      const s = await api.getSubmission(submission.id);
      setSubmission(s);
      if (s.status === "JUDGED") clearInterval(t);
    }, 800);
    return () => clearInterval(t);
  }, [submission]);

  async function handleSubmit() {
    setSubmitting(true);
    setError(null);
    setUsername(username);
    try {
      const res = await api.submit({ username, problemId: id, language, code, contestId });
      setSubmission({ id: res.submissionId, status: res.status });
    } catch (e) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (error && !problem) return <p className="muted">{error}</p>;
  if (!problem) return <p className="muted">Loading…</p>;

  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1 style={{ marginBottom: 0 }}>{problem.title}</h1>
        <span className={`badge ${problem.difficulty}`}>{problem.difficulty}</span>
      </div>
      <p className="muted">{(problem.tags || []).join(" · ")} — limits: {problem.timeLimitMs}ms / {Math.round(problem.memoryLimitKb / 1024)}MB</p>
      {contestId && <p style={{ color: "var(--accent)" }}>🏁 Submitting as part of contest {contestId}</p>}

      <div className="card">
        <pre className="statement">{problem.statement}</pre>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="row">
            <label className="muted">Username</label>
            <input type="text" value={username} onChange={(e) => setUname(e.target.value)} />
          </div>
          <div className="row">
            <label className="muted">Language</label>
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="python">Python 3</option>
              <option value="cpp">C++17</option>
              <option value="java">Java 21</option>
            </select>
          </div>
        </div>

        <textarea className="editor spaced" value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} />

        <div className="row spaced">
          <button onClick={handleSubmit} disabled={submitting || !username}>
            {submitting ? "Submitting…" : "Submit"}
          </button>
          {error && <span style={{ color: "var(--red)" }}>{error}</span>}
        </div>
      </div>

      {submission && <SubmissionResult submission={submission} />}
    </div>
  );
}

function SubmissionResult({ submission }) {
  const s = submission;
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <span className="muted">Verdict:</span>
          <span className={`verdict ${s.verdict || s.status}`}>{s.verdict || s.status}</span>
        </div>
        {s.totalTimeMs != null && (
          <span className="muted">⏱ {s.totalTimeMs}ms &nbsp; 🧠 {Math.round((s.maxMemoryKb || 0) / 1024)}MB</span>
        )}
      </div>

      {s.compileError && (
        <pre className="statement spaced" style={{ color: "var(--red)" }}>{s.compileError}</pre>
      )}

      {s.plagiarism?.flagged && (
        <p className="spaced" style={{ color: "var(--yellow)" }}>
          ⚠ Similarity {Math.round(s.plagiarism.score * 100)}% with another user's accepted submission — flagged for review.
        </p>
      )}

      {s.results?.length > 0 && (
        <table className="spaced">
          <thead><tr><th>Test</th><th>Result</th><th>Time</th><th>Memory</th></tr></thead>
          <tbody>
            {s.results.map((r) => (
              <tr key={r.testCaseIndex}>
                <td>#{r.testCaseIndex + 1}{r.hidden ? " (hidden)" : ""}</td>
                <td><span className={`verdict ${r.verdict}`}>{r.verdict}</span></td>
                <td>{r.timeMs}ms</td>
                <td>{Math.round(r.memoryKb / 1024)}MB</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
