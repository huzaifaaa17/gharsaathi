/**
 * Liveness/readiness probe for containers (Docker HEALTHCHECK, Kubernetes).
 * It only says the Node server is up; it does not touch the database, so a
 * Supabase hiccup never makes the orchestrator restart healthy pods.
 */
export function GET() {
  return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
