// "Did You Know?" facts shown while visitors wait for answers, pictures or tours.
// Cheap fast-model facts about what the visitor picked or typed. Repeat topics are saved on Vercel's network,
// so they cost nothing. This file never calls the member check, so the facts never use up a visitor's tries.
// Env: ANTHROPIC_API_KEY (already set for this tool), CLAUDE_CHECK_MODEL (optional)
const THEME = "science and math in everyday life: kitchens, sports, weather, driving, music and the body";
const AUDIENCE = "curious people of all ages";
const MODEL = process.env.CLAUDE_CHECK_MODEL || "claude-haiku-5-5";
const HELP_WORDS = /\b(kill myself|suicide|suicidal|end my life|hurt myself|self harm|self-harm|want to die)\b/i;
const hits = new Map();

function allowedRequest(req) {
  if (String(process.env.LOCK_OFF || "") === "1") return true;
  const sites = ["nusparkpublishing.com", "nusparkmarketing.com", "nusparklearnwow.com"]
    .concat(String(process.env.ALLOWED_SITES || "").split(",").map(s => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter(Boolean));
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").toLowerCase().split(":")[0];
  const ok = u => {
    try { const h = new URL(u).hostname.toLowerCase(); return h === host || h === "localhost" || h === "127.0.0.1" || sites.some(d => h === d || h.endsWith("." + d)); }
    catch (e) { return false; }
  };
  const origin = req.headers.origin, ref = req.headers.referer || req.headers.referrer;
  if (origin && origin !== "null") return ok(origin);
  if (ref) return ok(ref);
  return false;
}

module.exports = async (req, res) => {
  const send = (status, obj, cacheable) => {
    res.setHeader("Cache-Control", cacheable && status === 200 ? "public, s-maxage=2592000, stale-while-revalidate=604800" : "no-store");
    return res.status(status).json(obj);
  };
  if (req.method !== "GET") return send(405, { error: "GET only" });
  if (!allowedRequest(req)) return send(403, { error: "not_allowed" });
  if (!process.env.ANTHROPIC_API_KEY) return send(200, { facts: [] });
  const q = String((req.query && req.query.q) || "").replace(/[<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  if (q.length < 2 || HELP_WORDS.test(q)) return send(200, { facts: [] });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "x";
  const now = Date.now(), recent = (hits.get(ip) || []).filter(t => now - t < 3600000);
  if (recent.length >= 40) return send(200, { facts: [] });
  recent.push(now); hits.set(ip, recent);
  const system = `You write "Did You Know?" facts for a Learn...Wow! learning tool about ${THEME}. The audience is ${AUDIENCE}. A visitor is waiting while their content is made. Write 10 short, surprising, TRUE facts about what the visitor picked or typed, tied to the tool's theme (each under 28 words, one sentence, plain everyday English). If what they picked is unclear, write facts about the tool's theme. Use only well-established facts you are confident about; when a number varies, say "about" or "up to". Mix numbers, everyday comparisons and fun surprises. Don't name private people, and don't start with "Did you know". Put **double asterisks** around one key word in each fact. If the topic is not right for a general audience (sexual, hateful, weapons or harm-focused, medical advice, or about a private person), set ok to false and facts to [].`;
  const tool = { name: "give_facts", description: "Deliver short Did You Know facts.",
    input_schema: { type: "object", properties: { ok: { type: "boolean" }, facts: { type: "array", items: { type: "string" } } }, required: ["ok", "facts"] } };
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: ctl.signal,
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 1200, system, ...(/haiku/i.test(MODEL) ? { thinking: { type: "disabled" } } : {}),
        tools: [tool], tool_choice: { type: "tool", name: "give_facts" }, messages: [{ role: "user", content: `The visitor picked or typed: ${q}` }] })
    });
    clearTimeout(t);
    if (!r.ok) return send(200, { facts: [] });
    const data = await r.json();
    const block = (data.content || []).find(b => b.type === "tool_use");
    const j = block && block.input;
    if (!j || !Array.isArray(j.facts)) return send(200, { facts: [] });
    if (!j.ok) return send(200, { facts: [] }, true);
    const facts = j.facts.map(f => String(f || "").replace(/\s+/g, " ").replace(/^did you know[,:]?\s*/i, "").trim().slice(0, 240)).filter(f => f.length > 15).slice(0, 10);
    return send(200, { facts }, facts.length >= 4);
  } catch (e) { return send(200, { facts: [] }); }
};
