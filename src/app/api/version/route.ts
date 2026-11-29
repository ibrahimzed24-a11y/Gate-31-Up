// Which build is live: short commit SHA stamped at build time (deploy script writes .gate31-sha; Vercel git builds set VERCEL_GIT_COMMIT_SHA).
export const dynamic = 'force-static';
export function GET() {
  const sha = (process.env.GATE31_SHA || process.env.VERCEL_GIT_COMMIT_SHA || 'unknown').slice(0, 7);
  return Response.json({ app: 'gate-31', sha, builtAt: process.env.GATE31_BUILT_AT || null });
}
