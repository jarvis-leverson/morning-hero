// Morning Hero · live Morning Huddle on Daily
// POST { action: "status" | "start" | "join" | "end" }
// Facilitators (heroes.facilitator) start and end the huddle. Any signed in hero can join while it is live.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DAILY = Deno.env.get("DAILY_API_KEY") ?? "";
const API = "https://api.daily.co/v1";
const MAX_HOURS = 3;

const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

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

async function liveRow() {
  const { data } = await admin.from("huddles").select("*").is("ended_at", null).order("started_at", { ascending: false }).limit(1);
  const h = data && data[0];
  if (!h) return null;
  if (Date.now() - Date.parse(h.started_at) > MAX_HOURS * 3600e3) {
    await admin.from("huddles").update({ ended_at: new Date().toISOString() }).eq("id", h.id);
    try { await daily("/rooms/" + h.room, "DELETE"); } catch (_) { /* already gone */ }
    return null;
  }
  return h;
}

async function people(room: string) {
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
      .map((x) => {
        const h = map[x.userId];
        return { id: x.userId || x.id, name: (h && h.name) || x.userName || "A Morning Hero", photo: (h && h.profile && h.profile.photo) || null };
      });
  } catch (_) {
    return [];
  }
}

async function token(room: string, uid: string, name: string, owner: boolean, exp: number) {
  const t = await daily("/meeting-tokens", "POST", {
    properties: { room_name: room, user_id: uid, user_name: name.slice(0, 40), is_owner: owner, exp, enable_screenshare: owner, start_video_off: false },
  });
  return t.token as string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await admin.auth.getUser(jwt);
  const user = u && u.user;
  if (!user) return json({ error: "auth" }, 401);
  let body: any = {};
  try { body = await req.json(); } catch (_) { /* empty */ }
  const action = String(body.action || "status");

  const { data: me } = await admin.from("heroes").select("id,name,facilitator").eq("id", user.id).maybeSingle();
  const host = !!(me && me.facilitator);
  const name = ((me && me.name) || (user.email || "Hero").split("@")[0]).trim();

  try {
    if (action === "status") {
      const h = await liveRow();
      if (!h || !DAILY) return json({ live: null, host, ready: !!DAILY });
      return json({ live: { id: h.id, started_at: h.started_at, host_name: h.host_name, people: await people(h.room) }, host, ready: true });
    }
    if (!DAILY) return json({ error: "not_configured" }, 503);

    if (action === "start") {
      if (!host) return json({ error: "not_facilitator" }, 403);
      let h = await liveRow();
      const exp = Math.floor(Date.now() / 1000) + MAX_HOURS * 3600;
      if (!h) {
        const room = "mh-" + new Date().toISOString().slice(0, 10) + "-" + crypto.randomUUID().slice(0, 6);
        const r = await daily("/rooms", "POST", {
          name: room,
          privacy: "private",
          properties: { exp, eject_at_room_exp: true, enable_prejoin_ui: false, enable_knocking: false, enable_chat: true, enable_people_ui: true, max_participants: 100 },
        });
        const ins = await admin.from("huddles").insert({ room, url: r.url, host: user.id, host_name: name }).select().single();
        if (ins.error) throw ins.error;
        h = ins.data;
      }
      return json({ url: h.url, token: await token(h.room, user.id, name, true, exp), host: true });
    }

    if (action === "join") {
      const h = await liveRow();
      if (!h) return json({ error: "not_live" }, 409);
      const exp = Math.floor(Date.parse(h.started_at) / 1000) + MAX_HOURS * 3600;
      return json({ url: h.url, token: await token(h.room, user.id, name, host, exp), host });
    }

    if (action === "end") {
      if (!host) return json({ error: "not_facilitator" }, 403);
      const h = await liveRow();
      if (h) {
        await admin.from("huddles").update({ ended_at: new Date().toISOString() }).eq("id", h.id);
        try { await daily("/rooms/" + h.room, "DELETE"); } catch (_) { /* already gone */ }
      }
      return json({ ok: true });
    }
    return json({ error: "action" }, 400);
  } catch (e) {
    console.error("huddle", action, String(e));
    return json({ error: "server" }, 500);
  }
});
