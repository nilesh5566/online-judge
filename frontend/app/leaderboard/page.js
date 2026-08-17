"use client";
import { useEffect, useState } from "react";
import { api } from "../lib/api";

export default function LeaderboardPage() {
  const [board, setBoard] = useState(null);
  useEffect(() => { api.getLeaderboard().then(setBoard); }, []);

  return (
    <div>
      <h1>Leaderboard</h1>
      <p className="muted">Ranked by problems solved, tie-broken by total accepted runtime.</p>
      <div className="card">
        <table>
          <thead><tr><th>#</th><th>User</th><th>Solved</th><th>Total Time</th></tr></thead>
          <tbody>
            {(board || []).map((u, i) => (
              <tr key={u.username}>
                <td>{i + 1}</td>
                <td>{u.username}</td>
                <td>{u.solved}</td>
                <td>{u.totalTimeMs}ms</td>
              </tr>
            ))}
            {board && board.length === 0 && (
              <tr><td colSpan={4} className="muted">No accepted submissions yet — go solve something!</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
