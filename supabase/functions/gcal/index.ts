// Morning Hero · Google Calendar two way sync
// Routes: POST start · GET callback · GET events · POST update · POST remove · POST sync · POST disconnect
// Each intention type gets its own calendar (MH · Heart Rate, etc.) in the Morning Hero colors.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
const GSECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
const APP = "https://app.themorninghero.com/";
const REDIRECT = "https://app.themorninghero.com/gcal/callback";
const SCOPE = [
  "openid", "email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist",
  "https://www.googleapis.com/auth/calendar.app.created",
].join(" ");
const API = "https://www.googleapis.com/calendar/v3";
const CATS: Record<string, { name: string; bg: string }> = {
  heart: { name: "MH · Heart Rate", bg: "#2f80d1" },
  eat: { name: "MH · Eat Right", bg: "#b88a00" },
  read: { name: "MH · Read", bg: "#e0702a" },
  big: { name: "MH · One Big Thing", bg: "#2e8b3a" },
  joy: { name: "MH · Spread Joy", bg: "#8e3fae" },
  plan: { name: "MH · Plan", bg: "#8a877f" },
};

const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function hmac(msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(GSECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]!));
}
async function userFrom(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await admin.auth.getUser(t);
  return data.user ?? null;
}
async function accessToken(refresh: string) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GID, client_secret: GSECRET, refresh_token: refresh, grant_type: "refresh_token" }),
  });
  const j = await r.json();
  if (!r.ok) console.error("google refresh failed", r.status, j.error);
  return r.ok ? (j.access_token as string) : null;
}
const evUrl = (cal: string, id = "") => `${API}/calendars/${encodeURIComponent(cal)}/events${id ? "/" + encodeURIComponent(id) : ""}`;
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<unknown>) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const x = items[i++]; try { await fn(x); } catch (_) { /* keep going */ } } })); }

// Make sure the six Morning Hero calendars exist, in the right colors
async function ensureCals(uid: string, H: Record<string, string>, cur: Record<string, string> | null, tz: string) {
  const cals: Record<string, string> = { ...(cur || {}) };
  // drop any the person deleted
  const list = (await (await fetch(`${API}/users/me/calendarList?maxResults=250`, { headers: H })).json()).items || [];
  const ids = new Set(list.map((c: any) => c.id));
  let changed = false;
  for (const k of Object.keys(cals)) if (!ids.has(cals[k])) { delete cals[k]; changed = true; }
  for (const [k, c] of Object.entries(CATS)) {
    if (cals[k]) continue;
    const found = list.find((x: any) => x.summary === c.name && x.accessRole === "owner");
    let id = found?.id;
    if (!id) {
      const r = await fetch(`${API}/calendars`, { method: "POST", headers: H, body: JSON.stringify({ summary: c.name, description: "Created by Morning Hero", timeZone: tz || "America/Los_Angeles" }) });
      if (!r.ok) { console.error("google calendar create failed", r.status, (await r.text()).slice(0, 200)); continue; }
      id = (await r.json()).id;
    }
    await fetch(`${API}/users/me/calendarList/${encodeURIComponent(id)}?colorRgbFormat=true`, { method: "PATCH", headers: H, body: JSON.stringify({ backgroundColor: c.bg, foregroundColor: "#ffffff", selected: true }) });
    cals[k] = id; changed = true;
  }
  if (changed) await admin.from("calendar_links").update({ cals }).eq("user_id", uid).eq("provider", "google");
  return cals;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const route = url.pathname.split("/").pop();
  if (!GID || !GSECRET) return json({ error: "not_configured" }, 503);

  if (route === "start") {
    const u = await userFrom(req);
    if (!u) return json({ error: "unauthorized" }, 401);
    const ts = Date.now().toString(36);
    const state = `${u.id}.${ts}.${await hmac(u.id + "." + ts)}`;
    const q = new URLSearchParams({ client_id: GID, redirect_uri: REDIRECT, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state });
    if (u.email) q.set("login_hint", u.email);
    return json({ url: "https://accounts.google.com/o/oauth2/v2/auth?" + q });
  }

  if (route === "callback") {
    const back = (s: string) => Response.redirect(APP + "#gcal=" + s + "&p=google", 302);
    const code = url.searchParams.get("code");
    const [uid, ts, sig] = (url.searchParams.get("state") || "").split(".");
    if (!code || !uid || !ts || !sig) return back("cancelled");
    if (sig !== (await hmac(uid + "." + ts)) || Date.now() - parseInt(ts, 36) > 15 * 60 * 1000) return back("expired");
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: GID, client_secret: GSECRET, redirect_uri: REDIRECT, grant_type: "authorization_code" }),
    });
    const tok = await r.json();
    if (!r.ok || !tok.refresh_token) { console.error("google token exchange failed", r.status, tok.error); return back("failed"); }
    let email: string | null = null;
    try { email = (await (await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + tok.access_token } })).json()).email ?? null; } catch (_) { /* optional */ }
    const { error } = await admin.from("calendar_links").upsert({ user_id: uid, provider: "google", email, refresh_token: tok.refresh_token, updated_at: new Date().toISOString() });
    if (error) console.error("google save failed", error.message);
    return back(error ? "failed" : "connected");
  }

  const u = await userFrom(req);
  if (!u) return json({ error: "unauthorized" }, 401);
  const { data: link } = await admin.from("calendar_links").select("email, refresh_token, cals").eq("user_id", u.id).eq("provider", "google").maybeSingle();
  if (!link) return json({ connected: false, events: [] }, route === "events" ? 200 : 401);
  const at = await accessToken(link.refresh_token);

  if (route === "disconnect" && req.method === "POST") {
    if (at) {
      const H = { Authorization: "Bearer " + at };
      await pool(Object.values(link.cals || {}) as string[], 4, (id) => fetch(`${API}/calendars/${encodeURIComponent(id)}`, { method: "DELETE", headers: H }));
      try { await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(link.refresh_token), { method: "POST" }); } catch (_) { /* ignore */ }
    }
    await admin.from("calendar_links").delete().eq("user_id", u.id).eq("provider", "google");
    return json({ connected: false });
  }
  if (!at) return json({ connected: false, expired: true, events: [] }, route === "events" ? 200 : 401);
  const H = { Authorization: "Bearer " + at, "Content-Type": "application/json" };
  const mine = new Set(Object.values(link.cals || {}) as string[]);

  // Google's fixed event colors (Lavender, Sage, Grape, Flamingo, Banana, Tangerine, Peacock, Graphite, Blueberry, Basil, Tomato)
  const GEV: Record<string, string> = { "1": "#7986cb", "2": "#33b679", "3": "#8e24aa", "4": "#e67c73", "5": "#f6bf26", "6": "#f4511e", "7": "#039be5", "8": "#616161", "9": "#3f51b5", "10": "#0b8043", "11": "#d50000" };
  if (route === "events") {
    const from = url.searchParams.get("from"), to = url.searchParams.get("to");
    if (!from || !to) return json({ error: "range" }, 400);
    const cl = await (await fetch(`${API}/users/me/calendarList?minAccessRole=reader`, { headers: H })).json();
    const cals = (cl.items || []).filter((c: any) => (c.selected || c.primary) && !mine.has(c.id) && !String(c.summary || "").startsWith("MH · ")).slice(0, 12);
    const out: any[] = [];
    await Promise.all(cals.map(async (c: any) => {
      const q = new URLSearchParams({ timeMin: from, timeMax: to, singleEvents: "true", orderBy: "startTime", maxResults: "250" });
      const r = await fetch(evUrl(c.id) + "?" + q, { headers: H });
      if (!r.ok) return;
      for (const e of (await r.json()).items || []) {
        if (e.status === "cancelled" || e.transparency === "transparent") continue;
        const me = (e.attendees || []).find((a: any) => a.self);
        if (me && me.responseStatus === "declined") continue;
        if (e.extendedProperties?.private?.mh) continue;
        out.push({
          id: e.id, calId: c.id, t: e.summary || "Busy", cal: c.summaryOverride || c.summary || "",
          start: e.start?.dateTime || e.start?.date, end: e.end?.dateTime || e.end?.date,
          allDay: !e.start?.dateTime, editable: c.accessRole === "owner" || c.accessRole === "writer", recurring: !!e.recurringEventId,
          color: GEV[e.colorId] || c.backgroundColor || null,
        });
      }
    }));
    return json({ connected: true, email: link.email, events: out });
  }

  if (route === "update" && req.method === "POST") {
    const b = await req.json();
    if (!b.calId || !b.id) return json({ error: "bad_request" }, 400);
    const patch: any = {};
    if (b.start && b.end) { patch.start = { dateTime: b.start }; patch.end = { dateTime: b.end }; }
    if (typeof b.t === "string" && b.t.trim()) patch.summary = b.t.trim().slice(0, 200);
    const r = await fetch(evUrl(b.calId, b.id) + "?sendUpdates=all", { method: "PATCH", headers: H, body: JSON.stringify(patch) });
    return json({ ok: r.ok }, r.ok ? 200 : 502);
  }

  if (route === "remove" && req.method === "POST") {
    const b = await req.json();
    if (!b.calId || !b.id) return json({ error: "bad_request" }, 400);
    const r = await fetch(evUrl(b.calId, b.id) + "?sendUpdates=all", { method: "DELETE", headers: H });
    return json({ ok: r.ok || r.status === 410 }, r.ok || r.status === 410 ? 200 : 502);
  }

  // Remove everything Morning Hero added (used when the plan is sent to a different calendar)
  if (route === "clear" && req.method === "POST") {
    const a = new Date(Date.now() - 30 * 864e5).toISOString(), z = new Date(Date.now() + 30 * 864e5).toISOString();
    const q = new URLSearchParams({ timeMin: a, timeMax: z, singleEvents: "true", privateExtendedProperty: "mh=1", maxResults: "250" });
    const r = await fetch(evUrl("primary") + "?" + q, { headers: H });
    const evs = r.ok ? ((await r.json()).items || []) : [];
    await pool(evs, 6, (e: any) => fetch(evUrl("primary", e.id), { method: "DELETE", headers: H }));
    await pool([...mine], 4, (id) => fetch(`${API}/calendars/${encodeURIComponent(id)}`, { method: "DELETE", headers: H }));
    await admin.from("calendar_links").update({ cals: null }).eq("user_id", u.id).eq("provider", "google");
    return json({ ok: true, events: evs.length, calendars: mine.size });
  }

  if (route === "sync" && req.method === "POST") {
    const b = await req.json();
    if (!b.from || !b.to || !Array.isArray(b.items)) return json({ error: "bad_request" }, 400);
    const cals = b.items.some((x: any) => x.cat) ? await ensureCals(u.id, H, link.cals, b.tz) : (link.cals || {});
    // Everything Morning Hero made for this day, in its calendars and the main one
    const have = new Map<string, { e: any; cal: string }>(); const extra: { e: any; cal: string }[] = [];
    const where = ["primary", ...new Set(Object.values(cals))];
    for (const cal of where) {
      const q = new URLSearchParams({ timeMin: b.from, timeMax: b.to, singleEvents: "true", privateExtendedProperty: "mh=1", maxResults: "250" });
      const r = await fetch(evUrl(cal) + "?" + q, { headers: H });
      if (!r.ok) continue;
      for (const e of (await r.json()).items || []) {
        const k = e.extendedProperties?.private?.mhk;
        if (!k || have.has(k)) extra.push({ e, cal }); else have.set(k, { e, cal });
      }
    }
    let made = 0, changed = 0, gone = 0;
    for (const it of b.items.slice(0, 40)) {
      const k = String(it.k), cal = it.cat ? (cals[it.cat] || cals.plan || "primary") : "primary";
      const body = {
        summary: String(it.t || "Morning Hero").slice(0, 200),
        start: { dateTime: it.start }, end: { dateTime: it.end },
        description: "Planned in Morning Hero · app.themorninghero.com",
        extendedProperties: { private: { mh: "1", mhk: k } },
      };
      const cur = have.get(k);
      if (cur && cur.cal !== cal) { extra.push(cur); have.delete(k); }
      const h = have.get(k);
      if (!h) { const r = await fetch(evUrl(cal), { method: "POST", headers: H, body: JSON.stringify(body) }); if (r.ok) made++; else console.error("google create failed", r.status); continue; }
      have.delete(k);
      const same = h.e.summary === body.summary && Date.parse(h.e.start?.dateTime) === Date.parse(it.start) && Date.parse(h.e.end?.dateTime) === Date.parse(it.end);
      if (!same) { const r = await fetch(evUrl(cal, h.e.id), { method: "PATCH", headers: H, body: JSON.stringify(body) }); if (r.ok) changed++; }
    }
    await pool([...have.values(), ...extra], 6, async (x) => { const r = await fetch(evUrl(x.cal, x.e.id), { method: "DELETE", headers: H }); if (r.ok) gone++; });
    return json({ ok: true, made, changed, gone });
  }

  return json({ error: "not_found" }, 404);
});
