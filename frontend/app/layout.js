import "./globals.css";

export const metadata = {
  title: "OJ — Online Judge",
  description: "A simplified LeetCode-style online judge",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <nav className="navbar">
          <a href="/" className="brand">⌘ OJ</a>
          <div className="navlinks">
            <a href="/">Problems</a>
            <a href="/contests">Contests</a>
            <a href="/leaderboard">Leaderboard</a>
            <a href="/submissions">My Submissions</a>
          </div>
        </nav>
        <main className="container">{children}</main>
      </body>
    </html>
  );
}
