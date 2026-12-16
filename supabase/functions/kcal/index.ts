// Morning Hero · meal calorie estimate
// POST { meal: "chicken and rice" } -> { kcal: 550 } (or { kcal: null } if not food)
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODEL = Deno.env.get("KCAL_MODEL") || "claude-haiku-5-5";

const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!KEY) return json({ error: "not_configured" }, 503);
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: ud } = await admin.auth.getUser(t);
  if (!ud?.user) return json({ error: "unauthorized" }, 401);

  const b = await req.json().catch(() => ({}));
  const meal = String(b.meal ?? "").replace(/[\u0000-\u001f"]/g, " ").trim().slice(0, 80);
  if (!meal) return json({ kcal: null });

  const SYS = 'You estimate calories. Reply with only JSON like {"kcal": 450}: a whole number for the food described, using any amounts the person gives, otherwise one typical serving. If it is not food, reply {"kcal": null}. No other text.';
  const ask = async () => {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 400, system: SYS, messages: [{ role: "user", content: meal }] }),
    });
    if (!r.ok) { console.error("anthropic error", r.status, (await r.text()).slice(0, 200)); return { text: "", stop: "http_" + r.status, types: "" }; }
    const out = await r.json();
    const blocks = out.content || [];
    return { text: blocks.map((c: any) => c.type === "text" ? c.text || "" : "").join(""), stop: out.stop_reason, types: blocks.map((c: any) => c.type).join(",") };
  };
  const parse = (text: string): number | null => {
    let v: unknown = null;
    try { v = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)).kcal; } catch (_) {
      const n = text.replace(/,/g, "").match(/\d{2,4}/);
      v = n ? Number(n[0]) : null;
    }
    return typeof v === "number" && v > 0 && v < 5000 ? Math.round(v) : null;
  };
  let res = await ask();
  let kcal = parse(res.text);
  const notFood = /"kcal"\s*:\s*null/.test(res.text);
  if (kcal === null && !notFood) { console.log("kcal retry", JSON.stringify({ meal, ...res, text: res.text.slice(0, 120) })); res = await ask(); kcal = parse(res.text); }
  const text = res.text;
  console.log("kcal", JSON.stringify({ meal, text: text.slice(0, 120), stop: res.stop, types: res.types, kcal }));
  return json({ kcal });
});
