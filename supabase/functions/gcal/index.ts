// Morning Hero · Google Calendar two way sync
// Routes: POST start · GET callback · GET events · POST update · POST remove · POST sync · POST disconnect
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
const GSECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
const APP = "https://app.themorninghero.com/";
const REDIRECT = "https://app.themorninghero.com/gcal/callback";
const SCOPE = "openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly";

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
  return r.ok ? (j.access_token as string) : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const route = url.pathname.split("/").pop();
  if (!GID || !GSECRET) return json({ error: "not_configured" }, 503);

  // 1. App asks for the Google sign in link
  if (route === "start") {
    const u = await userFrom(req);
    if (!u) return json({ error: "unauthorized" }, 401);
    const ts = Date.now().toString(36);
    const state = `${u.id}.${ts}.${await hmac(u.id + "." + ts)}`;
    const q = new URLSearchParams({
      client_id: GID, redirect_uri: REDIRECT, response_type: "code", scope: SCOPE,
      access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
    });
    if (u.email) q.set("login_hint", u.email);
    return json({ url: "https://accounts.google.com/o/oauth2/v2/auth?" + q });
  }

  // 2. Google sends the person back here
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
    if (!r.ok || !tok.refresh_token) return back("failed");
    let email: string | null = null;
    try {
      const ui = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + tok.access_token } });
      email = (await ui.json()).email ?? null;
    } catch (_) { /* optional */ }
    const { error } = await admin.from("calendar_links").upsert({
      user_id: uid, provider: "google", email, refresh_token: tok.refresh_token, updated_at: new Date().toISOString(),
    });
    return back(error ? "failed" : "connected");
  }

  // 3. App asks for events in a time range
  if (route === "events") {
    const u = await userFrom(req);
    if (!u) return json({ error: "unauthorized" }, 401);
    const { data: link } = await admin.from("calendar_links").select("email, refresh_token").eq("user_id", u.id).eq("provider", "google").maybeSingle();
    if (!link) return json({ connected: false, events: [] });
    const at = await accessToken(link.refresh_token);
    if (!at) return json({ connected: false, expired: true, events: [] });
    const from = url.searchParams.get("from"), to = url.searchParams.get("to");
    if (!from || !to) return json({ error: "range" }, 400);
    const H = { Authorization: "Bearer " + at };
    const cl = await (await fetch("https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader", { headers: H })).json();
    const cals = (cl.items || []).filter((c: any) => c.selected || c.primary).slice(0, 12);
    const out: any[] = [];
    await Promise.all(cals.map(async (c: any) => {
      const q = new URLSearchParams({ timeMin: from, timeMax: to, singleEvents: "true", orderBy: "startTime", maxResults: "100" });
      const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(c.id)}/events?` + q, { headers: H });
      if (!r.ok) return;
      for (const e of (await r.json()).items || []) {
        if (e.status === "cancelled" || e.transparency === "transparent") continue;
        const me = (e.attendees || []).find((a: any) => a.self);
        if (me && me.responseStatus === "declined") continue;
        if (e.extendedProperties?.private?.mh) continue; // our own pushed items
        out.push({
          id: e.id, calId: c.id, t: e.summary || "Busy", cal: c.summaryOverride || c.summary || "",
          start: e.start?.dateTime || e.start?.date, end: e.end?.dateTime || e.end?.date,
          allDay: !e.start?.dateTime,
          editable: c.accessRole === "owner" || c.accessRole === "writer", recurring: !!e.recurringEventId,
        });
      }
    }));
    return json({ connected: true, email: link.email, events: out });
  }

  // Shared helper for write routes
  const authed = async () => {
    const u = await userFrom(req);
    if (!u) return null;
    const { data: link } = await admin.from("calendar_links").select("refresh_token").eq("user_id", u.id).eq("provider", "google").maybeSingle();
    if (!link) return null;
    const at = await accessToken(link.refresh_token);
    return at ? { Authorization: "Bearer " + at, "Content-Type": "application/json" } : null;
  };
  const evUrl = (cal: string, id = "") =>
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events${id ? "/" + encodeURIComponent(id) : ""}`;

  // 4. Edit a Google event (time and or title)
  if (route === "update" && req.method === "POST") {
    const H = await authed();
    if (!H) return json({ error: "unauthorized" }, 401);
    const b = await req.json();
    if (!b.calId || !b.id) return json({ error: "bad_request" }, 400);
    const patch: any = {};
    if (b.start && b.end) { patch.start = { dateTime: b.start }; patch.end = { dateTime: b.end }; }
    if (typeof b.t === "string" && b.t.trim()) patch.summary = b.t.trim().slice(0, 200);
    const r = await fetch(evUrl(b.calId, b.id) + "?sendUpdates=all", { method: "PATCH", headers: H, body: JSON.stringify(patch) });
    return json({ ok: r.ok }, r.ok ? 200 : 502);
  }

  // 5. Delete a Google event
  if (route === "remove" && req.method === "POST") {
    const H = await authed();
    if (!H) return json({ error: "unauthorized" }, 401);
    const b = await req.json();
    if (!b.calId || !b.id) return json({ error: "bad_request" }, 400);
    const r = await fetch(evUrl(b.calId, b.id) + "?sendUpdates=all", { method: "DELETE", headers: H });
    return json({ ok: r.ok || r.status === 410 }, r.ok || r.status === 410 ? 200 : 502);
  }

  // 6. Push the Morning Hero plan for a day into the primary calendar
  if (route === "sync" && req.method === "POST") {
    const H = await authed();
    if (!H) return json({ error: "unauthorized" }, 401);
    const b = await req.json();
    if (!b.from || !b.to || !Array.isArray(b.items)) return json({ error: "bad_request" }, 400);
    const q = new URLSearchParams({ timeMin: b.from, timeMax: b.to, singleEvents: "true", privateExtendedProperty: "mh=1", maxResults: "100" });
    const ex = await (await fetch(evUrl("primary") + "?" + q, { headers: H })).json();
    const have = new Map<string, any>();
    for (const e of ex.items || []) {
      const k = e.extendedProperties?.private?.mhk;
      if (!k || have.has(k)) { await fetch(evUrl("primary", e.id), { method: "DELETE", headers: H }); continue; }
      have.set(k, e);
    }
    let made = 0, changed = 0, gone = 0;
    for (const it of b.items.slice(0, 40)) {
      const body = {
        summary: String(it.t || "Morning Hero").slice(0, 200),
        start: { dateTime: it.start }, end: { dateTime: it.end },
        description: "Planned in Morning Hero · app.themorninghero.com",
        colorId: "6",
        extendedProperties: { private: { mh: "1", mhk: String(it.k) } },
      };
      const e = have.get(String(it.k));
      if (!e) { const r = await fetch(evUrl("primary"), { method: "POST", headers: H, body: JSON.stringify(body) }); if (r.ok) made++; continue; }
      have.delete(String(it.k));
      const same = e.summary === body.summary && Date.parse(e.start?.dateTime) === Date.parse(it.start) && Date.parse(e.end?.dateTime) === Date.parse(it.end);
      if (!same) { const r = await fetch(evUrl("primary", e.id), { method: "PATCH", headers: H, body: JSON.stringify(body) }); if (r.ok) changed++; }
    }
    for (const e of have.values()) { const r = await fetch(evUrl("primary", e.id), { method: "DELETE", headers: H }); if (r.ok) gone++; }
    return json({ ok: true, made, changed, gone });
  }

  // 7. Disconnect
  if (route === "disconnect" && req.method === "POST") {
    const u = await userFrom(req);
    if (!u) return json({ error: "unauthorized" }, 401);
    const { data: link } = await admin.from("calendar_links").select("refresh_token").eq("user_id", u.id).eq("provider", "google").maybeSingle();
    if (link) {
      try { await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(link.refresh_token), { method: "POST" }); } catch (_) { /* ignore */ }
      await admin.from("calendar_links").delete().eq("user_id", u.id).eq("provider", "google");
    }
    return json({ connected: false });
  }

  return json({ error: "not_found" }, 404);
});
