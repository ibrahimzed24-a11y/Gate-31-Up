// Minimal backend endpoint. Gate 31 is local-first for now (files and playlists stay in the browser).
// force-static keeps the desktop (Electron) static export buildable.
export const dynamic = 'force-static';
// Accounts, synced playlists and a database (Neon Postgres) are planned for a later phase.
export function GET() {
  return Response.json({ ok: true, app: 'gate-31', version: '0.1.0' });
}
