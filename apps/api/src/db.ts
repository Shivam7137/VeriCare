import pg from "pg";

export function createPool() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required. Run npm run setup.");
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 10000,
  });
  // A connection that drops (the database restarted, Docker hiccuped) emits "error". With no
  // listener Node treats it as unhandled and the whole API exits; logged, the pool replaces the
  // connection on next use and the API keeps serving. Held clients get the same listener.
  const lost = (error: Error) => console.error(`Database connection lost: ${error.message}`);
  pool.on("error", lost);
  pool.on("connect", (client) => client.on("error", lost));
  return pool;
}
