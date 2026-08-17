"use client";
import { useEffect, useState } from "react";
import { api, getUsername, setUsername } from "../lib/api";

export default function SubmissionsPage() {
  const [username, setUname] = useState("");
  const [subs, setSubs] = useState(null);

  useEffect(() => {
    const u = getUsername() || "guest";
    setUname(u);
    load(u);
  }, []);

  function load(u) {
    api.getUserSubmissions(u).then(setSubs);
  }

  return (
    <div>
      <h1>My Submissions</h1>
      <div className="row">
        <input type="text" value={username} onChange={(e) => setUname(e.target.value)} />
        <button onClick={() => { setUsername(username); load(username); }}>Load</button>
      </div>
      <div className="card spaced">
        <table>
          <thead><tr><th>Problem</th><th>Lang</th><th>Verdict</th><th>Time</th><th>Submitted</th></tr></thead>
          <tbody>
            {(subs || []).map((s) => (
              <tr key={s.id}>
                <td>{s.problemId}</td>
                <td>{s.language}</td>
                <td><span className={`verdict ${s.verdict || s.status}`}>{s.verdict || s.status}</span></td>
                <td>{s.totalTimeMs != null ? `${s.totalTimeMs}ms` : "—"}</td>
                <td className="muted">{new Date(s.createdAt).toLocaleString()}</td>
              </tr>
            ))}
            {subs && subs.length === 0 && (
              <tr><td colSpan={5} className="muted">No submissions yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
