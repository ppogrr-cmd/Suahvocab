// Cheol's Routine — 중국어 회화 AI 음성 (Azure Neural TTS). 만든 소리는 Redis에 저장해 두고 다시 쓴다.
//   GET /api/tts?t=문장&v=yunyang&r=1   → audio/mpeg
//   GET /api/tts?ping=1                 → { ok, key, region }
import crypto from "node:crypto";
import { P, kv, kvReady, isAuthed } from "./_lib.js";

// 등장인물 나이·성별에 맞춘 보통화 목소리
const VOICES = {
  yunyang: "zh-CN-YunyangNeural",   // 40대 남성, 차분한 직장인 톤 — 朴哲
  xiaoxiao: "zh-CN-XiaoxiaoNeural", // 30대 여성, 또렷하고 세련된 톤 — 林晓雯
  yunze: "zh-CN-YunzeNeural",       // 50~60대 남성, 굵고 여유 있는 톤 — 王总
  xiaoyi: "zh-CN-XiaoyiNeural",     // 20대 여성, 밝고 생기 있는 톤 — 小周
  yunye: "zh-CN-YunyeNeural",       // 40대 후반 남성, 노련하고 점잖은 톤 — 陈总
  yunfeng: "zh-CN-YunfengNeural",   // 50대 남성, 서민적이고 수다스러운 톤 — 张师傅
  yunxi: "zh-CN-YunxiNeural",
  xiaochen: "zh-CN-XiaochenNeural", // 20대 여성, 라이브 방송 같은 캐주얼한 톤 — 可可
};
const xml = (s) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]));

export default async function handler(req, res) {
  const q = req.query || {};
  const KEY = process.env.AZURE_SPEECH_KEY, REG = process.env.AZURE_SPEECH_REGION || "koreacentral";
  if (q.ping) return res.status(200).json({ ok: true, key: !!KEY, region: REG });
  if (!kvReady()) return res.status(503).json({ error: "storage-not-connected" });
  try {
    if (!(await isAuthed(req))) return res.status(401).json({ error: "locked" });
    if (!KEY) return res.status(503).json({ error: "no-key" });
    const text = String(q.t || "").replace(/[（(][^)）]*[)）]/g, "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!text) return res.status(400).json({ error: "no-text" });
    const voice = VOICES[q.v] || VOICES.xiaoxiao;
    const rate = Math.max(0.6, Math.min(1.2, parseFloat(q.r) || 1));
    const id = crypto.createHash("sha1").update(`${voice}|${rate.toFixed(2)}|${text}`).digest("hex");
    const key = `${P}tts:${id}`;
    let b64 = await kv(["GET", key]);
    if (!b64) {
      const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-CN"><voice name="${voice}"><prosody rate="${Math.round((rate - 1) * 100)}%">${xml(text)}</prosody></voice></speak>`;
      const r = await fetch(`https://${REG}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: "POST",
        headers: { "Ocp-Apim-Subscription-Key": KEY, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "cheols-routine" },
        body: ssml,
      });
      if (!r.ok) return res.status(502).json({ error: "azure", status: r.status });
      b64 = Buffer.from(await r.arrayBuffer()).toString("base64");
      await kv(["SET", key, b64]);
    }
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    return res.status(200).send(Buffer.from(String(b64), "base64"));
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e).slice(0, 200) });
  }
}
