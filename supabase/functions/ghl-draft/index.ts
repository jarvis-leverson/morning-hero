// Morning Hero · email campaigns in GoHighLevel: draft, check, test, and send ONLY after Jarvis approves that email.
// 'send' refuses to run unless the caller repeats the exact subject and recipient count Jarvis approved,
// and both still match what GoHighLevel reports (count within 2%, since lists shift). It never mails "all contacts".
// More ops: 'options' {source} | 'estimate' {recipients} | 'test' {id, emails, userId} | 'cancel' {id} | 'stats' {sourceId}
//   'send' {id, userId, recipients, confirmSubject, confirmCount, sendAt?}  (sendAt 'YYYY-MM-DD hh:mm AM', Los Angeles time)
// Called only from the database (pg_net) with the vault secret "ghl_draft_key" in x-draft-key.
// POST { op: 'probe' } | { op: 'draft', name, subject, previewText, html, userId } | { op: 'update', id, subject?, previewText?, html? } | { op: 'validate', id }
const KEY_HASH = "01f182adc3226cfea75711459b1db76768aa69c0a9f3110c02b3deb2e28d3923";
const TOKEN = Deno.env.get("GHL_TOKEN") ?? "", LOC = Deno.env.get("GHL_LOCATION_ID") ?? "";
const API = "https://services.leadconnectorhq.com", BASE = `/emails/locations/${LOC}/campaigns/emails`;
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");

async function ghl(method: string, path: string, body?: unknown, version = "v3", idem?: string) {
  const r = await fetch(API + path, { method, headers: { Authorization: "Bearer " + TOKEN, Version: version, "Content-Type": "application/json", Accept: "application/json", ...(idem ? { "Idempotency-Key": idem } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j: any; try { j = JSON.parse(t); } catch { j = { raw: t.slice(0, 400) }; }
  return { status: r.status, ok: r.ok, j };
}

Deno.serve(async (req) => {
  if (req.method !== "POST" || (await sha(req.headers.get("x-draft-key") ?? "")) !== KEY_HASH) return json({ error: "forbidden" }, 403);
  if (!TOKEN || !LOC) return json({ error: "not_configured" }, 503);
  const b: any = await req.json().catch(() => ({}));
  const okId = (s: unknown) => /^[A-Za-z0-9_-]{8,64}$/.test(String(s ?? ""));
  if (b.op === "probe") {
    const [c, u] = await Promise.all([ghl("GET", BASE + "?limit=5"), ghl("GET", "/users/?locationId=" + LOC, undefined, "2021-07-28")]);
    return json({ campaigns: { status: c.status, total: c.j?.total, list: (c.j?.campaigns ?? []).map((x: any) => ({ id: x.id, name: x.name, status: x.status, createdAt: x.createdAt })), error: c.ok ? undefined : c.j },
      users: { status: u.status, list: (u.j?.users ?? []).map((x: any) => ({ id: x.id, name: x.name, role: x.roles?.role })), error: u.ok ? undefined : u.j } });
  }
  if (b.op === "draft") {
    if (!b.name || !b.subject || !b.html || !okId(b.userId)) return json({ error: "missing" }, 400);
    const c = await ghl("POST", BASE, { name: b.name, editorType: "html", editorContent: b.html, timeZone: "America/Los_Angeles", userId: b.userId });
    const id = c.j?.id; if (!c.ok || !id) return json({ step: "create", status: c.status, error: c.j }, 502);
    const p = await ghl("PATCH", `${BASE}/${id}`, { subject: b.subject, previewText: b.previewText ?? "", userId: b.userId });
    return json({ id, created: c.j.status, settings: p.status, error: p.ok ? undefined : p.j });
  }
  if (b.op === "update") {
    if (!okId(b.id)) return json({ error: "id" }, 400);
    const x: any = {}; for (const k of ["name", "subject", "previewText", "fromName", "fromEmail"]) if (b[k]) x[k] = b[k];
    if (b.html) { x.editorType = "html"; x.editorContent = b.html; }
    const p = await ghl("PATCH", `${BASE}/${b.id}`, x); return json({ status: p.status, error: p.ok ? undefined : p.j });
  }
  if (b.op === "validate") {
    if (!okId(b.id)) return json({ error: "id" }, 400);
    const [v, g] = await Promise.all([ghl("POST", `${BASE}/${b.id}/validate`, {}), ghl("GET", `${BASE}/${b.id}`)]);
    return json({ validate: { status: v.status, body: v.j }, campaign: { status: g.status, name: g.j?.name, state: g.j?.status } });
  }
  const CAMP = `/emails/locations/${LOC}/campaigns`;
  const TYPES = ["contact", "tag", "segment", "smart_list", "custom_segment"]; // "all" is left out on purpose
  if (b.op === "options") {
    if (!["tag", "smart_list", "segment"].includes(b.source)) return json({ error: "source" }, 400);
    const o = await ghl("GET", `${CAMP}/audience-options?source=${b.source}&limit=50&skip=${Number(b.skip) || 0}${b.query ? "&query=" + encodeURIComponent(b.query) : ""}`);
    return json({ status: o.status, body: o.j });
  }
  if (b.op === "estimate") {
    if (!TYPES.includes(b.recipients?.type)) return json({ error: "recipients" }, 400);
    const e = await ghl("POST", `${CAMP}/recipients/estimate`, b.recipients); return json({ status: e.status, body: e.j });
  }
  if (b.op === "stats") {
    if (!okId(b.sourceId)) return json({ error: "sourceId" }, 400);
    const e = await ghl("GET", `${CAMP}/stats/email-campaigns/${b.sourceId}`); return json({ status: e.status, body: e.j });
  }
  if (b.op === "detail") {
    if (!okId(b.id)) return json({ error: "id" }, 400);
    const g = await ghl("GET", `${BASE}/${b.id}`); const x = { ...g.j }; delete x.editorContent; delete x.html; return json({ status: g.status, body: x });
  }
  if (b.op === "test") {
    if (!okId(b.id) || !okId(b.userId) || !Array.isArray(b.emails) || !b.emails.length || b.emails.length > 5) return json({ error: "missing" }, 400);
    const t = await ghl("POST", `${BASE}/${b.id}/test`, { emails: b.emails, userId: b.userId }); return json({ status: t.status, body: t.j });
  }
  if (b.op === "cancel") {
    if (!okId(b.id)) return json({ error: "id" }, 400);
    const c = await ghl("POST", `${BASE}/${b.id}/cancel`); return json({ status: c.status, body: c.j });
  }
  if (b.op === "send") {
    if (!okId(b.id) || !okId(b.userId) || !TYPES.includes(b.recipients?.type)) return json({ error: "missing" }, 400);
    if (b.sendAt && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} (AM|PM)$/.test(b.sendAt)) return json({ error: "sendAt" }, 400);
    const [g, v, e] = await Promise.all([ghl("GET", `${BASE}/${b.id}`), ghl("POST", `${BASE}/${b.id}/validate`, {}), ghl("POST", `${CAMP}/recipients/estimate`, b.recipients)]);
    const m = v.j?.summary ?? {}, count = e.j?.count;
    if (!g.ok || g.j?.status !== "draft") return json({ error: "not_a_draft", state: g.j?.status }, 409);
    if (!v.ok || v.j?.ready !== true) return json({ error: "not_ready", errors: v.j?.errors }, 409);
    if (!b.confirmSubject || m.subject !== b.confirmSubject) return json({ error: "subject_mismatch", subject: m.subject }, 409);
    if (!e.ok || !(count > 0) || !(b.confirmCount > 0) || Math.abs(count - b.confirmCount) > b.confirmCount * 0.02) return json({ error: "count_mismatch", count }, 409);
    const s = await ghl("POST", `${BASE}/${b.id}/schedule`, {
      scheduleType: b.sendAt ? "scheduled" : "immediate", timeZone: "America/Los_Angeles", userId: b.userId,
      emailMeta: { subject: m.subject, fromName: m.fromName, fromEmail: m.fromEmail, ...(g.j?.previewText || b.previewText ? { previewText: g.j?.previewText || b.previewText } : {}) },
      recipients: b.recipients, ...(b.sendAt ? { scheduleConfig: { sendAt: b.sendAt } } : {}),
    }, "v3", "mh-send-" + b.id);
    return json({ status: s.status, count, body: s.j });
  }
  return json({ error: "op" }, 400);
});
