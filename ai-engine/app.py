"""
Digidoost Python AI & Multilingual Neural TTS Sidecar Microservice.

Provides:
- Trilingual Bengali (bn) / Hindi (hi) / English (en) intent classification (/analyze)
- Natural studio-grade Neural TTS via Microsoft Edge Neural Voices (/tts)
  - Bengali: bn-IN-TanishaaNeural (female) / bn-IN-BashkarNeural (male)
  - Hindi:   hi-IN-SwaraNeural (female) / hi-IN-MadhurNeural (male)
  - English: en-IN-NeerjaNeural (female) / en-IN-PrabhatNeural (male)
"""

from __future__ import annotations

import asyncio
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List

try:
    import edge_tts  # type: ignore
    HAS_EDGE_TTS = True
except Exception:
    edge_tts = None
    HAS_EDGE_TTS = False

VOICE_MAP: Dict[str, Dict[str, str]] = {
    "bn": {"female": "bn-IN-TanishaaNeural", "male": "bn-IN-BashkarNeural"},
    "hi": {"female": "hi-IN-SwaraNeural", "male": "hi-IN-MadhurNeural"},
    "en": {"female": "en-IN-NeerjaNeural", "male": "en-IN-PrabhatNeural"},
}


def detect_script_language(text: str, fallback: str = "bn") -> str:
    if re.search(r"[\u0980-\u09FF]", text):
        return "bn"
    if re.search(r"[\u0900-\u097F]", text):
        return "hi"
    if re.search(r"[A-Za-z]", text):
        return "en"
    return fallback if fallback in ("bn", "hi", "en") else "bn"


def clean_text_for_tts(text: str) -> str:
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    cleaned = re.sub(r"https?://\S+", " ", cleaned)
    cleaned = re.sub(r"[*#`_~>|•]+", " ", cleaned)
    cleaned = re.sub(r"[\U00010000-\U0010ffff]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:950]


async def _synthesize_edge_tts(text: str, voice_name: str, rate_pct: str) -> bytes:
    comm = edge_tts.Communicate(text=text, voice=voice_name, rate=rate_pct)
    chunks: List[bytes] = []
    async for chunk in comm.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            chunks.append(chunk["data"])
    return b"".join(chunks)


def synthesize_neural_speech(text: str, lang: str | None = None, gender: str = "female", rate: float = 1.0) -> tuple[bytes, str]:
    if not HAS_EDGE_TTS:
        raise RuntimeError("edge-tts is not installed")

    cleaned = clean_text_for_tts(text)
    if not cleaned:
        raise ValueError("Empty text for TTS")

    resolved_lang = (lang or "").lower()[:2]
    if resolved_lang not in ("bn", "hi", "en"):
        resolved_lang = detect_script_language(cleaned, "bn")
    # If caller passed en/hi but text is actually Bengali script, always pick Bengali voice so it's crystal clear!
    script_lang = detect_script_language(cleaned, resolved_lang)
    if script_lang in ("bn", "hi"):
        resolved_lang = script_lang

    g_key = "male" if str(gender).lower() == "male" else "female"
    voice_name = VOICE_MAP.get(resolved_lang, VOICE_MAP["en"])[g_key]

    try:
        r_num = float(rate)
    except Exception:
        r_num = 1.0
    r_num = max(0.7, min(1.35, r_num))
    delta = int(round((r_num - 1.0) * 100))
    rate_str = f"+{delta}%" if delta >= 0 else f"{delta}%"

    audio = asyncio.run(_synthesize_edge_tts(cleaned, voice_name, rate_str))
    if not audio:
        raise RuntimeError("No audio synthesized")
    return audio, voice_name


def classify_companion_intent(
    text: str,
    assistant_name: str = "দিগিদোস্ত",
    contacts: List[Dict[str, Any]] | None = None,
    locale: str = "bn",
) -> Dict[str, Any]:
    raw = text.strip()
    lower = raw.lower()
    contacts = contacts or []
    lang = detect_script_language(raw, locale)

    if re.search(
        r"(কেমন\s+আছ|কি\s+খবর|হ্যালো|হাই|নমস্কার|আরে\s+দোস্ত|नमस्ते|कैसे\s+हो|क्या\s+हाल|हेलो|\bhello\b|\bhi\b|\bhey\b|\bhow are you\b)",
        lower,
    ):
        if lang == "en":
            reply = (
                f"### Hey friend, I'm doing great!\n"
                f"Tell me ({assistant_name}) how I can help you right now:\n\n"
                f"- Alarm: `Set an alarm at 6 AM tomorrow`\n"
                f"- WhatsApp: `Message a friend on WhatsApp saying see you tomorrow`\n"
                f"- Translate: `Translate good morning to Bengali`\n"
                f"- Finance: `Spent 50 on groceries today`"
            )
        elif lang == "hi":
            reply = (
                f"### नमस्ते दोस्त! मैं बिल्कुल बढ़िया हूँ!\n"
                f"बताइए आज मैं ({assistant_name}) आपकी क्या मदद कर सकता हूँ?\n\n"
                f"- अलार्म: `सुबह 6 बजे अलार्म लगा दो`\n"
                f"- व्हाट्सएप: `दोस्त को व्हाट्सएप करो कल मिलते हैं`\n"
                f"- अनुवाद: `Translate hello to Hindi`\n"
                f"- खर्च: `आज 50 रुपये खर्च हुए चावल खरीदने में`"
            )
        else:
            reply = (
                f"### আমি খুব ভালো আছি, বন্ধু!\n"
                f"বলুন আজকের দিনে আমি ({assistant_name}) আপনার কী সাহায্য করতে পারি?\n\n"
                f"- অ্যালার্ম: `সকাল ছটায় অ্যালার্ম দিয়ে দাও`\n"
                f"- WhatsApp মেসেজ: `হোয়াটসঅ্যাপে বন্ধুকে মেসেজ করে দাও আজ আসছি`\n"
                f"- অনুবাদ: `Good morning বাংলায় ট্রান্সলেট করো`\n"
                f"- খরচ ও দেনা-পাওনা: `আজকে আমার ৫০ টাকা খরচ হয়েছে চাল কিনতে গিয়ে`"
            )
        return {"intent": "FRIEND_GREETING", "confidence": 0.96, "language": lang, "friendlyReply": reply, "extracted": {}}

    if re.search(r"(ক্লান্ত|মন\s+খারাপ|চিন্তা|ঘুম\s+পাচ্ছে|খিদে|ক্ষুধা|थक|उदास|भूख|नींद|tired|stressed|sad|hungry)", lower):
        if lang == "en":
            reply = "Take a short breather, drink a glass of water, and rest your eyes for 5 minutes."
        elif lang == "hi":
            reply = "ज़्यादा तनाव न लें — अभी थोड़ा रुकें, 1 गिलास पानी पिएं और गहरी सांस लें।"
        else:
            reply = "একটানা চাপ নেবেন না — একটু উঠে ১ গ্লাস জল খান, কিছুক্ষণ চোখ বন্ধ করে গভীর শ্বাস নিন।"
        return {"intent": "EMOTIONAL_SUPPORT", "confidence": 0.93, "language": lang, "friendlyReply": reply, "extracted": {}}

    return {
        "intent": "GENERAL_ASSIST",
        "confidence": 0.65,
        "language": lang,
        "friendlyReply": "",
        "extracted": {"knownContactsCount": len(contacts)},
    }


class AiSidecarHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send_json(self, status: int, body: Dict[str, Any]) -> None:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(
                200,
                {"status": "ok", "engine": "digidoost-python-ai", "version": "2.1.0", "tts": HAS_EDGE_TTS},
            )
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length", "0") or 0)
        raw_body = self.rfile.read(min(length, 1_000_000)).decode("utf-8", errors="ignore")
        try:
            payload = json.loads(raw_body or "{}")
        except json.JSONDecodeError:
            self._send_json(400, {"error": "Invalid JSON"})
            return

        if self.path == "/tts":
            try:
                audio, voice_used = synthesize_neural_speech(
                    text=str(payload.get("text", "")),
                    lang=payload.get("lang"),
                    gender=str(payload.get("gender", "female")),
                    rate=float(payload.get("rate", 1.0) or 1.0),
                )
                self.send_response(200)
                self.send_header("Content-Type", "audio/mpeg")
                self.send_header("X-Neural-Voice", voice_used)
                self.send_header("Content-Length", str(len(audio)))
                self.end_headers()
                self.wfile.write(audio)
            except Exception as exc:
                self._send_json(500, {"error": str(exc)[:200]})
            return

        if self.path == "/analyze":
            result = classify_companion_intent(
                text=str(payload.get("text", "")),
                assistant_name=str(payload.get("assistantName", "দিগিদোস্ত")),
                contacts=payload.get("contacts") if isinstance(payload.get("contacts"), list) else [],
                locale=str(payload.get("locale", "bn")),
            )
            self._send_json(200, result)
            return

        self._send_json(404, {"error": "Not found"})


def main() -> None:
    port = int(os.environ.get("PYTHON_AI_PORT", "8001"))
    host = os.environ.get("PYTHON_AI_HOST", "127.0.0.1")
    server = ThreadingHTTPServer((host, port), AiSidecarHandler)
    print(f"Digidoost Python AI & Neural TTS Engine listening on http://{host}:{port} (tts={HAS_EDGE_TTS})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
