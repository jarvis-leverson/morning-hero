// Morning Hero · Outlook (Microsoft 365 / Outlook.com) two way sync via Microsoft Graph
// Routes: POST start · GET callback · GET events · POST update · POST remove · POST sync · POST clear · POST disconnect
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
  (await admin.from("calendar_links").select("email, refresh_token, cals").eq("user_id", uid).eq("provider", "outlook").maybeSingle()).data;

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
// Morning Hero events are tagged in their notes, e.g. "Planned in Morning Hero · app.themorninghero.com [mh:i0]"
const MARK = "Planned in Morning Hero";
const keyOf = (prev?: string) => { const m = /\[mh:([^\]]+)\]/.exec(prev || ""); return m ? m[1] : null; };
const isOurs = (prev?: string) => (prev || "").includes(MARK);
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<unknown>) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const x = items[i++]; try { await fn(x); } catch (_) { /* keep going */ } } })); }
// Graph call with one retry when Microsoft throttles or hiccups
async function gfetch(url: string, init: RequestInit) {
  let r = await fetch(url, init);
  for (let i = 0; i < 3 && (r.status === 429 || r.status >= 500); i++) {
    const wait = Math.min(4000, (parseInt(r.headers.get("Retry-After") || "0") || 1 + i) * 1000);
    await new Promise((ok) => setTimeout(ok, wait));
    r = await fetch(url, init);
  }
  return r;
}
async function listView(H: Record<string, string>, base: string, from: string, to: string, select: string, fails?: string[]) {
  let next: string | null = `${base}?startDateTime=${encodeURIComponent(from)}&endDateTime=${encodeURIComponent(to)}&$top=250&$select=${select}`;
  const out: any[] = []; let pages = 0;
  while (next && pages < 12) {
    const r = await gfetch(next, { headers: H });
    if (!r.ok) { fails?.push("view " + r.status); break; }
    const j = await r.json(); out.push(...(j.value || [])); next = j["@odata.nextLink"] || null; pages++;
  }
  return out;
}
const CATS: Record<string, { name: string; color: string }> = {
  heart: { name: "MH · Heart Rate", color: "lightBlue" },
  eat: { name: "MH · Eat Right", color: "lightYellow" },
  read: { name: "MH · Read", color: "lightOrange" },
  big: { name: "MH · One Big Thing", color: "lightGreen" },
  joy: { name: "MH · Spread Joy", color: "lightPink" },
  plan: { name: "MH · Plan", color: "lightGray" },
};
// Make sure the six Morning Hero calendars exist, in the closest Outlook colors
async function ensureCals(uid: string, H: Record<string, string>, cur: Record<string, string> | null) {
  const cals: Record<string, string> = { ...(cur || {}) };
  const list = (await (await fetch(`${G}/me/calendars?$select=id,name&$top=100`, { headers: H })).json()).value || [];
  const ids = new Set(list.map((c: any) => c.id));
  let changed = false;
  for (const k of Object.keys(cals)) if (!ids.has(cals[k])) { delete cals[k]; changed = true; }
  for (const [k, c] of Object.entries(CATS)) {
    if (cals[k]) continue;
    let id = list.find((x: any) => x.name === c.name)?.id;
    if (!id) {
      const r = await fetch(`${G}/me/calendars`, { method: "POST", headers: H, body: JSON.stringify({ name: c.name, color: c.color }) });
      if (!r.ok) { console.error("outlook calendar create failed", r.status, (await r.text()).slice(0, 200)); continue; }
      id = (await r.json()).id;
    } else {
      await fetch(`${G}/me/calendars/${encodeURIComponent(id)}`, { method: "PATCH", headers: H, body: JSON.stringify({ color: c.color }) });
    }
    cals[k] = id; changed = true;
  }
  if (changed) await admin.from("calendar_links").update({ cals }).eq("user_id", uid).eq("provider", "outlook");
  return cals;
}
// Outlook allows about 4 requests at once per mailbox: go slower and retry when it says "too many"
async function del(H: Record<string, string>, id: string) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(`${G}/me/events/${encodeURIComponent(id)}`, { method: "DELETE", headers: { Authorization: H.Authorization } });
    if (r.ok || r.status === 404) return true;
    if (r.status === 429 || r.status === 503) { const w = Math.min(8, Number(r.headers.get("Retry-After")) || 1 + i); await new Promise((z) => setTimeout(z, w * 1000)); continue; }
    console.error("outlook delete failed", r.status); return false;
  }
  return false;
}
// Outlook's named calendar colors, used when a calendar has no exact hex color
const OCOL: Record<string, string> = { auto: "#0f6cbd", lightBlue: "#4a9ae8", lightGreen: "#4caf50", lightOrange: "#f0883a", lightGray: "#8d9196", lightYellow: "#e3b505", lightTeal: "#1fa6a6", lightPink: "#e467a3", lightBrown: "#a87b50", lightRed: "#e5484d", maxColor: "#0f6cbd" };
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
  const l = await link(u.id);
  if (!l) return json({ connected: false, events: [] }, route === "events" ? 200 : 401);
  const at = await accessToken(u.id, l.refresh_token);
  if (route === "disconnect" && req.method === "POST") {
    if (at) await pool(Object.values(l.cals || {}) as string[], 4, (id) => fetch(`${G}/me/calendars/${encodeURIComponent(id)}`, { method: "DELETE", headers: { Authorization: "Bearer " + at } }));
    await admin.from("calendar_links").delete().eq("user_id", u.id).eq("provider", "outlook");
    return json({ connected: false });
  }
  if (!at) return json({ connected: false, expired: true, events: [] }, route === "events" ? 200 : 401);
  const H = { Authorization: "Bearer " + at, "Content-Type": "application/json", Prefer: 'outlook.timezone="UTC"' };

  if (route === "events") {
    const from = url.searchParams.get("from"), to = url.searchParams.get("to");
    if (!from || !to) return json({ error: "range" }, 400);
    // One time cleanup of duplicate Morning Hero copies (from the sync bug)
    const { data: cl } = await admin.from("calendar_links").select("cleaned_at").eq("user_id", u.id).eq("provider", "outlook").maybeSingle();
    if (cl && !cl.cleaned_at) {
      const a = new Date(Date.now() - 10 * 864e5).toISOString(), z = new Date(Date.now() + 10 * 864e5).toISOString();
      const all = await listView(H, `${G}/me/calendarView`, a, z, "id,bodyPreview");
      const ours = all.filter((e) => isOurs(e.bodyPreview));
      const t0 = Date.now(); let gone = 0;
      await pool(ours, 3, async (e: any) => { if (Date.now() - t0 > 100000) return; if (await del(H, e.id)) gone++; });
      console.log("outlook cleanup", ours.length, "found,", gone, "deleted");
      if (gone >= ours.length) await admin.from("calendar_links").update({ cleaned_at: new Date().toISOString() }).eq("user_id", u.id).eq("provider", "outlook");
    }
    const mine = new Set(Object.values(l.cals || {}) as string[]);
    const fails: string[] = [];
    const cr = await gfetch(G + "/me/calendars?$select=id,name,canEdit,isDefaultCalendar,color,hexColor&$top=50", { headers: H });
    if (!cr.ok) { fails.push("calendars " + cr.status); console.error("outlook events failed", JSON.stringify({ fails })); return json({ connected: true, email: l.email, events: [], partial: true }); }
    const cals = ((await cr.json()).value || []).filter((c: any) => !mine.has(c.id) && !String(c.name || "").startsWith("MH · ")).slice(0, 10);
    const out: any[] = []; let skipped = 0;
    // Outlook allows about 4 requests at once per mailbox, so read the calendars 2 at a time
    await pool(cals, 2, async (c: any) => {
      const list = await listView(H, `${G}/me/calendars/${encodeURIComponent(c.id)}/calendarView`, from, to, "id,subject,start,end,isAllDay,showAs,isCancelled,responseStatus,type,bodyPreview", fails);
      for (const e of list) {
        if (e.isCancelled || e.showAs === "free" || e.responseStatus?.response === "declined") { skipped++; continue; }
        if (isOurs(e.bodyPreview)) continue; // ours
        out.push({
          id: e.id, calId: c.id, t: e.subject || "Busy", cal: c.name || "",
          start: e.isAllDay ? e.start?.dateTime?.slice(0, 10) : utc(e.start?.dateTime),
          end: e.isAllDay ? e.end?.dateTime?.slice(0, 10) : utc(e.end?.dateTime),
          allDay: !!e.isAllDay, editable: !!c.canEdit, recurring: e.type === "occurrence",
          color: c.hexColor || OCOL[c.color] || OCOL.auto,
        });
      }
    });
    console.log("outlook events", JSON.stringify({ day: from.slice(0, 10), cals: cals.length, shown: out.length, skipped, fails }));
    return json({ connected: true, email: l.email, events: out, partial: fails.length > 0 });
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

  // Remove everything Morning Hero added (used when the plan is sent to a different calendar)
  if (route === "clear" && req.method === "POST") {
    const a = new Date(Date.now() - 30 * 864e5).toISOString(), z = new Date(Date.now() + 30 * 864e5).toISOString();
    const evs = (await listView(H, `${G}/me/calendarView`, a, z, "id,bodyPreview")).filter((e) => isOurs(e.bodyPreview));
    await pool(evs, 3, (e: any) => del(H, e.id));
    const ids = Object.values(l.cals || {}) as string[];
    await pool(ids, 4, (id) => fetch(`${G}/me/calendars/${encodeURIComponent(id)}`, { method: "DELETE", headers: H }));
    await admin.from("calendar_links").update({ cals: null }).eq("user_id", u.id).eq("provider", "outlook");
    return json({ ok: true, events: evs.length, calendars: ids.length });
  }

  if (route === "sync" && req.method === "POST") {
    const b = await req.json();
    if (!b.from || !b.to || !Array.isArray(b.items)) return json({ error: "bad_request" }, 400);
    const cals = b.items.some((x: any) => x.cat) ? await ensureCals(u.id, H, l.cals) : (l.cals || {});
    const have = new Map<string, { e: any; cal: string }>(); const extra: { e: any; cal: string }[] = [];
    const where: [string, string][] = [["", `${G}/me/calendarView`], ...[...new Set(Object.values(cals))].map((id) => [id, `${G}/me/calendars/${encodeURIComponent(id)}/calendarView`] as [string, string])];
    for (const [cal, base] of where) {
      for (const e of await listView(H, base, b.from, b.to, "id,subject,start,end,bodyPreview")) {
        if (!isOurs(e.bodyPreview)) continue;
        const k = keyOf(e.bodyPreview);
        if (!k || have.has(k)) { if (!extra.some((x) => x.e.id === e.id)) extra.push({ e, cal }); continue; }
        have.set(k, { e, cal });
      }
    }
    let made = 0, changed = 0, gone = 0;
    for (const it of b.items.slice(0, 40)) {
      const k = String(it.k).replace(/[^a-z0-9]/gi, ""), cal = it.cat ? (cals[it.cat] || cals.plan || "") : "";
      const body: any = {
        subject: String(it.t || "Morning Hero").slice(0, 200),
        start: { dateTime: String(it.start).replace(/Z$/, ""), timeZone: "UTC" },
        end: { dateTime: String(it.end).replace(/Z$/, ""), timeZone: "UTC" },
        body: { contentType: "text", content: `${MARK} · app.themorninghero.com [mh:${k}]` },
        showAs: "busy", isReminderOn: false,
      };
      const cur = have.get(k);
      if (cur && cur.cal !== cal) { extra.push(cur); have.delete(k); }
      const h = have.get(k);
      if (!h) {
        const r = await fetch(cal ? `${G}/me/calendars/${encodeURIComponent(cal)}/events` : `${G}/me/events`, { method: "POST", headers: H, body: JSON.stringify(body) });
        if (r.ok) made++; else console.error("outlook create failed", r.status);
        continue;
      }
      have.delete(k);
      const same = h.e.subject === body.subject && Date.parse(utc(h.e.start?.dateTime)!) === Date.parse(it.start) && Date.parse(utc(h.e.end?.dateTime)!) === Date.parse(it.end);
      if (!same) { const r = await fetch(`${G}/me/events/${encodeURIComponent(h.e.id)}`, { method: "PATCH", headers: H, body: JSON.stringify(body) }); if (r.ok) changed++; }
    }
    await pool([...have.values(), ...extra], 3, async (x) => { if (await del(H, x.e.id)) gone++; });
    return json({ ok: true, made, changed, gone });
  }

  return json({ error: "not_found" }, 404);
});
