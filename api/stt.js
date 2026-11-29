// Cheol's Routine — 중국어 말하기 채점 (Azure Speech-to-Text + 발음 평가)
// POST /api/stt { ref: "대본 문장", wav: "base64 16kHz mono PCM wav" }
//   → { text, pron, acc, flu, comp, words:[{w, acc, err}] }
import { kvReady, isAuthed, body } from "./_lib.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!kvReady()) return res.status(503).json({ error: "storage-not-connected" });
  try {
    if (!(await isAuthed(req))) return res.status(401).json({ error: "locked" });
    if (req.method !== "POST") return res.status(405).json({ error: "method-not-allowed" });
    const KEY = process.env.AZURE_SPEECH_KEY, REG = process.env.AZURE_SPEECH_REGION || "koreacentral";
    if (!KEY) return res.status(503).json({ error: "no-key" });
    const b = body(req);
    const wav = Buffer.from(String(b.wav || ""), "base64");
    if (wav.length < 2000) return res.status(400).json({ error: "too-short" });
    if (wav.length > 3_000_000) return res.status(413).json({ error: "too-long" });
    const ref = String(b.ref || "").replace(/[（(][^)）]*[)）]/g, "").trim().slice(0, 300);
    const pa = Buffer.from(JSON.stringify({ ReferenceText: ref, GradingSystem: "HundredMark", Granularity: "Word", Dimension: "Comprehensive", EnableMiscue: true })).toString("base64");
    const r = await fetch(`https://${REG}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=zh-CN&format=detailed`, {
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": KEY, "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000", Accept: "application/json", ...(ref ? { "Pronunciation-Assessment": pa } : {}) },
      body: wav,
    });
    if (!r.ok) return res.status(502).json({ error: "azure", status: r.status });
    const j = await r.json();
    if (j.RecognitionStatus !== "Success" || !j.NBest || !j.NBest.length) return res.status(200).json({ text: "", pron: 0, acc: 0, flu: 0, comp: 0, words: [], status: j.RecognitionStatus });
    const n = j.NBest[0], p = n.PronunciationAssessment || n;
    const words = (n.Words || []).map((w) => { const q = w.PronunciationAssessment || w; return { w: w.Word, acc: Math.round(q.AccuracyScore || 0), err: q.ErrorType || "None" }; });
    return res.status(200).json({ text: n.Display || j.DisplayText || "", pron: Math.round(p.PronScore || 0), acc: Math.round(p.AccuracyScore || 0), flu: Math.round(p.FluencyScore || 0), comp: Math.round(p.CompletenessScore || 0), words });
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e).slice(0, 200) });
  }
}
