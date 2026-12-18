// Morning Hero · turn evening reflections into short intentions for tomorrow
// POST { fixes: ["I ate too much sugar after dinner", ...] } -> { acts: [{ t: "No sugar after 7", h: 1 }] }
// h: 0 Heart rate, 1 Eat right, 2 Read, 3 One big thing, 4 Spread joy, -1 no clear fit
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODEL = Deno.env.get("FIXACT_MODEL") || Deno.env.get("KCAL_MODEL") || "claude-haiku-5-5";

const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SYS = `You help a person plan tomorrow. They wrote short evening reflections about where they fell short today.
For each reflection, write ONE concrete action for tomorrow that fixes it.
Rules for each action: 2 to 5 words, plain words, start with a verb or "No", no ending punctuation, no hyphens or dashes, no emojis, no quotes. Examples: "No sugar after 7", "Walk 30 minutes", "Call Mom tonight", "Send 3 follow ups", "Read 10 pages".
Pick the best category h for each action: 0 Heart rate (exercise, movement, sleep), 1 Eat right (food, drink, alcohol), 2 Read (reading, learning, podcasts), 3 One big thing (work, money, business, a key task), 4 Spread joy (family, friends, kindness, gratitude). Use -1 only if none fit.
Skip a reflection if it says there is nothing to fix or has no clear action. Never repeat the same action twice.
Reply with only JSON like {"acts":[{"t":"No sugar after 7","h":1}]}. No other text.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!KEY) return json({ error: "not_configured" }, 503);
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: ud } = await admin.auth.getUser(tok);
  if (!ud?.user) return json({ error: "unauthorized" }, 401);

  const b = await req.json().catch(() => ({}));
  const fixes = (Array.isArray(b.fixes) ? b.fixes : [])
    .map((x: unknown) => String(x ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 300))
    .filter(Boolean).slice(0, 5);
  if (!fixes.length) return json({ acts: [] });

  const user = fixes.map((f: string, i: number) => `${i + 1}. ${f}`).join("\n");
  const ask = async () => {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 500, system: SYS, messages: [{ role: "user", content: user }] }),
    });
    if (!r.ok) { console.error("anthropic error", r.status, (await r.text()).slice(0, 200)); return ""; }
    const out = await r.json();
    return (out.content || []).map((c: any) => c.type === "text" ? c.text || "" : "").join("");
  };
  const parse = (text: string) => {
    try {
      const v = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
      if (!Array.isArray(v.acts)) return null;
      const seen = new Set<string>();
      return v.acts.map((a: any) => {
        const t = String(a?.t ?? "").replace(/[\u2010-\u2015-]+/g, " ").replace(/["“”]/g, "").replace(/\s+/g, " ").replace(/[.!,;:]+$/, "").trim().slice(0, 40);
        const h = Number.isInteger(a?.h) && a.h >= 0 && a.h <= 4 ? a.h : -1;
        return { t, h };
      }).filter((a: { t: string }) => a.t && !seen.has(a.t.toLowerCase()) && seen.add(a.t.toLowerCase())).slice(0, 5);
    } catch (_) { return null; }
  };
  let text = await ask();
  let acts = parse(text);
  if (!acts) { text = await ask(); acts = parse(text); }
  console.log("fixact", JSON.stringify({ n: fixes.length, out: (acts || []).length, text: text.slice(0, 160) }));
  return json({ acts: acts || [] });
});
