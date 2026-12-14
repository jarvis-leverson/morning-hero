// Morning Hero · AI weekly win summary
// POST { week_start: "YYYY-MM-DD", wins: [{ d, t }], done: [{ d, t, type }], name }
// Returns a short structured celebration of the week, cached per person per week.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODEL = Deno.env.get("WINSUM_MODEL") || "claude-haiku-5-5";

const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function sha(s: string) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
const clean = (s: unknown, n = 200) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const noDash = (s: string) => s.replace(/\s*[—–]\s*/g, ", ").replace(/(\w)-(\w)/g, "$1 $2");

const SYSTEM = `You are the voice of Morning Hero, a morning routine app by speaker and coach Jarvis Leverson. His philosophy: win the morning, win the day. "Stack your wins" so you feel momentum instead of dwelling on losses.

You receive one person's wins for one week (what they wrote when closing each day) plus the daily intentions they completed. Celebrate the week back to them.

Rules:
- Only use facts in the input. Never invent numbers, people or events.
- Add up repeated, countable wins when the input supports it (miles run, workouts, deals closed, pages read, calls made). Only total things you can actually count from the text.
- Sort highlights into these life areas: health, wealth (work, money, business), relationships (family, friends, partner), growth (learning, reading, mindset), joy (fun, giving, gratitude). Leave an area empty if nothing fits.
- Voice: warm, direct, energizing, like a coach who is proud of them. Speak to them as "you". Short sentences.
- Never use em dashes, en dashes or hyphens. Use commas or periods instead. No emojis.
- Keep every string short.

Reply with JSON only, no markdown, in exactly this shape:
{"headline": "one line, max 9 words",
 "totals": [{"value": "12", "label": "miles run"}],
 "areas": {"health": ["..."], "wealth": ["..."], "relationships": ["..."], "growth": ["..."], "joy": ["..."]},
 "biggest": "their single biggest win this week, in a few words",
 "pattern": "one sentence about consistency or a trend, or empty string",
 "message": "two or three sentence celebration"}
At most 4 totals and 3 items per area.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!KEY) return json({ error: "not_configured" }, 503);
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: ud } = await admin.auth.getUser(t);
  const u = ud?.user;
  if (!u) return json({ error: "unauthorized" }, 401);

  const b = await req.json().catch(() => ({}));
  const week = /^\d{4}-\d{2}-\d{2}$/.test(b.week_start || "") ? b.week_start : null;
  if (!week) return json({ error: "bad_request" }, 400);
  const wins = (Array.isArray(b.wins) ? b.wins : []).slice(0, 80).map((w: any) => ({ d: clean(w.d, 12), t: clean(w.t) })).filter((w: any) => w.t);
  const done = (Array.isArray(b.done) ? b.done : []).slice(0, 60).map((w: any) => ({ d: clean(w.d, 12), t: clean(w.t, 120), type: clean(w.type, 20) })).filter((w: any) => w.t);
  if (wins.length + done.length < 3) return json({ empty: true });

  const hash = await sha(JSON.stringify({ wins, done }));
  const { data: cached } = await admin.from("win_summaries").select("summary, input_hash").eq("user_id", u.id).eq("week_start", week).maybeSingle();
  if (cached && cached.input_hash === hash) return json({ summary: cached.summary, cached: true });

  // Gentle limit: at most 6 fresh summaries per person per day
  const since = new Date(Date.now() - 864e5).toISOString();
  const { count } = await admin.from("win_summaries").select("week_start", { count: "exact", head: true }).eq("user_id", u.id).gte("created_at", since);
  if ((count || 0) >= 6 && cached) return json({ summary: cached.summary, cached: true });

  const input = `Name: ${clean(b.name, 40) || "Hero"}\nWeek starting ${week}\n\nWins they wrote:\n${wins.map((w: any) => `${w.d}: ${w.t}`).join("\n") || "(none)"}\n\nIntentions they completed:\n${done.map((w: any) => `${w.d}: ${w.t}${w.type ? ` (${w.type})` : ""}`).join("\n") || "(none)"}`;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 900, system: SYSTEM, messages: [{ role: "user", content: input }] }),
  });
  if (!r.ok) { console.error("anthropic error", r.status, (await r.text()).slice(0, 300)); return json({ error: "ai_failed" }, 502); }
  const out = await r.json();
  const text = (out.content || []).map((c: any) => c.text || "").join("");
  let s: any;
  try { s = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch (_) { console.error("bad json", text.slice(0, 200)); return json({ error: "ai_failed" }, 502); }

  const A = ["health", "wealth", "relationships", "growth", "joy"];
  const summary = {
    headline: noDash(clean(s.headline, 80)),
    totals: (Array.isArray(s.totals) ? s.totals : []).slice(0, 4).map((x: any) => ({ value: clean(x.value, 12), label: noDash(clean(x.label, 40)) })).filter((x: any) => x.value && x.label),
    areas: Object.fromEntries(A.map((k) => [k, (Array.isArray(s.areas?.[k]) ? s.areas[k] : []).slice(0, 3).map((x: any) => noDash(clean(x, 90))).filter(Boolean)])),
    biggest: noDash(clean(s.biggest, 90)),
    pattern: noDash(clean(s.pattern, 160)),
    message: noDash(clean(s.message, 320)),
    wins: wins.length,
  };
  await admin.from("win_summaries").upsert({ user_id: u.id, week_start: week, input_hash: hash, summary, created_at: new Date().toISOString() });
  return json({ summary });
});
