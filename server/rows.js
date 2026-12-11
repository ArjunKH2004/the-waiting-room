// Row helpers shared by every storage backend (SQLite, PostgreSQL, Cloudflare D1).
export const nowIso = () => new Date().toISOString();

export function norm(r) {
  if (!r) return null;
  return {
    serial: Number(r.serial),
    createdAt: new Date(r.created_at).toISOString(),
    name: r.name,
    body: r.body,
    status: r.status,
    holdReason: r.hold_reason ?? null,
    visitorHash: r.visitor_hash,
    reportCount: Number(r.report_count),
    helpful: Number(r.helpful_count || 0),
  };
}

export function normVisit(r) {
  return { id: Number(r.id), name: r.name, visitorHash: r.visitor_hash || null, arrivedAt: new Date(r.arrived_at).toISOString(), leftAt: r.left_at ? new Date(r.left_at).toISOString() : null };
}
export function dedupe(rows) {
  const seen = new Set();
  return rows.filter((r) => (seen.has(r.serial) ? false : seen.add(r.serial)));
}

export function normNote(r) {
  if (!r) return null;
  return { id: Number(r.id), createdAt: new Date(r.created_at).toISOString(), seat: Number(r.seat), name: r.name, body: r.body, status: r.status, visitorHash: r.visitor_hash, reportCount: Number(r.report_count || 0) };
}
