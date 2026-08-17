"use client";
import { useEffect, useState } from "react";
import { api } from "./lib/api";

export default function ProblemsPage() {
  const [problems, setProblems] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.getProblems().then(setProblems).catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="muted">Could not reach backend at API_URL. Is it running? ({error})</p>;
  if (!problems) return <p className="muted">Loading problems…</p>;

  return (
    <div>
      <h1>Problems</h1>
      <p className="muted">Solve in Python, C++, or Java. Judged against visible + hidden test cases.</p>
      <div className="card" style={{ marginTop: 20 }}>
        <table>
          <thead>
            <tr><th>Title</th><th>Difficulty</th><th>Tags</th></tr>
          </thead>
          <tbody>
            {problems.map((p) => (
              <tr key={p.id}>
                <td><a className="rowlink" href={`/problems/${p.id}`}>{p.title}</a></td>
                <td><span className={`badge ${p.difficulty}`}>{p.difficulty}</span></td>
                <td className="muted">{(p.tags || []).join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
