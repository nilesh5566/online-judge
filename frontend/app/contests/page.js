"use client";
import { useEffect, useState } from "react";
import { api, getUsername, setUsername } from "../lib/api";

export default function ContestsPage() {
  const [contests, setContests] = useState(null);
  const [problems, setProblems] = useState([]);
  const [username, setUname] = useState("");
  const [form, setForm] = useState({ title: "", problemIds: [], startTime: "", endTime: "" });
  const [activeBoard, setActiveBoard] = useState(null);

  useEffect(() => {
    setUname(getUsername() || "guest");
    refresh();
    api.getProblems().then(setProblems);
  }, []);

  function refresh() {
    api.getContests().then(setContests);
  }

  async function createContest(e) {
    e.preventDefault();
    await api.createContest(form);
    setForm({ title: "", problemIds: [], startTime: "", endTime: "" });
    refresh();
  }

  async function join(id) {
    setUsername(username);
    await api.joinContest(id, username);
    refresh();
  }

  async function viewBoard(id) {
    const board = await api.getContestLeaderboard(id);
    setActiveBoard({ id, board });
  }

  return (
    <div>
      <h1>Contests</h1>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Create contest</h3>
        <form onSubmit={createContest}>
          <div className="row">
            <input type="text" placeholder="Contest title" required
              value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <input type="datetime-local" required
              value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
            <input type="datetime-local" required
              value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
          </div>
          <div className="spaced">
            <label className="muted">Problems:</label>{" "}
            {problems.map((p) => (
              <label key={p.id} style={{ marginRight: 14 }}>
                <input type="checkbox"
                  checked={form.problemIds.includes(p.id)}
                  onChange={(e) => {
                    const ids = e.target.checked
                      ? [...form.problemIds, p.id]
                      : form.problemIds.filter((x) => x !== p.id);
                    setForm({ ...form, problemIds: ids });
                  }} /> {p.title}
              </label>
            ))}
          </div>
          <button className="spaced" type="submit">Create</button>
        </form>
      </div>

      <div className="row spaced">
        <label className="muted">Username</label>
        <input type="text" value={username} onChange={(e) => setUname(e.target.value)} />
      </div>

      {(contests || []).map((c) => (
        <div className="card spaced" key={c.id}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div>
              <strong>{c.title}</strong>
              <div className="muted">{new Date(c.startTime).toLocaleString()} → {new Date(c.endTime).toLocaleString()}</div>
              <div className="muted">{c.problemIds.map((id) => <a key={id} className="rowlink" href={`/problems/${id}?contest=${c.id}`} style={{ marginRight: 10 }}>{id}</a>)}</div>
            </div>
            <div className="row">
              <button className="secondary" onClick={() => join(c.id)}>Join</button>
              <button className="secondary" onClick={() => viewBoard(c.id)}>Leaderboard</button>
            </div>
          </div>
          {activeBoard?.id === c.id && (
            <table className="spaced">
              <thead><tr><th>#</th><th>User</th><th>Points</th></tr></thead>
              <tbody>
                {activeBoard.board.map((u, i) => (
                  <tr key={u.username}><td>{i + 1}</td><td>{u.username}</td><td>{u.points}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
      {contests && contests.length === 0 && <p className="muted">No contests yet — create one above.</p>}
    </div>
  );
}
