export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

async function req(path, opts = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

export const api = {
  getProblems: () => req("/api/problems"),
  getProblem: (id) => req(`/api/problems/${id}`),
  submit: (payload) => req("/api/submit", { method: "POST", body: JSON.stringify(payload) }),
  getSubmission: (id) => req(`/api/submissions/${id}`),
  getUserSubmissions: (username) => req(`/api/users/${username}/submissions`),
  getLeaderboard: () => req("/api/leaderboard"),
  getContests: () => req("/api/contests"),
  createContest: (payload) => req("/api/contests", { method: "POST", body: JSON.stringify(payload) }),
  joinContest: (id, username) => req(`/api/contests/${id}/join`, { method: "POST", body: JSON.stringify({ username }) }),
  getContestLeaderboard: (id) => req(`/api/contests/${id}/leaderboard`),
};

export function getUsername() {
  if (typeof window === "undefined") return "";
  return localStorage.getItem("oj_username") || "";
}
export function setUsername(name) {
  if (typeof window !== "undefined") localStorage.setItem("oj_username", name);
}
