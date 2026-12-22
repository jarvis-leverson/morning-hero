// Morning Hero · send new signups to GoHighLevel as contacts
// POST { type: 'hero' | 'lead', id }  (called by a database trigger on new signups)
// Looks the person up itself, so a caller can only re-send someone who already signed up.
import { createClient } from "jsr:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TOKEN = Deno.env.get("GHL_TOKEN") ?? "";
const LOC = Deno.env.get("GHL_LOCATION_ID") ?? "";
const API = "https://services.leadconnectorhq.com";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const isTest = (e: string) => /@test\.com$/i.test(e);

async function ghl(path: string, body: unknown) {
  const r = await fetch(API + path, { method: "POST", headers: { Authorization: "Bearer " + TOKEN, Version: "2021-07-28", "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
  const t = await r.text();
  let j: any = null; try { j = JSON.parse(t); } catch { j = { raw: t }; }
  if (!r.ok) throw new Error("ghl " + path + " " + r.status + " " + t.slice(0, 300));
  return j;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!TOKEN || !LOC) return json({ error: "not_configured" }, 503);
  let b: any = {}; try { b = await req.json(); } catch (_) { /* empty */ }
  const type = b.type === "lead" ? "lead" : "hero", id = String(b.id || "");
  if (!/^[0-9a-f-]{36}$/i.test(id) && !/^\d+$/.test(id)) return json({ error: "id" }, 400);
  try {
    let email = "", name = "", phone = "", tags: string[] = ["morning hero"], source = "Morning Hero app";
    if (type === "hero") {
      const { data: h } = await admin.from("heroes").select("id,email,name,phone").eq("id", id).maybeSingle();
      if (!h) return json({ error: "not_found" }, 404);
      email = h.email || ""; name = h.name || ""; phone = h.phone || ""; tags.push("app signup");
    } else {
      const { data: l } = await admin.from("leads").select("id,email,name,source").eq("id", id).maybeSingle();
      if (!l) return json({ error: "not_found" }, 404);
      email = l.email || ""; name = l.name || ""; source = "Morning Hero website";
      tags.push(l.source === "audiobook" ? "audiobook" : "website lead");
    }
    email = email.trim().toLowerCase();
    if (!email || isTest(email)) return json({ skipped: true });
    const [firstName, ...rest] = name.trim().split(/\s+/);
    const c: any = { locationId: LOC, email, source };
    if (firstName) { c.firstName = firstName; if (rest.length) c.lastName = rest.join(" "); }
    if (phone) c.phone = phone;
    const up = await ghl("/contacts/upsert", c);
    const cid = up && up.contact && up.contact.id;
    if (cid) await ghl("/contacts/" + cid + "/tags", { tags });
    return json({ ok: true, contact: cid || null, new: !!(up && up.new) });
  } catch (e) {
    console.error("ghl-sync", type, id, e instanceof Error ? e.message : String(e));
    return json({ error: "ghl" }, 502);
  }
});
