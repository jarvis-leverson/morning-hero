// Morning Hero · Outlook (Microsoft 365 / Outlook.com) two way sync via Microsoft Graph
// Routes: POST start · GET callback · GET events · POST update · POST remove · POST sync · POST disconnect
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MID = Deno.env.get("MS_CLIENT_ID") ?? "";
const MSECRET = Deno.env.get("MS_CLIENT_SECRET") ?? "";
const APP = "https://app.themorninghero.com/";
const REDIRECT = "https://app.themorninghero.com/mscal/callback";
const SCOPE = "openid email offline_access User.Read Calendars.ReadWrite";
const AUTH = "https://login.microsoftonline.com/common/oauth2/v2.0";
const G = "https://graph.microsoft.com/v1.0";
// Private tag so we can find the events Morning Hero created
const PROP = "String {6f1c2a8e-4b7d-4e0a-9c3f-5d2b1a7e8c41} Name mhk";

const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function hmac(msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(MSECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]!));
}
async function userFrom(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await admin.auth.getUser(t);
  return data.user ?? null;
}
const link = async (uid: string) =>
  (await admin.from("calendar_links").select("email, refresh_token").eq("user_id", uid).eq("provider", "outlook").maybeSingle()).data;

// Microsoft rotates refresh tokens, so save the new one each time
async function accessToken(uid: string, refresh: string) {
  const r = await fetch(AUTH + "/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: MID, client_secret: MSECRET, refresh_token: refresh, grant_type: "refresh_token", scope: SCOPE }),
  });
  const j = await r.json();
  if (!r.ok) { console.error("ms refresh failed", r.status, j.error); return null; }
  if (j.refresh_token && j.refresh_token !== refresh)
    await admin.from("calendar_links").update({ refresh_token: j.refresh_token, updated_at: new Date().toISOString() }).eq("user_id", uid).eq("provider", "outlook");
  return j.access_token as string;
}
const utc = (s?: string) => (s ? (/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : s + "Z") : s);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const route = url.pathname.split("/").pop();
  if (!MID || !MSECRET) return json({ error: "not_configured" }, 503);

  if (route === "start") {
    const u = await userFrom(req);
    if (!u) return json({ error: "unauthorized" }, 401);
    const ts = Date.now().toString(36);
    const state = `${u.id}.${ts}.${await hmac(u.id + "." + ts)}`;
    const q = new URLSearchParams({ client_id: MID, redirect_uri: REDIRECT, response_type: "code", response_mode: "query", scope: SCOPE, state, prompt: "select_account" });
    if (u.email) q.set("login_hint", u.email);
    return json({ url: AUTH + "/authorize?" + q });
  }

  if (route === "callback") {
    const back = (s: string) => Response.redirect(APP + "#gcal=" + s + "&p=outlook", 302);
    const code = url.searchParams.get("code");
    const [uid, ts, sig] = (url.searchParams.get("state") || "").split(".");
    if (!code || !uid || !ts || !sig) return back("cancelled");
    if (sig !== (await hmac(uid + "." + ts)) || Date.now() - parseInt(ts, 36) > 15 * 60 * 1000) return back("expired");
    const r = await fetch(AUTH + "/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: MID, client_secret: MSECRET, redirect_uri: REDIRECT, grant_type: "authorization_code", scope: SCOPE }),
    });
    const tok = await r.json();
    if (!r.ok || !tok.refresh_token) { console.error("ms token exchange failed", r.status, tok.error, tok.error_codes, String(tok.error_description || "").slice(0, 300)); return back("failed"); }
    let email: string | null = null;
    try { const me = await (await fetch(G + "/me?$select=mail,userPrincipalName", { headers: { Authorization: "Bearer " + tok.access_token } })).json(); email = me.mail || me.userPrincipalName || null; } catch (_) { /* optional */ }
    const { error } = await admin.from("calendar_links").upsert({ user_id: uid, provider: "outlook", email, refresh_token: tok.refresh_token, updated_at: new Date().toISOString() });
    if (error) console.error("ms save failed", error.message);
    return back(error ? "failed" : "connected");
  }

  const u = await userFrom(req);
  if (!u) return json({ error: "unauthorized" }, 401);
  if (route === "disconnect" && req.method === "POST") {
    await admin.from("calendar_links").delete().eq("user_id", u.id).eq("provider", "outlook");
    return json({ connected: false });
  }
  const l = await link(u.id);
  if (!l) return json({ connected: false, events: [] }, route === "events" ? 200 : 401);
  const at = await accessToken(u.id, l.refresh_token);
  if (!at) return json({ connected: false, expired: true, events: [] }, route === "events" ? 200 : 401);
  const H = { Authorization: "Bearer " + at, "Content-Type": "application/json", Prefer: 'outlook.timezone="UTC"' };
  const expand = "$expand=" + encodeURIComponent(`singleValueExtendedProperties($filter=id eq '${PROP}')`);

  if (route === "events") {
    const from = url.searchParams.get("from"), to = url.searchParams.get("to");
    if (!from || !to) return json({ error: "range" }, 400);
    const cals = ((await (await fetch(G + "/me/calendars?$select=id,name,canEdit,isDefaultCalendar&$top=20", { headers: H })).json()).value || []).slice(0, 10);
    const out: any[] = [];
    await Promise.all(cals.map(async (c: any) => {
      const q = `startDateTime=${encodeURIComponent(from)}&endDateTime=${encodeURIComponent(to)}&$top=100&$select=id,subject,start,end,isAllDay,showAs,isCancelled,responseStatus,type&${expand}`;
      const r = await fetch(`${G}/me/calendars/${encodeURIComponent(c.id)}/calendarView?${q}`, { headers: H });
      if (!r.ok) return;
      for (const e of (await r.json()).value || []) {
        if (e.isCancelled || e.showAs === "free") continue;
        if (e.responseStatus?.response === "declined") continue;
        if ((e.singleValueExtendedProperties || []).length) continue; // ours
        out.push({
          id: e.id, calId: c.id, t: e.subject || "Busy", cal: c.name || "",
          start: e.isAllDay ? e.start?.dateTime?.slice(0, 10) : utc(e.start?.dateTime),
          end: e.isAllDay ? e.end?.dateTime?.slice(0, 10) : utc(e.end?.dateTime),
          allDay: !!e.isAllDay, editable: !!c.canEdit, recurring: e.type === "occurrence",
        });
      }
    }));
    return json({ connected: true, email: l.email, events: out });
  }

  if (route === "update" && req.method === "POST") {
    const b = await req.json();
    if (!b.id) return json({ error: "bad_request" }, 400);
    const patch: any = {};
    if (b.start && b.end) { patch.start = { dateTime: b.start.replace(/Z$/, ""), timeZone: "UTC" }; patch.end = { dateTime: b.end.replace(/Z$/, ""), timeZone: "UTC" }; }
    if (typeof b.t === "string" && b.t.trim()) patch.subject = b.t.trim().slice(0, 200);
    const r = await fetch(`${G}/me/events/${encodeURIComponent(b.id)}`, { method: "PATCH", headers: H, body: JSON.stringify(patch) });
    return json({ ok: r.ok }, r.ok ? 200 : 502);
  }

  if (route === "remove" && req.method === "POST") {
    const b = await req.json();
    if (!b.id) return json({ error: "bad_request" }, 400);
    const r = await fetch(`${G}/me/events/${encodeURIComponent(b.id)}`, { method: "DELETE", headers: H });
    return json({ ok: r.ok || r.status === 404 }, r.ok || r.status === 404 ? 200 : 502);
  }

  if (route === "sync" && req.method === "POST") {
    const b = await req.json();
    if (!b.from || !b.to || !Array.isArray(b.items)) return json({ error: "bad_request" }, 400);
    const q = `startDateTime=${encodeURIComponent(b.from)}&endDateTime=${encodeURIComponent(b.to)}&$top=100&$select=id,subject,start,end&${expand}`;
    const ex = await (await fetch(`${G}/me/calendarView?${q}`, { headers: H })).json();
    const have = new Map<string, any>();
    for (const e of ex.value || []) {
      const k = (e.singleValueExtendedProperties || [])[0]?.value;
      if (!k) continue;
      if (have.has(k)) { await fetch(`${G}/me/events/${encodeURIComponent(e.id)}`, { method: "DELETE", headers: H }); continue; }
      have.set(k, e);
    }
    let made = 0, changed = 0, gone = 0;
    for (const it of b.items.slice(0, 40)) {
      const k = String(it.k);
      const body: any = {
        subject: String(it.t || "Morning Hero").slice(0, 200),
        start: { dateTime: String(it.start).replace(/Z$/, ""), timeZone: "UTC" },
        end: { dateTime: String(it.end).replace(/Z$/, ""), timeZone: "UTC" },
        body: { contentType: "text", content: "Planned in Morning Hero · app.themorninghero.com" },
        showAs: "busy", isReminderOn: false,
      };
      const e = have.get(k);
      if (!e) {
        body.singleValueExtendedProperties = [{ id: PROP, value: k }];
        const r = await fetch(`${G}/me/events`, { method: "POST", headers: H, body: JSON.stringify(body) });
        if (r.ok) made++;
        continue;
      }
      have.delete(k);
      const same = e.subject === body.subject && Date.parse(utc(e.start?.dateTime)!) === Date.parse(it.start) && Date.parse(utc(e.end?.dateTime)!) === Date.parse(it.end);
      if (!same) { const r = await fetch(`${G}/me/events/${encodeURIComponent(e.id)}`, { method: "PATCH", headers: H, body: JSON.stringify(body) }); if (r.ok) changed++; }
    }
    for (const e of have.values()) { const r = await fetch(`${G}/me/events/${encodeURIComponent(e.id)}`, { method: "DELETE", headers: H }); if (r.ok) gone++; }
    return json({ ok: true, made, changed, gone });
  }

  return json({ error: "not_found" }, 404);
});
