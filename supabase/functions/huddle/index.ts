// Morning Hero · Morning Huddles on Daily
// POST { action, ... } with the hero's session token:
//   schedule                     upcoming sessions, coaches, my reservations, who is live
//   reserve / unreserve {id}     save or drop a spot
//   regs {id}                    coach: who reserved
//   start {id} / end {id}        coach: open or close the video room
//   join {id}                    any hero, while the session is live
//   create {title, starts_at, duration, repeat}   coach: one time or every weekday
//   cancel {id}                  coach: cancel one session (repeating ones keep going)
//   edit {id, title, blurb, all} coach: rename a session, or every session on that weekday
//   set_coach {user, on}         admin only
// GET ?ics=<session id> or ?series=<series id>  calendar file, no sign in needed
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DAILY = Deno.env.get("DAILY_API_KEY") ?? "";
const API = "https://api.daily.co/v1";
const APP = "https://app.themorninghero.com";
const ADMINS = ["jarvis@themorninghero.com"];
const EARLY_MIN = 15; // coaches can open the room this many minutes early

const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const errText = (e: unknown) => (e instanceof Error ? e.message : (() => { try { return JSON.stringify(e); } catch { return String(e); } })());

async function daily(path: string, method = "GET", body?: unknown) {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: "Bearer " + DAILY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  let j: any = null;
  try { j = JSON.parse(t); } catch { j = { raw: t }; }
  if (!r.ok) throw new Error("daily " + method + " " + path + " " + r.status + " " + t.slice(0, 200));
  return j;
}
const must = <T>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data; };

// one recap post in the Tribe feed, from the coach: "14 heroes showed up"
async function recap(s: any) {
  try {
    const { data } = await admin.from("huddle_attend").select("user_id,created_at").eq("session_id", s.id).neq("user_id", s.coach).order("created_at");
    const ids = (data || []).map((x: any) => x.user_id);
    if (!ids.length) return;
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(s.starts_at));
    await admin.from("posts").upsert({ user_id: s.coach, day, key: "huddle-" + s.id.slice(0, 8), kind: "huddle", body: String(s.title || "Morning Huddle").slice(0, 120), streak: ids.length, acts: ids.slice(0, 5) }, { onConflict: "user_id,day,key" });
  } catch (e) { console.error("huddle recap", errText(e)); }
}
const attend = (sid: string, uid: string) => admin.from("huddle_attend").upsert({ session_id: sid, user_id: uid }, { onConflict: "session_id,user_id" });

// close rooms that ran long or were forgotten
async function tidy() {
  const { data } = await admin.from("huddle_sessions").select("id,room,starts_at,duration,status,started_at").eq("status", "live");
  for (const s of data || []) {
    const end = Math.max(Date.parse(s.starts_at), Date.parse(s.started_at || s.starts_at)) + (s.duration + 90) * 60e3;
    // Everyone left the video: close it out once the call has been open a few minutes.
    let empty = false;
    if (s.room && Date.now() - Date.parse(s.started_at || s.starts_at) > 4 * 60e3) {
      try { const p = await daily("/rooms/" + s.room + "/presence"); empty = !!p && typeof p.total_count === "number" && p.total_count === 0; } catch (_) { empty = false; }
    }
    if (Date.now() > end || empty) {
      await admin.from("huddle_sessions").update({ status: "ended", ended_at: new Date().toISOString() }).eq("id", s.id);
      if (s.room) { try { await daily("/rooms/" + s.room, "DELETE"); } catch (_) { /* gone */ } }
      const full = await admin.from("huddle_sessions").select("id,coach,title,starts_at").eq("id", s.id).maybeSingle();
      if (full.data) await recap(full.data);
    }
  }
}

async function presence(room: string) {
  try {
    const p = await daily("/rooms/" + room + "/presence");
    const L: any[] = (p && p.data) || [];
    const ids = [...new Set(L.map((x) => x.userId).filter((x) => /^[0-9a-f-]{36}$/i.test(String(x || ""))))];
    const map: Record<string, any> = {};
    if (ids.length) {
      const { data } = await admin.from("heroes").select("id,name,profile").in("id", ids);
      (data || []).forEach((h: any) => (map[h.id] = h));
    }
    const seen = new Set<string>();
    return L.filter((x) => { const k = x.userId || x.id; if (seen.has(k)) return false; seen.add(k); return true; })
      .map((x) => { const h = map[x.userId]; return { id: x.userId || x.id, name: (h && h.name) || x.userName || "A Morning Hero", photo: (h && h.profile && h.profile.photo) || null }; });
  } catch (_) { return []; }
}

async function token(room: string, uid: string, name: string, owner: boolean, exp: number) {
  const t = await daily("/meeting-tokens", "POST", {
    properties: { room_name: room, user_id: uid, user_name: name.slice(0, 40), is_owner: owner, exp, enable_screenshare: owner, start_video_off: false },
  });
  return t.token as string;
}

const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsEsc = (s: string) => String(s || "").replace(/[\\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
function icsWrap(ev: string[]) {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Morning Hero//Huddles//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", ...ev, "END:VCALENDAR"].join("\r\n") + "\r\n";
}
function icsResp(body: string, name: string) {
  return new Response(body, { headers: { ...cors, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `inline; filename="${name}.ics"` } });
}

async function ics(url: URL) {
  const sid = url.searchParams.get("ics"), ser = url.searchParams.get("series");
  const uuid = /^[0-9a-f-]{36}$/i;
  if (sid && uuid.test(sid)) {
    const s = await admin.from("huddle_sessions").select("id,title,starts_at,duration,coach").eq("id", sid).maybeSingle();
    if (!s.data) return new Response("not found", { status: 404, headers: cors });
    const c = await admin.from("heroes").select("name").eq("id", s.data.coach).maybeSingle();
    const st = new Date(s.data.starts_at), en = new Date(st.getTime() + s.data.duration * 60e3);
    const who = c.data && c.data.name ? " with " + String(c.data.name).split(" ")[0] : "";
    const link = APP + "/?huddle=" + s.data.id;
    return icsResp(icsWrap(["BEGIN:VEVENT", "UID:" + s.data.id + "@themorninghero.com", "DTSTAMP:" + icsDate(new Date()), "DTSTART:" + icsDate(st), "DTEND:" + icsDate(en),
      "SUMMARY:" + icsEsc(s.data.title + who), "DESCRIPTION:" + icsEsc("Join live from the Morning Hero app: " + link), "URL:" + link, "LOCATION:" + link,
      "BEGIN:VALARM", "TRIGGER:-PT10M", "ACTION:DISPLAY", "DESCRIPTION:" + icsEsc(s.data.title + " starts in 10 minutes"), "END:VALARM", "END:VEVENT"]), "morning-huddle");
  }
  if (ser && uuid.test(ser)) {
    const s = await admin.from("huddle_series").select("*").eq("id", ser).maybeSingle();
    if (!s.data) return new Response("not found", { status: 404, headers: cors });
    const c = await admin.from("heroes").select("name").eq("id", s.data.coach).maybeSingle();
    const map = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
    const next = await admin.from("huddle_sessions").select("starts_at").eq("series_id", ser).gte("starts_at", new Date().toISOString()).order("starts_at").limit(1);
    const first = next.data && next.data[0] ? new Date(next.data[0].starts_at) : new Date();
    const local = new Intl.DateTimeFormat("en-CA", { timeZone: s.data.tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(first).replace(/-/g, "");
    const hm = String(s.data.start_local).slice(0, 5).replace(":", "");
    const endMin = parseInt(hm.slice(0, 2)) * 60 + parseInt(hm.slice(2)) + s.data.duration;
    const ehm = String(Math.floor(endMin / 60) % 24).padStart(2, "0") + String(endMin % 60).padStart(2, "0");
    const who = c.data && c.data.name ? " with " + String(c.data.name).split(" ")[0] : "";
    const link = APP + "/?huddle=live";
    return icsResp(icsWrap(["BEGIN:VEVENT", "UID:series-" + s.data.id + "@themorninghero.com", "DTSTAMP:" + icsDate(new Date()),
      `DTSTART;TZID=${s.data.tz}:${local}T${hm}00`, `DTEND;TZID=${s.data.tz}:${local}T${ehm}00`,
      "RRULE:FREQ=WEEKLY;BYDAY=" + (s.data.days as number[]).map((d) => map[d]).join(","),
      "SUMMARY:" + icsEsc(s.data.title + who), "DESCRIPTION:" + icsEsc("Join live from the Morning Hero app: " + link), "URL:" + link, "LOCATION:" + link,
      "BEGIN:VALARM", "TRIGGER:-PT10M", "ACTION:DISPLAY", "DESCRIPTION:" + icsEsc(s.data.title + " starts in 10 minutes"), "END:VALARM", "END:VEVENT"]), "morning-huddles");
  }
  return new Response("missing", { status: 400, headers: cors });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  if (req.method === "GET") { try { return await ics(url); } catch (e) { console.error("huddle ics", errText(e)); return new Response("error", { status: 500, headers: cors }); } }
  if (req.method !== "POST") return json({ error: "method" }, 405);

  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await admin.auth.getUser(jwt);
  const user = u && u.user;
  if (!user) return json({ error: "auth" }, 401);
  let body: any = {};
  try { body = await req.json(); } catch (_) { /* empty */ }
  const action = String(body.action || "schedule");
  const isAdmin = ADMINS.includes(String(user.email || "").toLowerCase());
  const { data: me } = await admin.from("heroes").select("id,name,facilitator").eq("id", user.id).maybeSingle();
  const coach = !!(me && me.facilitator) || isAdmin;
  const name = ((me && me.name) || (user.email || "Hero").split("@")[0]).trim();
  const sessionOf = async (id: string) => {
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) return null;
    const r = await admin.from("huddle_sessions").select("*").eq("id", id).maybeSingle();
    return r.data;
  };
  const canRun = (s: any) => isAdmin || (coach && s.coach === user.id);

  try {
    if (action === "schedule") {
      await admin.rpc("huddle_fill");
      await tidy();
      const from = new Date(Date.now() - 3 * 3600e3).toISOString(), to = new Date(Date.now() + 8 * 864e5).toISOString();
      const ses = must(await admin.from("huddle_sessions").select("id,series_id,coach,title,blurb,starts_at,duration,status,room,started_at,guide").gte("starts_at", from).lte("starts_at", to).neq("status", "canceled").order("starts_at"));
      const list = (ses as any[]).filter((s) => s.status === "live" || Date.parse(s.starts_at) + s.duration * 60e3 > Date.now() - 15 * 60e3 || s.status === "scheduled" && Date.parse(s.starts_at) > Date.now() - 60 * 60e3);
      const ids = list.map((s) => s.id);
      const regs = ids.length ? must(await admin.from("huddle_regs").select("session_id,user_id,created_at").in("session_id", ids).order("created_at")) as any[] : [];
      const gIds = [...new Set(regs.map((x) => x.user_id))];
      const gp = gIds.length ? must(await admin.from("heroes").select("id,name,profile").in("id", gIds)) as any[] : [];
      const gm: Record<string, any> = {};
      gp.forEach((h) => (gm[h.id] = { id: h.id, name: h.name || "A Morning Hero", photo: (h.profile && h.profile.photo) || null }));
      const coachIds = [...new Set(list.map((s) => s.coach))];
      const { data: allCoaches } = await admin.from("heroes").select("id").eq("facilitator", true);
      const cIds = [...new Set([...coachIds, ...((allCoaches || []).map((x: any) => x.id))])];
      const ch = cIds.length ? must(await admin.from("heroes").select("id,name,profile").in("id", cIds)) as any[] : [];
      const led = cIds.length ? must(await admin.from("huddle_sessions").select("coach").in("coach", cIds).eq("status", "ended")) as any[] : [];
      const coaches: Record<string, any> = {};
      ch.forEach((h) => { const p = h.profile || {}; coaches[h.id] = { id: h.id, name: h.name || "Coach", photo: p.photo || null, role: p.role || "", city: p.city || "", about: p.about || "", led: led.filter((x) => x.coach === h.id).length }; });
      const out = [];
      for (const s of list) {
        const r = regs.filter((x) => x.session_id === s.id);
        const going = r.filter((x) => x.user_id !== s.coach).sort((a, b) => (a.user_id === user.id ? -1 : b.user_id === user.id ? 1 : 0)).slice(0, 8).map((x) => gm[x.user_id]).filter(Boolean);
        out.push({ id: s.id, series: s.series_id, title: s.title, blurb: s.blurb || "", starts_at: s.starts_at, started_at: s.started_at, duration: s.duration, status: s.status, coach: s.coach, regs: r.filter((x) => x.user_id !== s.coach).length, going, mine: r.some((x) => x.user_id === user.id), run: canRun(s), guide: s.status === "live" ? (s.guide || null) : null, people: s.status === "live" && s.room ? await presence(s.room) : undefined });
      }
      return json({ sessions: out, coaches, coach, admin: isAdmin, me: user.id, ready: !!DAILY, coach_ids: (allCoaches || []).map((x: any) => x.id) });
    }

    if (action === "reserve" || action === "unreserve") {
      const s = await sessionOf(body.id);
      if (!s || s.status === "canceled" || s.status === "ended") return json({ error: "not_found" }, 404);
      if (s.series_id) {
        // one seat covers every session in the series
        const since = new Date(Date.now() - 3 * 3600e3).toISOString();
        if (action === "reserve") {
          must(await admin.from("huddle_members").upsert({ series_id: s.series_id, user_id: user.id }, { onConflict: "series_id,user_id" }));
          await admin.rpc("huddle_fill");
        } else {
          must(await admin.from("huddle_members").delete().eq("series_id", s.series_id).eq("user_id", user.id));
          const fut = must(await admin.from("huddle_sessions").select("id").eq("series_id", s.series_id).in("status", ["scheduled", "live"]).gte("starts_at", since)) as any[];
          if (fut.length) must(await admin.from("huddle_regs").delete().eq("user_id", user.id).in("session_id", fut.map((x) => x.id)));
        }
        return json({ ok: true, series: true });
      }
      if (action === "reserve") must(await admin.from("huddle_regs").upsert({ session_id: s.id, user_id: user.id }, { onConflict: "session_id,user_id" }));
      else must(await admin.from("huddle_regs").delete().eq("session_id", s.id).eq("user_id", user.id));
      return json({ ok: true });
    }

    if (action === "regs") {
      const s = await sessionOf(body.id);
      if (!s) return json({ error: "not_found" }, 404);
      const r = must(await admin.from("huddle_regs").select("user_id,created_at").eq("session_id", s.id).order("created_at")) as any[];
      const hs = r.length ? must(await admin.from("heroes").select("id,name,profile").in("id", r.map((x) => x.user_id))) as any[] : [];
      return json({ people: r.map((x) => { const h = hs.find((y) => y.id === x.user_id) || {}; return { id: x.user_id, name: h.name || "A Morning Hero", photo: (h.profile && h.profile.photo) || null }; }) });
    }

    if (action === "create") {
      if (!coach) return json({ error: "not_coach" }, 403);
      const title = String(body.title || "Morning Huddle").trim().slice(0, 60) || "Morning Huddle";
      const duration = Math.max(10, Math.min(180, parseInt(body.duration) || 30));
      const blurb = String(body.blurb || "").trim().slice(0, 160) || null;
      const st = new Date(String(body.starts_at || ""));
      if (isNaN(st.getTime()) || st.getTime() < Date.now() - 5 * 60e3) return json({ error: "time" }, 400);
      if (body.repeat) {
        const tz = /^[A-Za-z_]+\/[A-Za-z_\/]+$/.test(String(body.tz || "")) ? String(body.tz) : "America/Los_Angeles";
        const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(st);
        must(await admin.from("huddle_series").insert({ coach: user.id, title, blurb, days: [1, 2, 3, 4, 5], start_local: parts, tz, duration }));
        await admin.rpc("huddle_fill");
      } else {
        const row = must(await admin.from("huddle_sessions").insert({ coach: user.id, title, blurb, starts_at: st.toISOString(), duration }).select("id").single()) as any;
        return json({ ok: true, id: row && row.id });
      }
      return json({ ok: true });
    }

    if (action === "cancel") {
      const s = await sessionOf(body.id);
      if (!s || !canRun(s)) return json({ error: "not_allowed" }, 403);
      if (s.status === "live") return json({ error: "live" }, 409);
      must(await admin.from("huddle_sessions").update({ status: "canceled" }).eq("id", s.id));
      if (body.series && s.series_id) {
        must(await admin.from("huddle_series").update({ active: false }).eq("id", s.series_id));
        must(await admin.from("huddle_sessions").update({ status: "canceled" }).eq("series_id", s.series_id).eq("status", "scheduled"));
      }
      return json({ ok: true });
    }

    if (action === "edit") {
      const s = await sessionOf(body.id);
      if (!s || !canRun(s)) return json({ error: "not_allowed" }, 403);
      const title = String(body.title || "").trim().slice(0, 60) || s.title;
      const blurb = String(body.blurb || "").trim().slice(0, 160) || null;
      if (body.all && s.series_id) {
        const ser = must(await admin.from("huddle_series").select("themes,tz").eq("id", s.series_id).single()) as any;
        const dow = new Date(new Date(s.starts_at).toLocaleString("en-US", { timeZone: ser.tz })).getDay();
        const themes = { ...(ser.themes || {}), [String(dow)]: { t: title, b: blurb || "" } };
        must(await admin.from("huddle_series").update({ themes }).eq("id", s.series_id));
        const fut = must(await admin.from("huddle_sessions").select("id,starts_at").eq("series_id", s.series_id).in("status", ["scheduled", "live"]).gte("starts_at", new Date(Date.parse(s.starts_at) - 60e3).toISOString())) as any[];
        const same = fut.filter((x) => new Date(new Date(x.starts_at).toLocaleString("en-US", { timeZone: ser.tz })).getDay() === dow).map((x) => x.id);
        if (same.length) must(await admin.from("huddle_sessions").update({ title, blurb }).in("id", same));
      } else {
        must(await admin.from("huddle_sessions").update({ title, blurb }).eq("id", s.id));
      }
      return json({ ok: true });
    }

    if (action === "guide") {
      // host shares where the guided ritual is (step, timer, music, scoreboard tab)
      const s = await sessionOf(body.id);
      if (!s || !canRun(s)) return json({ error: "not_allowed" }, 403);
      const g = body.state && typeof body.state === "object" ? body.state : null;
      if (!g || JSON.stringify(g).length > 2000) return json({ error: "state" }, 400);
      must(await admin.from("huddle_sessions").update({ guide: g }).eq("id", s.id));
      return json({ ok: true });
    }

    if (action === "set_coach") {
      if (!isAdmin) return json({ error: "not_admin" }, 403);
      if (!/^[0-9a-f-]{36}$/i.test(String(body.user || ""))) return json({ error: "user" }, 400);
      must(await admin.from("heroes").update({ facilitator: !!body.on }).eq("id", body.user));
      return json({ ok: true });
    }

    if (!DAILY) return json({ error: "not_configured" }, 503);

    if (action === "start") {
      const s = await sessionOf(body.id);
      if (!s || !canRun(s)) return json({ error: "not_allowed" }, 403);
      if (s.status === "canceled" || s.status === "ended") return json({ error: "over" }, 409);
      if (Date.parse(s.starts_at) - Date.now() > EARLY_MIN * 60e3) return json({ error: "too_early" }, 409);
      const exp = Math.floor(Date.parse(s.starts_at) / 1000) + Math.max(3 * 3600, (s.duration + 120) * 60);
      let room = s.room, url = s.url;
      if (!room) {
        room = "mh-" + s.id.slice(0, 8) + "-" + crypto.randomUUID().slice(0, 4);
        const r = await daily("/rooms", "POST", {
          name: room, privacy: "private",
          properties: { exp, eject_at_room_exp: true, enable_prejoin_ui: false, enable_knocking: false, enable_chat: true, enable_people_ui: true, max_participants: 100 },
        });
        url = r.url;
      }
      must(await admin.from("huddle_sessions").update({ status: "live", room, url, started_at: s.started_at || new Date().toISOString() }).eq("id", s.id));
      await attend(s.id, user.id);
      return json({ url, token: await token(room!, user.id, name, true, exp), host: true });
    }

    if (action === "join") {
      let s = body.id === "live" ? null : await sessionOf(body.id);
      if (body.id === "live") { const r = await admin.from("huddle_sessions").select("*").eq("status", "live").order("started_at", { ascending: false }).limit(1); s = r.data && r.data[0]; }
      if (!s || s.status !== "live" || !s.room) return json({ error: "not_live" }, 409);
      await admin.from("huddle_regs").upsert({ session_id: s.id, user_id: user.id }, { onConflict: "session_id,user_id" });
      await attend(s.id, user.id);
      const exp = Math.floor(Date.parse(s.starts_at) / 1000) + Math.max(3 * 3600, (s.duration + 120) * 60);
      const own = canRun(s);
      return json({ id: s.id, url: s.url, token: await token(s.room, user.id, name, own, exp), host: own });
    }

    if (action === "end") {
      const s = await sessionOf(body.id);
      if (!s || !canRun(s)) return json({ error: "not_allowed" }, 403);
      must(await admin.from("huddle_sessions").update({ status: "ended", ended_at: new Date().toISOString() }).eq("id", s.id));
      if (s.room) {
        // remove everyone still in the call, then close the room
        try {
          const p = await daily("/rooms/" + s.room + "/presence");
          const ids = ((p && p.data) || []).map((x: any) => x.id).filter(Boolean);
          if (ids.length) await daily("/rooms/" + s.room + "/eject", "POST", { ids });
        } catch (e) { console.error("huddle eject", errText(e)); }
        try { await daily("/rooms/" + s.room, "DELETE"); } catch (_) { /* gone */ }
      }
      await recap(s);
      return json({ ok: true });
    }
    return json({ error: "action" }, 400);
  } catch (e) {
    console.error("huddle", action, errText(e));
    return json({ error: "server" }, 500);
  }
});
