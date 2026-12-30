// Shared LearnWow picture maker (same file in every tool that makes AI pictures).
// Asks the master setting in the mr-pauls-classroom project which picture AI to use, then tries them in order,
// so a retired model never stops the pictures. If the master setting can't be reached, the backups below are used.
// Needs: GEMINI_API_KEY. Optional: LW_MODELS_URL. (GEMINI_IMAGE_MODEL is no longer used.)

const MASTER = process.env.LW_MODELS_URL || "https://mr-pauls-classroom.vercel.app/api/models";
const BACKUP = ["gemini-nano-banana-2.1", "gemini-3.1-flash-image", "gemini-3.1-flash-lite-image"];
const KEEP = 10 * 60 * 1000;
let saved = null, savedAt = 0;

async function models() {
  if (saved && Date.now() - savedAt < KEEP) return saved;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 2000);
  let list = [];
  try {
    const j = await (await fetch(MASTER, { signal: ctl.signal })).json();
    list = (Array.isArray(j.picture) ? j.picture : []).filter(m => typeof m === "string" && /^[a-z0-9.-]{3,80}$/.test(m));
  } catch (e) { console.error("master model list not reached:", e && e.message); }
  finally { clearTimeout(t); }
  if (list.length) { saved = [...new Set([...list, ...BACKUP])]; savedAt = Date.now(); return saved; }
  return saved || BACKUP;
}

// parts: the usual Gemini "parts". Returns { type, data, model }, { declined: true } or { failed: true }.
// prefer: a model already on the list to try first (used for side-by-side tests). imageConfig: optional, new pictures are 4:3 unless told otherwise.
async function draw(parts, prefer, imageConfig) {
  let list = await models();
  if (prefer && list.includes(prefer)) list = [prefer, ...list.filter(m => m !== prefer)];
  if (!imageConfig && !parts.some(p => p.inline_data || p.inlineData)) imageConfig = { aspectRatio: "4:3" };   // new pictures: one standard shape
  const start = Date.now();
  for (const model of list) {
    if (Date.now() - start > 30000) break;
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { responseModalities: ["TEXT", "IMAGE"], ...(imageConfig ? { imageConfig } : {}) } }),
    }).catch(e => { console.error("gemini", model, e && e.message); return null; });
    if (!r) continue;
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("gemini", model, r.status, JSON.stringify(data).slice(0, 300)); if (r.status === 401 || r.status === 403) break; continue; }
    const out = (((data.candidates || [])[0] || {}).content || {}).parts || [];
    const img = out.map(p => p.inlineData || p.inline_data).find(d => d && d.data);
    if (!img) return { declined: true, model };
    return { type: img.mimeType || img.mime_type || "image/png", data: img.data, model };
  }
  return { failed: true };
}

module.exports = { models, draw };
