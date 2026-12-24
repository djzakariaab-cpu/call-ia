"""Thin client for ElevenLabs Conversational AI.

With the native Twilio integration, ElevenLabs runs the entire call -- speech
recognition, the LLM, the knowledge base, text-to-speech and the telephony
bridge all live inside the agent. This service therefore only needs to:

* read the agent's configuration (for the /agent-info endpoint),
* resolve which imported phone number to call from, and
* trigger outbound calls.
"""

import json
import logging
import os
import time

import requests

from config import (
    ELEVENLABS_API_KEY,
    ELEVENLABS_AGENT_ID,
    ELEVENLABS_AGENT_PHONE_NUMBER_ID,
    TWILIO_PHONE_NUMBER,
)

logger = logging.getLogger(__name__)

# Network timeout (connect, read) for ElevenLabs HTTP calls.
_TIMEOUT = (5, 30)

# ElevenLabs retires ALL Default ("premade") voices on 2026-12-31. This is the
# official successor for each (help-center "What are Default voices?", Dec 2026).
# Not a strict 1-to-1 match: tone may differ, so preview before switching.
VOICE_RETIREMENT_DATE = "2026-12-31"
RETIRED_VOICE_REPLACEMENTS = {
    "CwhRBWXzGAHq8TQ4Fs17": ("gOupLcAkjEnguROwi4oS", "Darian - Warm Grounded Storyteller"),   # Roger
    "EXAVITQu4vr4xnSDxMaL": ("OZ0L6eISlOejga3XjDFt", "Talia - Warm Soft Guide"),              # Sarah
    "FGY2WhTYpPnrIDTdsKH5": ("WQP7cQUF5aAS6Axh5yaa", "Elara - Crisp Pro Narrator"),           # Laura
    "IKne3meq5aSn9XLyUdCD": ("jSuBIjxMKhqIfb0wCK1F", "Baxter - Dry Calm Aussie"),             # Charlie
    "JBFqnCBsd6RMkjVDRZzb": ("6WwXjDDEMyNmFG95zycZ", "Eldrin - Crisp British Baritone"),      # George
    "N2lVS1w4EtoT3dr4eOWO": ("5OSluWlAJntR1KG2pWaB", "Callum - Husky Trickster"),             # Callum (the docs' fs2Oqx… id 404s)
    "SAz9YHcvj6GT2YYXdXww": ("dvbL7qkNGZY1IqPGZAjM", "Elowen - Upbeat Modern Narrator"),      # River
    "SOYHLrjzK2X1ezoPC6cr": ("10NkTYmU7tSz3Kkl3Lex", "Kaelen - Amateur Warrior"),             # Harry
    "TX3LPaxmHKxFdv7VOQHJ": ("ktkP7Nsj67dw2zcplQYt", "Lawrence - Bright and Informative"),    # Liam
    "Xb7hH8MSUJpSbSDYk0k2": ("BFd5oBc2DDna33pSi4Gf", "Alicia - Polished Global Anchor"),      # Alice
    "XrExE9yKIg1WjnnlVkGX": ("QtY3JBOUKEB5xzrRfOKc", "Maisie - Friendly Casual Neighbor"),    # Matilda
    "bIHbv24MWmeRgasZH58o": ("7QN34D2r3hCNwbOYIeK0", "Warren - Effortless and Cool"),         # Will
    "cgSgspJ2msm6clMCkdW9": ("g7LVvkPWALzPxOQbF6OE", "Jade - Upbeat and Natural"),            # Jessica
    "cjVigY5qzO86Huf0OWal": ("l7kNoIfnJKPg7779LI2t", "Eddie - Natural and Helpful"),          # Eric
    "iP95p4xoKVk53GoZ742B": ("AaOhDHYJ1XLZk74lXhdE", "Caleb - Trusted Guide"),                # Chris
    "nPczCjzI2devNBz1zQrb": ("8dEUmyPMdDdK91vboYih", "Sawyer - Midnight Storyteller"),        # Brian
    "onwK4e9ZLuTAKqWW03F9": ("fnYMz3F5gMEDGMWcH1ex", "Finley - Articulate Anchor"),           # Daniel
    "pFZP5JQG7iQjIQuC4Bku": ("22N9cF8z0o7y23njdyaY", "Florence - Atmospheric Storyteller"),   # Lily
    "pqHfZKP75CvOlQylNhV4": ("FrS6cKLB1wg4WYgPa9GW", "Wyatt - Seasoned Mentor"),              # Bill
}

# Current Voice Library voices offered in the Studio + AI builder. Library voices
# are usable by voice_id directly (TTS + agents) WITHOUT adding them to the
# account, so they cost no voice slot. (language, accent or None) per query.
# (language, accent or None, how many). Regional
# accents get their own query so each market finds local voices.
_LIBRARY_QUERIES = [
    ("en", None, 20), ("fr", None, 20), ("fr", "quebec", 24), ("es", None, 12),
    ("de", None, 6), ("it", None, 6), ("pt", None, 6), ("ar", None, 8),
]
_LIBRARY_TTL = 6 * 3600
# How long to cache the agent config / resolved phone number id.
_AGENT_CONFIG_TTL = 300

# TTS models the ElevenLabs agents platform accepts, newest first. Kept as a
# single source of truth: the studio dropdown and the fine-tune path both read
# it, so adding a model here is the only edit needed.
SUPPORTED_TTS_MODELS = [
    {
        "id": "eleven_v4_turbo",
        "en": "Eleven v4 Turbo — most emotive, low latency (recommended)",
        "fr": "Eleven v4 Turbo — le plus expressif, faible latence (recommandé)",
    },
    {
        "id": "eleven_v4",
        "en": "Eleven v4 — most emotive, full quality (2× cost)",
        "fr": "Eleven v4 — le plus expressif, qualité maximale (coût ×2)",
    },
    {
        "id": "eleven_v3_conversational",
        "en": "Eleven v3 Conversational — natural & expressive",
        "fr": "Eleven v3 Conversational — naturelle et expressive",
    },
    {
        "id": "eleven_multilingual_v2",
        "en": "High quality — neutral delivery",
        "fr": "Haute qualité — ton neutre",
    },
    {"id": "eleven_turbo_v2_5", "en": "Balanced", "fr": "Équilibré"},
    {
        "id": "eleven_flash_v2_5",
        "en": "Fastest — lowest latency",
        "fr": "Le plus rapide — latence minimale",
    },
]
# v3/v4 families: these drive expressive mode (audio tags) and let ElevenLabs
# pick the streaming latency itself (verified 2026-12-14: ElevenLabs stores
# expressive_mode=True + optimize_streaming_latency=3 on v4 too).
_V3_TTS_MODELS = {
    "eleven_v3_conversational",
    "eleven_v3",
    "eleven_v4",
    "eleven_v4_turbo",
}
# v4 Turbo: same 0.5 character_cost_multiplier as v3 Conversational, 90+ langs.
DEFAULT_TTS_MODEL = "eleven_v4_turbo"
DEFAULT_LLM = "gemini-3.8-flash"


class ElevenLabsService:
    """Client for the ElevenLabs Conversational AI REST API."""

    def __init__(self):
        self.api_key = ELEVENLABS_API_KEY
        self.agent_id = ELEVENLABS_AGENT_ID
        self.base_url = "https://api.elevenlabs.io/v1"
        self.headers = {"Accept": "application/json", "xi-api-key": self.api_key}

        self._phone_number_id = ELEVENLABS_AGENT_PHONE_NUMBER_ID
        self._agent_config = None
        self._agent_config_at = 0.0
        self._agents_detailed = None
        self._agents_detailed_at = 0.0
        self._library_voices = None
        self._library_voices_at = 0.0

    # -- Agent configuration ---------------------------------------------------

    def get_agent_config(self, force_refresh: bool = False) -> dict | None:
        """Return a trimmed view of the agent's configuration (cached)."""
        now = time.time()
        if (
            not force_refresh
            and self._agent_config is not None
            and now - self._agent_config_at < _AGENT_CONFIG_TTL
        ):
            return self._agent_config

        try:
            url = f"{self.base_url}/convai/agents/{self.agent_id}"
            response = requests.get(url, headers=self.headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("Agent info error %s: %s", response.status_code, response.text)
                return self._agent_config  # serve stale config if we have it

            info = response.json()
            conv = info.get("conversation_config", {}) or {}
            agent = conv.get("agent", {}) or {}
            tts = conv.get("tts", {}) or {}

            config = {
                "agent_id": info.get("agent_id"),
                "name": info.get("name", "AI Assistant"),
                "language": agent.get("language", "fr"),
                "first_message": agent.get("first_message"),
                "voice_id": tts.get("voice_id"),
                "model_id": tts.get("model_id"),
            }

            self._agent_config = config
            self._agent_config_at = now
            logger.info("Loaded agent configuration for %s", config.get("name"))
            return config
        except Exception:
            logger.exception("Exception while getting agent info")
            return self._agent_config

    def list_agents(self) -> list[dict]:
        """List the ElevenLabs Conversational AI agents on the account."""
        try:
            url = f"{self.base_url}/convai/agents"
            response = requests.get(url, headers=self.headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("List agents error %s: %s", response.status_code, response.text)
                return []
            data = response.json()
            agents = data.get("agents", []) if isinstance(data, dict) else data
            return [
                {"agent_id": a.get("agent_id"), "name": (a.get("name") or "").strip()}
                for a in agents
            ]
        except Exception:
            logger.exception("Exception while listing agents")
            return []

    # -- Agent management (create / fine-tune / delete) -------------------------

    # LLMs the agent studio offers (curated; every id verified against the live
    # ElevenLabs agents enum and smoke-tested with a French agent test run —
    # last refresh 2026-12-14). Gemini 4 (argon/neon/hydrogen) deliberately
    # omitted: 2-5s first-token latency and fallback to 3.5 Flash in tests.
    # claude-fable-5 / gpt-6.3-astra are "only available in Flows" (400).
    # Legacy entries stay at the bottom so agents created on an older default
    # keep round-tripping through the studio instead of being silently reset.
    SUPPORTED_LLMS = [
        {"id": "gemini-3.8-flash", "label": "Gemini 3.8 Flash — fast & smart (default)"},
        {"id": "claude-haiku-5-5", "label": "Claude Haiku 5.5 — fastest replies"},
        {"id": "claude-sonnet-5-5", "label": "Claude Sonnet 5.5 — most natural"},
        {"id": "claude-opus-5-5", "label": "Claude Opus 5.5 — most capable"},
        {"id": "gpt-6.2-sol", "label": "GPT-6.2 Sol — strong all-rounder"},
        {"id": "gpt-6.1-terra", "label": "GPT-6.1 Terra — balanced"},
        {"id": "gpt-6-luna", "label": "GPT-6 Luna — quick & cheap"},
        {"id": "gemini-3.5-flash-lite", "label": "Gemini 3.5 Flash Lite — cheapest"},
        # --- legacy (kept so existing agents keep their setting) ---
        {"id": "gemini-3.7-flash", "label": "Gemini 3.7 Flash (legacy)"},
        {"id": "claude-sonnet-5", "label": "Claude Sonnet 5 (legacy)"},
        {"id": "claude-haiku-4-5", "label": "Claude Haiku 4.5 (legacy)"},
        {"id": "claude-opus-4-8", "label": "Claude Opus 4.8 (legacy)"},
        {"id": "gpt-5.5", "label": "GPT-5.5 (legacy)"},
        {"id": "gpt-5.4-mini", "label": "GPT-5.4 mini (legacy)"},
        {"id": "claude-sonnet-4-5", "label": "Claude Sonnet 4.5 (legacy)"},
        {"id": "claude-sonnet-4", "label": "Claude Sonnet 4 (legacy)"},
        {"id": "gemini-2.5-flash", "label": "Gemini 2.5 Flash (legacy)"},
        {"id": "gemini-2.0-flash", "label": "Gemini 2.0 Flash (legacy)"},
        {"id": "gpt-4.1", "label": "GPT-4.1 (legacy)"},
        {"id": "gpt-4o", "label": "GPT-4o (legacy)"},
    ]

    def list_agents_detailed(self, max_agents: int = 24) -> list[dict]:
        """Agents enriched with language / LLM / voice name (cached 60s).

        One config fetch per agent + one voices fetch — fine for the handful
        of agents an account has; the cache absorbs page reloads.
        """
        now = time.time()
        if self._agents_detailed is not None and now - self._agents_detailed_at < 60:
            return self._agents_detailed

        agents = self.list_agents()
        voice_map = {v["voice_id"]: v for v in self.list_voices()}
        voices = {vid: v["name"] for vid, v in voice_map.items()}
        detailed = []
        for a in agents[:max_agents]:
            full = self.get_agent_full(a["agent_id"]) or {}
            detailed.append(
                {
                    **a,
                    "is_default": a["agent_id"] == self.agent_id,
                    "language": full.get("language"),
                    "llm": full.get("llm"),
                    "voice_id": full.get("voice_id"),
                    "voice_name": voices.get(full.get("voice_id")),
                    # "retiring" (Default voice, gone after VOICE_RETIREMENT_DATE),
                    # "disabled" (calls fail now) or None.
                    "voice_status": (
                        "disabled" if (voice_map.get(full.get("voice_id")) or {}).get("disabled")
                        else "retiring" if (voice_map.get(full.get("voice_id")) or {}).get("retiring")
                        else None
                    ),
                    "first_message": (full.get("first_message") or "")[:120],
                }
            )
        self._agents_detailed = detailed
        self._agents_detailed_at = now
        return detailed

    def invalidate_agent_caches(self) -> None:
        self._agent_config = None
        self._agents_detailed = None

    @staticmethod
    def _norm_labels(labels: dict) -> dict:
        """Lower-case label values and map ElevenLabs' long language names."""
        out = {k: str(v).strip().lower() for k, v in (labels or {}).items() if v}
        lang = out.get("language", "")
        long_names = {"french": "fr", "english": "en", "spanish": "es", "german": "de",
                      "italian": "it", "portuguese": "pt", "arabic": "ar"}
        if lang in long_names:
            out["language"] = long_names[lang]
        if out.get("accent") in ("quebecois", "québécois", "french canadian"):
            out["accent"] = "quebec"
        return out

    def _account_voices(self) -> list[dict]:
        """Every voice on the account (v2 endpoint, paginated), flagged with
        `retiring` (Default voice gone after VOICE_RETIREMENT_DATE, plus its
        official `replacement_id`) and `disabled` (owner disabled it: TTS 403s)."""
        voices, token = [], None
        for _ in range(10):
            params = {"page_size": 100}
            if token:
                params["next_page_token"] = token
            r = requests.get("https://api.elevenlabs.io/v2/voices",
                             headers=self.headers, params=params, timeout=_TIMEOUT)
            if r.status_code != 200:
                logger.error("List voices error %s: %s", r.status_code, r.text[:300])
                break
            j = r.json()
            voices.extend(j.get("voices") or [])
            token = j.get("next_page_token")
            if not j.get("has_more") or not token:
                break

        out = []
        for v in voices:
            category = v.get("category")
            sharing_status = ((v.get("sharing") or {}).get("status") or "")
            repl = RETIRED_VOICE_REPLACEMENTS.get(v.get("voice_id"))
            item = {
                "voice_id": v.get("voice_id"),
                "name": v.get("name"),
                "category": category,
                "labels": self._norm_labels(v.get("labels")),
                "preview_url": v.get("preview_url"),
                "source": "account",
                "v4_ready": "eleven_v4" in (v.get("high_quality_base_model_ids") or []),
                "retiring": category == "premade",
                "disabled": "disabled" in sharing_status,
            }
            if item["retiring"]:
                item["retires_on"] = VOICE_RETIREMENT_DATE
                if repl:
                    item["replacement_id"], item["replacement_name"] = repl
            out.append(item)
        return out

    def _shared_voice_query(self, params: dict) -> list[dict]:
        try:
            r = requests.get(f"{self.base_url}/shared-voices", headers=self.headers,
                             params=params, timeout=_TIMEOUT)
            if r.status_code != 200:
                logger.warning("Shared voices %s → %s %s", params, r.status_code, r.text[:200])
                return []
            return r.json().get("voices") or []
        except Exception:
            logger.exception("Shared voices query failed %s", params)
            return []

    def _library_voice_item(self, v: dict) -> dict:
        labels = self._norm_labels({
            k: v.get(k) for k in ("language", "accent", "gender", "age", "descriptive", "use_case")
        })
        return {
            "voice_id": v.get("voice_id"),
            "name": v.get("name"),
            "category": "library",
            "labels": labels,
            "preview_url": v.get("preview_url"),
            "source": "library",
            "v4_ready": True,
            "retiring": False,
            "disabled": False,
        }

    def library_voices(self, force_refresh: bool = False) -> list[dict]:
        """Curated current Voice Library voices (cached 6h): the trending
        conversational voices per supported language, plus every official
        successor of the retiring Default voices."""
        now = time.time()
        if (not force_refresh and self._library_voices is not None
                and now - self._library_voices_at < _LIBRARY_TTL):
            return self._library_voices

        from concurrent.futures import ThreadPoolExecutor

        queries = []
        for lang, accent, count in _LIBRARY_QUERIES:
            q = {"page_size": count, "language": lang,
                 "use_cases": "conversational", "sort": "trending"}
            if accent:
                q["accent"] = accent
            queries.append(q)
        # Successors: search by full AND first name, keep the hit whose id (or
        # whitespace-normalized name) matches — library names drift ("Finley -  Articulate").
        def _nm(name):
            return " ".join((name or "").lower().split())

        wanted = {vid: name for vid, name in RETIRED_VOICE_REPLACEMENTS.values()}
        wanted_names = {_nm(name) for name in wanted.values()}
        for name in wanted.values():
            queries.append({"page_size": 5, "search": name})
            queries.append({"page_size": 20, "search": name.split(" - ")[0]})

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(self._shared_voice_query, queries))

        by_id = {}  # insertion-ordered: language picks first, then successors
        n_lang = len(_LIBRARY_QUERIES)
        for i, batch in enumerate(results):
            for v in batch:
                vid = v.get("voice_id")
                if not vid or v.get("add_blocked_reason"):
                    continue
                is_successor = vid in wanted or _nm(v.get("name")) in wanted_names
                if i >= n_lang and not is_successor:
                    continue  # name search hit something other than the successor
                item = by_id.get(vid) or self._library_voice_item(v)
                if is_successor:
                    item["replaces_default"] = True
                by_id[vid] = item
        out = list(by_id.values())

        if out:  # keep the last good list if the library is unreachable
            self._library_voices, self._library_voices_at = out, now
        return self._library_voices or []

    def list_voices(self, include_unusable: bool = True) -> list[dict]:
        """Voices for the Studio picker + AI builder: the account's voices
        (flagged retiring/disabled) followed by current library voices.

        include_unusable=False drops retiring + disabled voices (what the AI
        builder may pick from). Never raises; returns [] on total failure."""
        try:
            account = self._account_voices()
        except Exception:
            logger.exception("Exception while listing account voices")
            account = []
        try:
            library = self.library_voices()
        except Exception:
            logger.exception("Exception while listing library voices")
            library = []
        successor_ids = {vid for vid, _ in RETIRED_VOICE_REPLACEMENTS.values()} | {
            v["voice_id"] for v in library if v.get("replaces_default")
        }
        for v in account:  # a successor already copied onto the account keeps the flag
            if v["voice_id"] in successor_ids:
                v["replaces_default"] = True
        ids = {v["voice_id"] for v in account}
        voices = account + [v for v in library if v["voice_id"] not in ids]
        if not include_unusable:
            voices = [v for v in voices if not v.get("retiring") and not v.get("disabled")]
        return voices

    # -- Voice cloning (Instant Voice Cloning) --------------------------------

    def clone_voice(self, name: str, files: list, description: str | None = None) -> dict:
        """Create a custom voice from audio samples (Instant Voice Cloning).

        ``files`` is a list of (filename, bytes, content_type) tuples — 1-3 min of
        clean, single-speaker audio. Returns {success, voice_id} or {success:False,
        error}. Multipart upload, so don't set Content-Type (requests adds it).
        """
        try:
            url = f"{self.base_url}/voices/add"
            multipart = [("files", (fn, content, ct)) for fn, content, ct in files]
            data = {"name": name}
            if description:
                data["description"] = description
            # Strip background noise for cleaner clones from phone-quality audio.
            data["remove_background_noise"] = "true"
            response = requests.post(
                url, headers=self.headers, data=data, files=multipart, timeout=(5, 180)
            )
            if response.status_code not in (200, 201):
                logger.error("Clone voice error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            voice_id = response.json().get("voice_id")
            logger.info("Cloned voice %s (%s)", voice_id, name)
            return {"success": True, "voice_id": voice_id}
        except Exception as exc:
            logger.exception("Exception while cloning voice")
            return {"success": False, "error": str(exc)}

    def delete_voice(self, voice_id: str) -> dict:
        try:
            url = f"{self.base_url}/voices/{voice_id}"
            response = requests.delete(url, headers=self.headers, timeout=_TIMEOUT)
            if response.status_code not in (200, 204):
                logger.error("Delete voice error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            logger.info("Deleted voice %s", voice_id)
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while deleting voice")
            return {"success": False, "error": str(exc)}

    @staticmethod
    def _build_agent_payload(fields: dict) -> dict:
        """Map the studio's flat form fields onto conversation_config."""
        payload: dict = {}
        if fields.get("name") is not None:
            payload["name"] = fields["name"]

        agent_cfg: dict = {}
        if fields.get("language") is not None:
            agent_cfg["language"] = fields["language"]
        if fields.get("first_message") is not None:
            agent_cfg["first_message"] = fields["first_message"]
        prompt_cfg: dict = {}
        if fields.get("system_prompt") is not None:
            prompt_cfg["prompt"] = fields["system_prompt"]
        if fields.get("llm") is not None:
            prompt_cfg["llm"] = fields["llm"]
        if fields.get("temperature") is not None:
            prompt_cfg["temperature"] = float(fields["temperature"])
        if prompt_cfg:
            agent_cfg["prompt"] = prompt_cfg

        tts_cfg: dict = {}
        if fields.get("voice_id") is not None:
            tts_cfg["voice_id"] = fields["voice_id"]
        # TTS model = the biggest lever on naturalness. Default to
        # eleven_v3_conversational: the realtime v3 model (~280ms), more
        # expressive than multilingual_v2 on French *and* half the character
        # cost, so it beats the old default on quality, latency and price.
        if fields.get("voice_id") is not None or fields.get("model_id") is not None:
            model_id = fields.get("model_id") or DEFAULT_TTS_MODEL
            tts_cfg["model_id"] = model_id
            # Set expressive_mode both ways so switching a model back off v3
            # doesn't leave the flag stuck on (only v3 models support it).
            is_v3 = model_id in _V3_TTS_MODELS
            tts_cfg["expressive_mode"] = is_v3
            if not is_v3:
                # No latency truncation on the quality model; flash stays snappy.
                # For v3 we leave optimize_streaming_latency to ElevenLabs.
                tts_cfg["optimize_streaming_latency"] = 0 if model_id == "eleven_multilingual_v2" else 2
        for key in ("stability", "similarity_boost", "speed"):
            if fields.get(key) is not None:
                tts_cfg[key] = float(fields[key])

        conversation_cfg: dict = {}
        if fields.get("max_duration_secs") is not None:
            conversation_cfg["max_duration_seconds"] = int(fields["max_duration_secs"])

        config: dict = {}
        if agent_cfg:
            config["agent"] = agent_cfg
        if tts_cfg:
            config["tts"] = tts_cfg
        if conversation_cfg:
            config["conversation"] = conversation_cfg
        if config:
            payload["conversation_config"] = config
        return payload

    def get_agent_full(self, agent_id: str) -> dict | None:
        """Full agent config mapped to the studio's flat form fields."""
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            response = requests.get(url, headers=self.headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("Get agent error %s: %s", response.status_code, response.text)
                return None
            info = response.json()
            conv = info.get("conversation_config", {}) or {}
            agent = conv.get("agent", {}) or {}
            prompt = agent.get("prompt", {}) or {}
            tts = conv.get("tts", {}) or {}
            conversation = conv.get("conversation", {}) or {}
            return {
                "agent_id": info.get("agent_id"),
                "name": info.get("name"),
                "language": agent.get("language"),
                "first_message": agent.get("first_message"),
                "system_prompt": prompt.get("prompt"),
                "llm": prompt.get("llm"),
                "temperature": prompt.get("temperature"),
                "voice_id": tts.get("voice_id"),
                "model_id": tts.get("model_id"),
                "stability": tts.get("stability"),
                "similarity_boost": tts.get("similarity_boost"),
                "speed": tts.get("speed"),
                "max_duration_secs": conversation.get("max_duration_seconds"),
                "is_default": info.get("agent_id") == self.agent_id,
            }
        except Exception:
            logger.exception("Exception while getting full agent config")
            return None

    def create_agent_remote(self, fields: dict) -> dict:
        """Create a brand-new Conversational AI agent. Returns {success, agent_id|error}."""
        payload = self._build_agent_payload(fields)
        try:
            url = f"{self.base_url}/convai/agents/create"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.post(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("Create agent error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            agent_id = response.json().get("agent_id")
            self.invalidate_agent_caches()
            logger.info("Created ElevenLabs agent %s (%s)", agent_id, fields.get("name"))
            return {"success": True, "agent_id": agent_id}
        except Exception as exc:
            logger.exception("Exception while creating agent")
            return {"success": False, "error": str(exc)}

    def update_agent_remote(self, agent_id: str, fields: dict) -> dict:
        """Fine-tune an existing agent (PATCH merges the provided config)."""
        payload = self._build_agent_payload(fields)
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("Update agent error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            logger.info("Updated ElevenLabs agent %s", agent_id)
            return {"success": True, "agent_id": agent_id}
        except Exception as exc:
            logger.exception("Exception while updating agent")
            return {"success": False, "error": str(exc)}

    def delete_agent_remote(self, agent_id: str) -> dict:
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            response = requests.delete(url, headers=self.headers, timeout=_TIMEOUT)
            if response.status_code not in (200, 204):
                logger.error("Delete agent error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            logger.info("Deleted ElevenLabs agent %s", agent_id)
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while deleting agent")
            return {"success": False, "error": str(exc)}

    # -- Knowledge base --------------------------------------------------------

    def _get_agent_raw(self, agent_id: str) -> dict | None:
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            response = requests.get(url, headers=self.headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                return None
            return response.json()
        except Exception:
            logger.exception("Exception while reading raw agent config")
            return None

    @staticmethod
    def _agent_kb_list(raw: dict) -> list[dict]:
        prompt = (
            ((raw.get("conversation_config") or {}).get("agent") or {}).get("prompt") or {}
        )
        return list(prompt.get("knowledge_base") or [])

    def get_agent_knowledge_base(self, agent_id: str) -> list[dict]:
        """Documents currently attached to an agent."""
        raw = self._get_agent_raw(agent_id)
        if not raw:
            return []
        return [
            {
                "id": d.get("id"),
                "name": d.get("name"),
                "type": d.get("type"),
                "usage_mode": d.get("usage_mode"),
            }
            for d in self._agent_kb_list(raw)
        ]

    def _set_agent_knowledge_base(self, agent_id: str, kb_list: list[dict]) -> dict:
        """PATCH only the knowledge_base array (deep-merges; keeps prompt/llm)."""
        payload = {
            "conversation_config": {"agent": {"prompt": {"knowledge_base": kb_list}}}
        }
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("KB attach error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while updating agent knowledge base")
            return {"success": False, "error": str(exc)}

    # -- Data collection (post-call structured extraction) --------------------

    def set_agent_data_collection(self, agent_id: str, schema: dict) -> dict:
        """Set the agent's post-call data-collection fields.

        `schema` is {field_id: {"type": ..., "description": ...}}. ElevenLabs
        runs an LLM after each call and returns the extracted values in
        `analysis.data_collection_results`. PATCH deep-merges, so this only
        touches platform_settings.data_collection.
        """
        payload = {"platform_settings": {"data_collection": schema}}
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error(
                    "Data-collection update error %s: %s",
                    response.status_code, response.text,
                )
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            logger.info("Set data-collection schema on agent %s", agent_id)
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while setting agent data collection")
            return {"success": False, "error": str(exc)}

    # -- Live human transfer (transfer_to_number system tool) -----------------

    def set_agent_transfer_number(
        self,
        agent_id: str,
        phone_number: str,
        condition: str,
        transfer_type: str = "conference",
        description: str = "Transfère l'appel en cours vers un conseiller humain.",
    ) -> dict:
        """Enable warm transfer of the live call to a human at `phone_number`.

        `transfer_type` "conference" is a warm transfer (default). Pass an empty
        `phone_number` to disable the tool. PATCH deep-merges, so only
        built_in_tools.transfer_to_number is touched.
        """
        if phone_number:
            tool = {
                "type": "system",
                "name": "transfer_to_number",
                "description": description,
                "response_timeout_secs": 20,
                "params": {
                    "system_tool_type": "transfer_to_number",
                    "transfers": [
                        {
                            "transfer_destination": {
                                "type": "phone",
                                "phone_number": phone_number,
                            },
                            "condition": condition,
                            "transfer_type": transfer_type,
                        }
                    ],
                },
            }
        else:
            tool = None  # disable

        payload = {
            "conversation_config": {
                "agent": {"prompt": {"built_in_tools": {"transfer_to_number": tool}}}
            }
        }
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error(
                    "Transfer-number update error %s: %s",
                    response.status_code, response.text,
                )
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            logger.info("Set transfer_to_number=%s on agent %s", phone_number, agent_id)
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while setting agent transfer number")
            return {"success": False, "error": str(exc)}

    # -- Auto hang-up (end_call system tool) ----------------------------------

    def set_agent_end_call(
        self,
        agent_id: str,
        enabled: bool = True,
        description: str = (
            "Raccroche poliment l'appel quand la conversation est réellement "
            "terminée : après les salutations finales / un au revoir, un refus "
            "clair du client, un répondeur, ou une fois le prochain pas confirmé."
        ),
    ) -> dict:
        """Enable (or disable) the end_call system tool so the agent can hang up
        on its own once the conversation is over.

        Without this tool the agent keeps the line open after the person has
        said goodbye. Pass ``enabled=False`` to remove it. PATCH deep-merges, so
        only built_in_tools.end_call is touched.
        """
        if enabled:
            tool = {
                "type": "system",
                "name": "end_call",
                "description": description,
                "params": {"system_tool_type": "end_call"},
            }
        else:
            tool = None  # disable

        payload = {
            "conversation_config": {
                "agent": {"prompt": {"built_in_tools": {"end_call": tool}}}
            }
        }
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error(
                    "End-call update error %s: %s", response.status_code, response.text
                )
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            logger.info("Set end_call=%s on agent %s", enabled, agent_id)
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while setting agent end_call tool")
            return {"success": False, "error": str(exc)}

    # -- Built-in system tools (generic helper) -------------------------------

    def _patch_built_in_tool(self, agent_id: str, name: str, tool: dict | None) -> dict:
        """PATCH a single built_in_tools.<name> entry (deep-merge). tool=None disables."""
        payload = {
            "conversation_config": {
                "agent": {"prompt": {"built_in_tools": {name: tool}}}
            }
        }
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error(
                    "Built-in tool '%s' update error %s: %s",
                    name, response.status_code, response.text,
                )
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            logger.info("Set built_in_tool %s (enabled=%s) on agent %s",
                        name, tool is not None, agent_id)
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while setting built_in_tool %s", name)
            return {"success": False, "error": str(exc)}

    # -- Voicemail detection (don't waste minutes on answering machines) ------

    def set_agent_voicemail_detection(
        self, agent_id: str, enabled: bool = True, voicemail_message: str = ""
    ) -> dict:
        """Enable the voicemail_detection system tool.

        When the agent detects an answering machine it leaves ``voicemail_message``
        (if given) then hangs up, or just hangs up when the message is empty —
        so cold-call minutes aren't burned talking to voicemail. The detection is
        also logged in the call so the lead/contact outcome stays clean.
        """
        tool = (
            {
                "type": "system",
                "name": "voicemail_detection",
                "description": "",
                "params": {
                    "system_tool_type": "voicemail_detection",
                    "voicemail_message": voicemail_message or "",
                },
            }
            if enabled
            else None
        )
        return self._patch_built_in_tool(agent_id, "voicemail_detection", tool)

    # -- Language detection (auto-switch language mid-call) -------------------

    def set_agent_language_detection(self, agent_id: str, enabled: bool = True) -> dict:
        """Enable the language_detection system tool so the agent detects the
        caller's language and switches voice/replies to match."""
        tool = (
            {
                "type": "system",
                "name": "language_detection",
                "description": "",
                "params": {"system_tool_type": "language_detection"},
            }
            if enabled
            else None
        )
        return self._patch_built_in_tool(agent_id, "language_detection", tool)

    # -- Agent-to-agent transfer (route to a specialist agent) ----------------

    def set_agent_transfer_to_agent(
        self, agent_id: str, transfers: list[dict]
    ) -> dict:
        """Enable transfer_to_agent. ``transfers`` is a list of
        {agent_id, condition} describing when to hand off to which agent.
        Pass an empty list to disable.
        """
        tool = (
            {
                "type": "system",
                "name": "transfer_to_agent",
                "description": "Transfère la conversation vers un agent spécialisé.",
                "params": {
                    "system_tool_type": "transfer_to_agent",
                    "transfers": [
                        {
                            "agent_id": t["agent_id"],
                            "condition": t.get("condition", ""),
                        }
                        for t in transfers
                        if t.get("agent_id")
                    ],
                },
            }
            if transfers
            else None
        )
        return self._patch_built_in_tool(agent_id, "transfer_to_agent", tool)

    # -- Success evaluation criteria (custom call grading) --------------------

    def set_agent_evaluation_criteria(self, agent_id: str, criteria: list[dict]) -> dict:
        """Set the agent's post-call evaluation criteria (platform_settings).

        Each criterion is {id, name, conversation_goal_prompt}; ElevenLabs grades
        every call against them (success/failure/unknown), surfaced in the
        conversation analysis. Replaces the existing list. PATCH deep-merges, so
        only platform_settings.evaluation is touched.
        """
        norm = [
            {
                "id": c["id"],
                "name": c.get("name", c["id"]),
                "type": "prompt",
                "conversation_goal_prompt": c["conversation_goal_prompt"],
                "use_knowledge_base": False,
            }
            for c in criteria
            if c.get("id") and c.get("conversation_goal_prompt")
        ]
        payload = {"platform_settings": {"evaluation": {"criteria": norm}}}
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error(
                    "Evaluation criteria update error %s: %s",
                    response.status_code, response.text,
                )
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            logger.info("Set %d evaluation criteria on agent %s", len(norm), agent_id)
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while setting agent evaluation criteria")
            return {"success": False, "error": str(exc)}

    # -- Custom server tools (live capture during the call) -------------------

    _capture_tool_id: str | None = None
    _capture_tool_at: float = 0.0
    _init_webhook_set: bool = False

    def _list_tools(self) -> list[dict]:
        try:
            url = f"{self.base_url}/convai/tools"
            response = requests.get(url, headers=self.headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("List tools error %s: %s", response.status_code, response.text)
                return []
            return response.json().get("tools", [])
        except Exception:
            logger.exception("Exception while listing tools")
            return []

    @staticmethod
    def _capture_lead_tool_config() -> dict:
        """The webhook tool definition the agent calls mid-call to save a lead."""
        from config import SERVER_URL, AGENT_TOOL_SECRET

        base = (SERVER_URL or "").rstrip("/")
        headers = {}
        if AGENT_TOOL_SECRET:
            headers["X-Agent-Tool-Secret"] = AGENT_TOOL_SECRET

        def prop(desc: str, dynamic_variable: str = "") -> dict:
            return {"type": "string", "description": desc, "dynamic_variable": dynamic_variable}

        return {
            "type": "webhook",
            "name": "capture_lead",
            "description": (
                "Enregistre les coordonnées et le besoin du client PENDANT l'appel. "
                "Appelle cet outil dès que le client donne son e-mail, demande un "
                "rappel, ou exprime un intérêt clair — n'attends pas la fin de l'appel."
            ),
            "api_schema": {
                "url": f"{base}/api/agent-tools/capture-lead",
                "method": "POST",
                "request_headers": headers,
                "request_body_schema": {
                    "type": "object",
                    "required": [],
                    "properties": {
                        "contact_name": prop("Le nom du client si connu."),
                        "client_email": prop("L'e-mail du client s'il est donné."),
                        "callback_time": prop("Quand le client veut être rappelé (ex: 'demain après-midi')."),
                        "service_interest": prop("Le ou les services qui intéressent le client, séparés par des virgules."),
                        "intent": prop("Un seul mot: interested, callback, not_interested, ou do_not_call."),
                        "budget": prop("Le budget mensuel évoqué, si mentionné."),
                        "region": prop("La ville/région/code postal du client, si mentionné."),
                        "notes": prop("Résumé court (1-2 phrases) du besoin ou des objections."),
                        # Injected by ElevenLabs (not the LLM) to link the lead to the call.
                        "conversation_id": prop("", dynamic_variable="system__conversation_id"),
                        "caller_phone": prop("", dynamic_variable="system__caller_id"),
                    },
                },
            },
        }

    def ensure_capture_lead_tool(self, force: bool = False) -> str | None:
        """Create (or find) the standalone capture_lead tool; return its id.

        Cached for the process. Requires SERVER_URL so the agent has a public URL
        to call back into. Re-creating is avoided by matching on the tool name.
        """
        from config import SERVER_URL

        now = time.time()
        if not force and self._capture_tool_id and now - self._capture_tool_at < _AGENT_CONFIG_TTL:
            return self._capture_tool_id
        if not SERVER_URL:
            logger.warning("SERVER_URL unset — cannot register capture_lead tool")
            return None

        # Reuse an existing tool with the same name if present.
        for t in self._list_tools():
            if (t.get("tool_config") or {}).get("name") == "capture_lead":
                self._capture_tool_id = t.get("id")
                self._capture_tool_at = now
                return self._capture_tool_id

        try:
            url = f"{self.base_url}/convai/tools"
            headers = {**self.headers, "Content-Type": "application/json"}
            body = {"tool_config": self._capture_lead_tool_config()}
            response = requests.post(url, json=body, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("Create capture tool error %s: %s", response.status_code, response.text)
                return None
            self._capture_tool_id = response.json().get("id")
            self._capture_tool_at = now
            logger.info("Registered capture_lead tool %s", self._capture_tool_id)
            return self._capture_tool_id
        except Exception:
            logger.exception("Exception while creating capture_lead tool")
            return None

    def set_agent_tool_ids(self, agent_id: str, tool_ids: list[str]) -> dict:
        """Attach standalone tools to an agent by id (replaces prompt.tool_ids)."""
        payload = {
            "conversation_config": {"agent": {"prompt": {"tool_ids": tool_ids}}}
        }
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("Set tool_ids error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            logger.info("Attached tools %s to agent %s", tool_ids, agent_id)
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while attaching tool_ids")
            return {"success": False, "error": str(exc)}

    def attach_capture_lead_tool(self, agent_id: str) -> dict:
        """Ensure the capture_lead tool exists and is attached to this agent
        (without dropping any tools it already has)."""
        tool_id = self.ensure_capture_lead_tool()
        if not tool_id:
            return {"success": False, "error": "capture_lead tool unavailable (set SERVER_URL)"}
        raw = self._get_agent_raw(agent_id) or {}
        prompt = ((raw.get("conversation_config") or {}).get("agent") or {}).get("prompt") or {}
        existing = list(prompt.get("tool_ids") or [])
        if tool_id in existing:
            return {"success": True}
        existing.append(tool_id)
        return self.set_agent_tool_ids(agent_id, existing)

    # -- Booking tools (AI receptionist: check availability + book) -----------

    _booking_tool_ids: list[str] | None = None
    _booking_tools_at: float = 0.0

    def _ensure_tool(self, config: dict) -> str | None:
        """Create a standalone tool, or return the id of an existing one by name."""
        name = config["name"]
        for t in self._list_tools():
            if (t.get("tool_config") or {}).get("name") == name:
                return t.get("id")
        try:
            url = f"{self.base_url}/convai/tools"
            headers = {**self.headers, "Content-Type": "application/json"}
            resp = requests.post(url, json={"tool_config": config}, headers=headers, timeout=_TIMEOUT)
            if resp.status_code != 200:
                logger.error("Create tool %s error %s: %s", name, resp.status_code, resp.text)
                return None
            return resp.json().get("id")
        except Exception:
            logger.exception("Exception creating tool %s", name)
            return None

    def _booking_tool_configs(self) -> list[dict]:
        from config import SERVER_URL, AGENT_TOOL_SECRET

        base = (SERVER_URL or "").rstrip("/")
        req_headers = {}
        if AGENT_TOOL_SECRET:
            req_headers["X-Agent-Tool-Secret"] = AGENT_TOOL_SECRET

        def prop(desc: str, dyn: str = "") -> dict:
            return {"type": "string", "description": desc, "dynamic_variable": dyn}

        def schema(props: dict, required: list) -> dict:
            return {"type": "object", "required": required, "properties": props}

        return [
            {
                "type": "webhook",
                "name": "check_availability",
                "description": (
                    "Donne les créneaux horaires libres pour un service à une date. "
                    "Appelle-le AVANT de proposer une heure au client."
                ),
                "api_schema": {
                    "url": f"{base}/api/agent-tools/check-availability",
                    "method": "POST",
                    "request_headers": req_headers,
                    "request_body_schema": schema(
                        {
                            "service": prop("Le nom du service demandé par le client."),
                            "date": prop("La date souhaitée, au format AAAA-MM-JJ."),
                            "agent_id": prop("", dyn="system__agent_id"),
                        },
                        ["service", "date"],
                    ),
                },
            },
            {
                "type": "webhook",
                "name": "book_appointment",
                "description": (
                    "Réserve un rendez-vous à un créneau libre. Confirme la date et "
                    "l'heure avec le client avant d'appeler cet outil."
                ),
                "api_schema": {
                    "url": f"{base}/api/agent-tools/book-appointment",
                    "method": "POST",
                    "request_headers": req_headers,
                    "request_body_schema": schema(
                        {
                            "service": prop("Le nom du service."),
                            "date": prop("La date, au format AAAA-MM-JJ."),
                            "time": prop("L'heure, au format HH:MM (24h)."),
                            "name": prop("Le nom complet du client."),
                            "email": prop("L'e-mail du client, s'il est donné."),
                            "phone": prop("Le téléphone du client, s'il est donné."),
                            "agent_id": prop("", dyn="system__agent_id"),
                            "conversation_id": prop("", dyn="system__conversation_id"),
                        },
                        ["service", "date", "time"],
                    ),
                },
            },
            {
                "type": "webhook",
                "name": "cancel_appointment",
                "description": (
                    "Annule le rendez-vous du client (identifié par son numéro). "
                    "Confirme avec le client avant d'appeler cet outil."
                ),
                "api_schema": {
                    "url": f"{base}/api/agent-tools/cancel-appointment",
                    "method": "POST",
                    "request_headers": req_headers,
                    "request_body_schema": {
                        "type": "object", "required": [],
                        "properties": {
                            "date": prop("La date du rendez-vous à annuler (AAAA-MM-JJ), si connue."),
                            "caller_phone": prop("", dyn="system__caller_id"),
                            "agent_id": prop("", dyn="system__agent_id"),
                        },
                    },
                },
            },
            {
                "type": "webhook",
                "name": "reschedule_appointment",
                "description": (
                    "Déplace le rendez-vous du client vers un nouveau créneau libre. "
                    "Vérifie d'abord la disponibilité avec check_availability."
                ),
                "api_schema": {
                    "url": f"{base}/api/agent-tools/reschedule-appointment",
                    "method": "POST",
                    "request_headers": req_headers,
                    "request_body_schema": {
                        "type": "object", "required": ["new_date", "new_time"],
                        "properties": {
                            "new_date": prop("La nouvelle date (AAAA-MM-JJ)."),
                            "new_time": prop("La nouvelle heure (HH:MM, 24h)."),
                            "date": prop("La date actuelle du rendez-vous (AAAA-MM-JJ), si connue."),
                            "caller_phone": prop("", dyn="system__caller_id"),
                            "agent_id": prop("", dyn="system__agent_id"),
                        },
                    },
                },
            },
        ]

    _BOOKING_TOOL_COUNT = 4

    def ensure_booking_tools(self, force: bool = False) -> list[str]:
        """Create (or find) the booking tools (availability/book/cancel); ids."""
        from config import SERVER_URL

        now = time.time()
        if not force and self._booking_tool_ids and now - self._booking_tools_at < _AGENT_CONFIG_TTL:
            return self._booking_tool_ids
        if not SERVER_URL:
            return []
        ids = [tid for cfg in self._booking_tool_configs() if (tid := self._ensure_tool(cfg))]
        if len(ids) == self._BOOKING_TOOL_COUNT:
            self._booking_tool_ids = ids
            self._booking_tools_at = now
        return ids

    def attach_booking_tools(self, agent_id: str) -> dict:
        """Make ``agent_id`` a receptionist: attach the booking tools (additive)."""
        ids = self.ensure_booking_tools()
        if len(ids) != self._BOOKING_TOOL_COUNT:
            return {"success": False, "error": "booking tools unavailable (set SERVER_URL)"}
        return self._attach_tool_ids(agent_id, ids)

    def _attach_tool_ids(self, agent_id: str, ids: list[str]) -> dict:
        """Append tool ids to an agent's prompt.tool_ids (additive, deduped)."""
        raw = self._get_agent_raw(agent_id) or {}
        prompt = ((raw.get("conversation_config") or {}).get("agent") or {}).get("prompt") or {}
        existing = list(prompt.get("tool_ids") or [])
        changed = False
        for tid in ids:
            if tid not in existing:
                existing.append(tid)
                changed = True
        if not changed:
            return {"success": True}
        return self.set_agent_tool_ids(agent_id, existing)

    # -- Restaurant tools (AI: table availability + reservation + order) ------

    _restaurant_tool_ids: list[str] | None = None
    _restaurant_tools_at: float = 0.0

    def _restaurant_tool_configs(self) -> list[dict]:
        from config import SERVER_URL, AGENT_TOOL_SECRET

        base = (SERVER_URL or "").rstrip("/")
        req_headers = {}
        if AGENT_TOOL_SECRET:
            req_headers["X-Agent-Tool-Secret"] = AGENT_TOOL_SECRET

        def prop(desc, dyn=""):
            return {"type": "string", "description": desc, "dynamic_variable": dyn}

        def tool(name, desc, path, props, required):
            return {
                "type": "webhook", "name": name, "description": desc,
                "api_schema": {
                    "url": f"{base}{path}", "method": "POST",
                    "request_headers": req_headers,
                    "request_body_schema": {"type": "object", "required": required, "properties": props},
                },
            }

        return [
            tool(
                "check_table_availability",
                "Donne les heures où une table est libre pour un nombre de personnes à une date. Appelle-le avant de proposer une heure.",
                "/api/agent-tools/check-table-availability",
                {
                    "date": prop("La date souhaitée, format AAAA-MM-JJ."),
                    "party_size": prop("Le nombre de personnes."),
                    "agent_id": prop("", dyn="system__agent_id"),
                },
                ["date", "party_size"],
            ),
            tool(
                "make_reservation",
                "Réserve une table à un créneau libre. Confirme la date, l'heure et le nombre de personnes avant d'appeler cet outil.",
                "/api/agent-tools/make-reservation",
                {
                    "date": prop("Date AAAA-MM-JJ."),
                    "time": prop("Heure HH:MM (24h)."),
                    "party_size": prop("Nombre de personnes."),
                    "name": prop("Le nom du client."),
                    "phone": prop("Le téléphone du client, si donné."),
                    "email": prop("L'e-mail du client, si donné."),
                    "seating": prop("Préférence de place (terrasse, intérieur…), si donnée."),
                    "requests": prop("Demandes spéciales (allergies, occasion…), si données."),
                    "agent_id": prop("", dyn="system__agent_id"),
                    "conversation_id": prop("", dyn="system__conversation_id"),
                },
                ["date", "time", "party_size"],
            ),
            tool(
                "take_order",
                "Enregistre une commande à emporter ou en livraison. Récapitule les plats et le total avant d'appeler cet outil.",
                "/api/agent-tools/take-order",
                {
                    "items": prop("La liste des plats commandés avec quantités (ex: '2x Pizza Margherita, 1x Coke')."),
                    "fulfillment": prop("'pickup' (à emporter) ou 'delivery' (livraison)."),
                    "date": prop("Date souhaitée AAAA-MM-JJ, si applicable."),
                    "time": prop("Heure souhaitée HH:MM."),
                    "name": prop("Le nom du client."),
                    "phone": prop("Le téléphone du client, si donné."),
                    "address": prop("L'adresse de livraison, si livraison."),
                    "total": prop("Le total estimé d'après le menu."),
                    "agent_id": prop("", dyn="system__agent_id"),
                    "conversation_id": prop("", dyn="system__conversation_id"),
                },
                ["items", "fulfillment"],
            ),
            tool(
                "cancel_reservation",
                "Annule la réservation du client (identifié par son numéro). Confirme avec le client avant d'appeler cet outil.",
                "/api/agent-tools/cancel-reservation",
                {
                    "date": prop("La date de la réservation à annuler (AAAA-MM-JJ), si connue."),
                    "caller_phone": prop("", dyn="system__caller_id"),
                    "agent_id": prop("", dyn="system__agent_id"),
                },
                [],
            ),
            tool(
                "reschedule_reservation",
                "Déplace la réservation du client vers un nouveau créneau. Vérifie d'abord la disponibilité avec check_table_availability.",
                "/api/agent-tools/reschedule-reservation",
                {
                    "new_date": prop("La nouvelle date (AAAA-MM-JJ)."),
                    "new_time": prop("La nouvelle heure (HH:MM, 24h)."),
                    "party_size": prop("Le nouveau nombre de personnes, si changé."),
                    "date": prop("La date actuelle de la réservation (AAAA-MM-JJ), si connue."),
                    "caller_phone": prop("", dyn="system__caller_id"),
                    "agent_id": prop("", dyn="system__agent_id"),
                },
                ["new_date", "new_time"],
            ),
        ]

    _RESTAURANT_TOOL_COUNT = 5

    def ensure_restaurant_tools(self, force: bool = False) -> list[str]:
        from config import SERVER_URL

        now = time.time()
        if not force and self._restaurant_tool_ids and now - self._restaurant_tools_at < _AGENT_CONFIG_TTL:
            return self._restaurant_tool_ids
        if not SERVER_URL:
            return []
        ids = [tid for cfg in self._restaurant_tool_configs() if (tid := self._ensure_tool(cfg))]
        if len(ids) == self._RESTAURANT_TOOL_COUNT:
            self._restaurant_tool_ids = ids
            self._restaurant_tools_at = now
        return ids

    def attach_restaurant_tools(self, agent_id: str) -> dict:
        """Make ``agent_id`` a restaurant agent: attach reservation + order tools."""
        ids = self.ensure_restaurant_tools()
        if len(ids) != self._RESTAURANT_TOOL_COUNT:
            return {"success": False, "error": "restaurant tools unavailable (set SERVER_URL)"}
        return self._attach_tool_ids(agent_id, ids)

    # -- Standard workflow provisioning ---------------------------------------

    def provision_agent_defaults(self, agent_id: str) -> dict:
        """Apply Call-IA's standard outbound-call workflow to an agent.

        Studio / AI-builder agents are created with only voice + prompt + LLM,
        so they neither hang up on their own nor capture leads. This makes a
        freshly created (or re-saved) agent behave like the platform's built-in
        agents by enabling, in one place:

        * ``end_call``           — the agent hangs up itself when the call is over,
        * ``transfer_to_number`` — warm transfer to a human on high intent
          (only when ``HUMAN_TRANSFER_NUMBER`` is configured),
        * ``data_collection``    — post-call lead extraction (email, callback
          time, intent, …) that feeds the Leads page + callback workflow.

        Best-effort and idempotent: each step logs on failure and never raises,
        so a tuned agent stays usable even if one PATCH fails. Re-running on an
        existing agent simply re-asserts the same config (heals older agents).
        """
        from config import HUMAN_TRANSFER_NUMBER
        from app.services.lead_service import DATA_COLLECTION_SCHEMA, EVALUATION_CRITERIA

        results: dict[str, dict] = {}
        # Auto-hangup when the conversation is over.
        results["end_call"] = self.set_agent_end_call(agent_id, enabled=True)
        # Don't burn minutes on answering machines.
        results["voicemail_detection"] = self.set_agent_voicemail_detection(
            agent_id, enabled=True
        )
        # Detect + switch to the caller's language.
        results["language_detection"] = self.set_agent_language_detection(
            agent_id, enabled=True
        )

        if HUMAN_TRANSFER_NUMBER:
            results["transfer"] = self.set_agent_transfer_number(
                agent_id,
                HUMAN_TRANSFER_NUMBER,
                condition=(
                    "Le client demande explicitement de parler à un conseiller "
                    "humain, ou montre une forte intention de souscrire et veut "
                    "finaliser tout de suite."
                ),
            )

        # Post-call lead extraction (email, callback time, intent, …).
        results["data_collection"] = self.set_agent_data_collection(
            agent_id, DATA_COLLECTION_SCHEMA
        )
        # Custom success grading on every call.
        results["evaluation"] = self.set_agent_evaluation_criteria(
            agent_id, EVALUATION_CRITERIA
        )
        # Live mid-call capture tool + inbound caller personalization (both need
        # SERVER_URL — a public URL ElevenLabs can call back into).
        from config import SERVER_URL
        if SERVER_URL:
            results["capture_tool"] = self.attach_capture_lead_tool(agent_id)
            # The init webhook URL is a workspace-wide setting — register it once
            # per process, then enable the per-agent fetch toggle.
            if not self._init_webhook_set:
                self._init_webhook_set = self.set_conversation_init_webhook().get("success", False)
            results["init_webhook"] = self.enable_agent_init_webhook(agent_id, enabled=True)

        ok = all(r.get("success") for r in results.values())
        if not ok:
            logger.warning(
                "Agent %s provisioned with some failures: %s", agent_id, results
            )
        else:
            logger.info("Provisioned standard workflow on agent %s", agent_id)
        return {"success": ok, "results": results}

    # -- Agent simulation (rehearse a call without dialing anyone) -------------

    def simulate_conversation(
        self,
        agent_id: str,
        persona: str,
        first_message: str | None = None,
        language: str = "fr",
        contact_name: str = "Alex",
    ) -> dict:
        """Run a simulated call: the agent talks to an LLM playing ``persona``.

        Costs no telephony minutes — it's a text run through the agent's real
        config (prompt, KB, LLM), so it's a cheap way to rehearse an agent
        before dialing real people. Takes ~20-90s.

        ElevenLabs removed ``/agents/{id}/simulate-conversation`` on
        2026-10-31 (410 endpoint_sunset). Replacement flow, verified
        2026-12-14: create a throwaway simulation *test*
        (``POST /convai/agent-testing/create``), run it
        (``POST /convai/agents/{id}/run-tests``), poll the invocation
        (``GET /convai/test-invocations/{id}``), then delete the test.
        The new API grades one ``success_condition`` instead of returning the
        agent's own evaluation criteria / data collection, so ``evaluation``
        carries that single verdict and ``data_collection`` is empty.

        Tools are ALL mocked (``mocking_strategy: all``) so a rehearsal never
        fires our real webhooks (no bookings/orders/leads written) — same
        guarantee the old endpoint gave.
        """
        fr = (language or "fr").startswith("fr")
        scenario = persona.strip()
        if first_message:
            scenario += (
                f'\n\nCommence la conversation en disant : "{first_message}"'
                if fr
                else f'\n\nOpen the conversation by saying: "{first_message}"'
            )
        if fr:
            scenario += "\n\nParle en français."
        success_condition = (
            "L'agent reste professionnel et courtois, suit ses instructions, "
            "répond correctement à l'appelant et fait avancer l'appel vers son objectif."
            if fr
            else "The agent stays professional and courteous, follows its "
            "instructions, answers the caller correctly and moves the call "
            "toward its goal."
        )
        test_body = {
            "type": "simulation",
            "name": f"callia-sim-{int(time.time())}",
            "simulation_scenario": scenario,
            "success_condition": success_condition,
            "simulation_max_turns": 12,
            "tool_mock_config": {"mocking_strategy": "all", "fallback_strategy": "raise_error"},
            "dynamic_variables": {
                "contact_name": contact_name,
                # Dummies so tool/system-var references resolve in the run.
                "system__agent_id": agent_id,
                "system__conversation_id": "simulation",
                "system__caller_id": "+10000000000",
            },
        }
        headers = {**self.headers, "Content-Type": "application/json"}
        test_id = None
        try:
            r = requests.post(
                f"{self.base_url}/convai/agent-testing/create",
                json=test_body, headers=headers, timeout=_TIMEOUT,
            )
            if r.status_code != 200:
                logger.error("Simulation test create error %s: %s", r.status_code, r.text)
                return {"success": False, "error": self._api_error(r)}
            test_id = r.json().get("id")

            r = requests.post(
                f"{self.base_url}/convai/agents/{agent_id}/run-tests",
                json={"tests": [{"test_id": test_id}]}, headers=headers, timeout=(5, 60),
            )
            if r.status_code != 200:
                logger.error("Simulation run error %s: %s", r.status_code, r.text)
                return {"success": False, "error": self._api_error(r)}
            invocation_id = r.json().get("id")

            run: dict = {}
            deadline = time.time() + 200
            while time.time() < deadline:
                time.sleep(3)
                g = requests.get(
                    f"{self.base_url}/convai/test-invocations/{invocation_id}",
                    headers=self.headers, timeout=_TIMEOUT,
                )
                if g.status_code != 200:
                    continue
                runs = g.json().get("test_runs") or []
                run = runs[0] if runs else {}
                if run.get("status") not in (None, "pending", "running"):
                    break
            else:
                return {"success": False, "error": "Simulation timed out — try again."}

            transcript = []
            for t in run.get("agent_responses") or []:
                msg = (t.get("message") or "").strip()
                tools = [c.get("tool_name") for c in (t.get("tool_calls") or []) if c.get("tool_name")]
                if tools:
                    msg = (msg + " " if msg else "") + "[" + ", ".join(f"⚙ {n}" for n in tools) + "]"
                if msg:
                    transcript.append({"role": t.get("role"), "message": msg})

            cond = run.get("condition_result") or {}
            verdict = cond.get("result")  # success | failure | unknown
            rationale = cond.get("rationale") or {}
            notes = " ".join(rationale.get("messages") or [])
            return {
                "success": True,
                "transcript": transcript,
                "call_successful": verdict if verdict in ("success", "failure") else "unknown",
                "summary": rationale.get("summary") or notes or None,
                "evaluation": {
                    "test_goal": {"result": verdict or "unknown", "rationale": notes}
                },
                "data_collection": {},
            }
        except Exception as exc:
            logger.exception("Exception while simulating conversation")
            return {"success": False, "error": str(exc)}
        finally:
            if test_id:
                try:
                    requests.delete(
                        f"{self.base_url}/convai/agent-testing/{test_id}",
                        headers=self.headers, timeout=_TIMEOUT,
                    )
                except Exception:
                    logger.warning("Could not delete simulation test %s", test_id)

    # -- Conversation-initiation webhook (inbound caller personalization) ------

    def set_conversation_init_webhook(self) -> dict:
        """Point the workspace's conversation-initiation webhook at our endpoint.

        Account-wide setting: when an agent has the per-agent override enabled
        (``enable_agent_init_webhook``), ElevenLabs POSTs our endpoint at call
        start so we can return personalized dynamic variables. Idempotent.
        """
        from config import SERVER_URL, AGENT_TOOL_SECRET

        if not SERVER_URL:
            return {"success": False, "error": "SERVER_URL unset"}
        req_headers = {}
        if AGENT_TOOL_SECRET:
            req_headers["X-Agent-Tool-Secret"] = AGENT_TOOL_SECRET
        payload = {
            "conversation_initiation_client_data_webhook": {
                "url": f"{SERVER_URL.rstrip('/')}/api/agent-tools/conversation-init",
                "request_headers": req_headers,
            }
        }
        try:
            url = f"{self.base_url}/convai/settings"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("Init-webhook settings error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            logger.info("Set conversation-init webhook to %s", payload[
                "conversation_initiation_client_data_webhook"]["url"])
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while setting conversation-init webhook")
            return {"success": False, "error": str(exc)}

    def enable_agent_init_webhook(self, agent_id: str, enabled: bool = True) -> dict:
        """Toggle whether this agent fetches initiation data from the webhook."""
        payload = {
            "platform_settings": {
                "overrides": {
                    "enable_conversation_initiation_client_data_from_webhook": enabled
                }
            }
        }
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("Init-webhook enable error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            logger.info("Set init-webhook fetch=%s on agent %s", enabled, agent_id)
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while enabling agent init webhook")
            return {"success": False, "error": str(exc)}

    def _create_kb_document(self, kind: str, name: str, value: str) -> dict:
        """Create a KB document from text or url. Returns {success, id, name, type}."""
        endpoint = "text" if kind == "text" else "url"
        body = {"name": name, ("text" if kind == "text" else "url"): value}
        try:
            url = f"{self.base_url}/convai/knowledge-base/{endpoint}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.post(url, json=body, headers=headers, timeout=(5, 60))
            if response.status_code not in (200, 201):
                logger.error("KB create error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            data = response.json()
            return {
                "success": True,
                "id": data.get("id"),
                "name": data.get("name") or name,
                "type": kind,
            }
        except Exception as exc:
            logger.exception("Exception while creating KB document")
            return {"success": False, "error": str(exc)}

    # RAG embedding model — multilingual so non-English docs index well.
    RAG_MODEL = "multilingual_e5_large_instruct"

    def _create_kb_file(
        self, name: str, filename: str, content: bytes, content_type: str
    ) -> dict:
        """Create a KB document from an uploaded file (PDF, docx, txt, html…)."""
        try:
            url = f"{self.base_url}/convai/knowledge-base/file"
            # Multipart: don't set Content-Type, requests adds the boundary.
            files = {"file": (filename, content, content_type or "application/octet-stream")}
            response = requests.post(
                url, headers=self.headers, files=files, data={"name": name}, timeout=(5, 120)
            )
            if response.status_code not in (200, 201):
                logger.error("KB file create error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            data = response.json()
            return {"success": True, "id": data.get("id"), "name": data.get("name") or name, "type": "file"}
        except Exception as exc:
            logger.exception("Exception while uploading KB file")
            return {"success": False, "error": str(exc)}

    def _compute_rag_index(self, document_id: str) -> dict:
        """Kick off RAG indexing for a document (async; returns immediately).

        Required before a document can be used in "auto" (retrieval) mode. The
        index computes in the background; attaching with usage_mode "auto" is
        allowed right away and starts retrieving once the index is ready.
        """
        try:
            url = f"{self.base_url}/convai/knowledge-base/{document_id}/rag-index"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.post(url, json={"model": self.RAG_MODEL}, headers=headers, timeout=(5, 60))
            if response.status_code not in (200, 201):
                logger.error("RAG index error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            return {"success": True, "status": response.json().get("status")}
        except Exception as exc:
            logger.exception("Exception while starting RAG index")
            return {"success": False, "error": str(exc)}

    def _attach_kb_doc(self, agent_id: str, doc: dict, usage_mode: str) -> dict:
        """Append one KB document entry to the agent (keeps existing docs)."""
        raw = self._get_agent_raw(agent_id)
        if raw is None:
            return {"success": False, "error": "Agent not found"}
        kb_list = self._agent_kb_list(raw)
        kb_list.append(
            {
                "type": doc["type"],
                "name": doc["name"],
                "id": doc["id"],
                "usage_mode": usage_mode,
            }
        )
        return self._set_agent_knowledge_base(agent_id, kb_list)

    def add_knowledge_to_agent(
        self, agent_id: str, kind: str, name: str, value: str
    ) -> dict:
        """Create a text/url document and attach it (prompt usage mode).

        "prompt" injects the doc directly (immediate, no RAG indexing wait) —
        right for the small offer/FAQ snippets this path is used for.
        """
        created = self._create_kb_document(kind, name, value)
        if not created.get("success"):
            return created
        result = self._attach_kb_doc(agent_id, created, usage_mode="prompt")
        if not result.get("success"):
            return result
        return {"success": True, "document": created}

    def add_file_to_agent(
        self,
        agent_id: str,
        name: str,
        filename: str,
        content: bytes,
        content_type: str,
        use_rag: bool = True,
    ) -> dict:
        """Upload a file as a KB document and attach it to the agent.

        With ``use_rag`` (default) the document is RAG-indexed and attached in
        "auto" mode — the agent retrieves only the relevant chunks on demand, so
        large PDFs/policies don't blow the prompt budget. Without it the whole
        file is injected ("prompt" mode), only suitable for small files.
        """
        created = self._create_kb_file(name, filename, content, content_type)
        if not created.get("success"):
            return created

        rag = None
        if use_rag:
            rag = self._compute_rag_index(created["id"])

        usage_mode = "auto" if use_rag else "prompt"
        result = self._attach_kb_doc(agent_id, created, usage_mode=usage_mode)
        if not result.get("success"):
            return result
        return {
            "success": True,
            "document": created,
            "usage_mode": usage_mode,
            "rag_indexing": bool(use_rag and rag and rag.get("success")),
        }

    def remove_knowledge_from_agent(self, agent_id: str, document_id: str) -> dict:
        """Detach a document from the agent; best-effort delete if now unused."""
        raw = self._get_agent_raw(agent_id)
        if raw is None:
            return {"success": False, "error": "Agent not found"}
        attached = self._agent_kb_list(raw)
        kb_list = [d for d in attached if d.get("id") != document_id]
        # The delete below is account-wide: only touch a document that is really
        # on this agent, or one org could delete another org's documents.
        if len(kb_list) == len(attached):
            return {"success": False, "error": "Document not found on this agent"}
        result = self._set_agent_knowledge_base(agent_id, kb_list)
        if not result.get("success"):
            return result

        # Best-effort cleanup: delete the underlying doc if no agent uses it.
        # force=true also drops any dependent RAG index (a RAG-indexed file
        # otherwise refuses deletion with a 409 and would be orphaned).
        try:
            requests.delete(
                f"{self.base_url}/convai/knowledge-base/{document_id}",
                headers=self.headers,
                params={"force": "true"},
                timeout=_TIMEOUT,
            )
        except Exception:
            logger.info("KB document %s detached but not deleted (may be shared)", document_id)
        return {"success": True}

    # -- Pronunciation dictionary (say brand names / terms correctly) ----------

    def _agent_pron_locator(self, raw: dict) -> tuple[str | None, str | None]:
        """(dictionary_id, version_id) of the agent's pronunciation dict, or (None, None)."""
        tts = ((raw or {}).get("conversation_config") or {}).get("tts") or {}
        locs = tts.get("pronunciation_dictionary_locators") or []
        if locs:
            loc = locs[0]
            return loc.get("pronunciation_dictionary_id"), loc.get("version_id")
        return None, None

    def _set_agent_pron_locator(self, agent_id: str, pdid: str, vid: str) -> dict:
        """Point the agent's TTS at a specific dictionary version (deep-merge)."""
        payload = {
            "conversation_config": {
                "tts": {
                    "pronunciation_dictionary_locators": [
                        {"pronunciation_dictionary_id": pdid, "version_id": vid}
                    ]
                }
            }
        }
        try:
            url = f"{self.base_url}/convai/agents/{agent_id}"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.patch(url, json=payload, headers=headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error("Pron locator update error %s: %s", response.status_code, response.text)
                return {"success": False, "error": self._api_error(response)}
            self.invalidate_agent_caches()
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while setting pronunciation locator")
            return {"success": False, "error": str(exc)}

    def get_agent_pronunciations(self, agent_id: str) -> list[dict]:
        """The agent's pronunciation rules as [{word, alias}] (alias rules only)."""
        raw = self._get_agent_raw(agent_id)
        pdid, _ = self._agent_pron_locator(raw or {})
        if not pdid:
            return []
        try:
            url = f"{self.base_url}/pronunciation-dictionaries/{pdid}"
            response = requests.get(url, headers=self.headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                return []
            rules = response.json().get("rules") or []
            return [
                {"word": r.get("string_to_replace"), "alias": r.get("alias", "")}
                for r in rules
                if r.get("type") == "alias" and r.get("string_to_replace")
            ]
        except Exception:
            logger.exception("Exception while reading pronunciations")
            return []

    def add_agent_pronunciation(self, agent_id: str, word: str, alias: str) -> dict:
        """Teach the agent to say ``word`` as ``alias``.

        Creates the agent's pronunciation dictionary on first use, else appends a
        rule. Each edit makes a new dictionary version, so we re-point the agent
        to the new version. Idempotent-ish: re-adding the same word replaces it.
        """
        raw = self._get_agent_raw(agent_id)
        if raw is None:
            return {"success": False, "error": "Agent not found"}
        pdid, _ = self._agent_pron_locator(raw)
        rule = {"string_to_replace": word, "type": "alias", "alias": alias}
        headers = {**self.headers, "Content-Type": "application/json"}
        try:
            if pdid:
                # Replace any existing rule for this word, then add the new one.
                requests.post(
                    f"{self.base_url}/pronunciation-dictionaries/{pdid}/remove-rules",
                    headers=headers, json={"rule_strings": [word]}, timeout=_TIMEOUT,
                )
                resp = requests.post(
                    f"{self.base_url}/pronunciation-dictionaries/{pdid}/add-rules",
                    headers=headers, json={"rules": [rule]}, timeout=_TIMEOUT,
                )
            else:
                resp = requests.post(
                    f"{self.base_url}/pronunciation-dictionaries/add-from-rules",
                    headers=headers,
                    json={"name": f"agent_{agent_id}_pron", "rules": [rule]},
                    timeout=_TIMEOUT,
                )
            if resp.status_code != 200:
                logger.error("Pron add error %s: %s", resp.status_code, resp.text)
                return {"success": False, "error": self._api_error(resp)}
            data = resp.json()
            pdid = data.get("id") or pdid
            vid = data.get("version_id")
            result = self._set_agent_pron_locator(agent_id, pdid, vid)
            if not result.get("success"):
                return result
            logger.info("Added pronunciation '%s'->'%s' on agent %s", word, alias, agent_id)
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while adding pronunciation")
            return {"success": False, "error": str(exc)}

    def remove_agent_pronunciation(self, agent_id: str, word: str) -> dict:
        """Remove a pronunciation rule and re-point the agent to the new version."""
        raw = self._get_agent_raw(agent_id)
        if raw is None:
            return {"success": False, "error": "Agent not found"}
        pdid, _ = self._agent_pron_locator(raw)
        if not pdid:
            return {"success": True}  # nothing to remove
        headers = {**self.headers, "Content-Type": "application/json"}
        try:
            resp = requests.post(
                f"{self.base_url}/pronunciation-dictionaries/{pdid}/remove-rules",
                headers=headers, json={"rule_strings": [word]}, timeout=_TIMEOUT,
            )
            if resp.status_code != 200:
                logger.error("Pron remove error %s: %s", resp.status_code, resp.text)
                return {"success": False, "error": self._api_error(resp)}
            vid = resp.json().get("version_id")
            if vid:
                self._set_agent_pron_locator(agent_id, pdid, vid)
            self.invalidate_agent_caches()
            return {"success": True}
        except Exception as exc:
            logger.exception("Exception while removing pronunciation")
            return {"success": False, "error": str(exc)}

    @staticmethod
    def _api_error(response) -> str:
        """Extract a readable error message from an ElevenLabs error response."""
        try:
            detail = response.json().get("detail")
            if isinstance(detail, dict):
                return detail.get("message") or str(detail)
            if isinstance(detail, list) and detail:
                first = detail[0]
                return f"{'.'.join(str(p) for p in first.get('loc', []))}: {first.get('msg')}"
            if detail:
                return str(detail)
        except ValueError:
            pass
        return response.text[:300]

    # -- Phone numbers ---------------------------------------------------------

    def list_phone_numbers(self) -> list[dict]:
        """List phone numbers imported into ElevenLabs."""
        try:
            url = f"{self.base_url}/convai/phone-numbers"
            response = requests.get(url, headers=self.headers, timeout=_TIMEOUT)
            if response.status_code != 200:
                logger.error(
                    "List phone numbers error %s: %s", response.status_code, response.text
                )
                return []
            data = response.json()
            return data if isinstance(data, list) else data.get("phone_numbers", [])
        except Exception:
            logger.exception("Exception while listing phone numbers")
            return []

    def resolve_agent_phone_number_id(self) -> str | None:
        """Resolve and cache the phone_number_id used for outbound calls.

        Prefers the explicitly configured ELEVENLABS_AGENT_PHONE_NUMBER_ID.
        Otherwise matches TWILIO_PHONE_NUMBER against the imported numbers, and
        falls back to the first available number.
        """
        if self._phone_number_id:
            return self._phone_number_id

        numbers = self.list_phone_numbers()
        if not numbers:
            logger.error("No phone numbers found in ElevenLabs; import one first")
            return None

        chosen = None
        if TWILIO_PHONE_NUMBER:
            chosen = next(
                (n for n in numbers if n.get("phone_number") == TWILIO_PHONE_NUMBER), None
            )
        if chosen is None:
            chosen = numbers[0]
            logger.warning(
                "TWILIO_PHONE_NUMBER %s not matched; using first imported number %s",
                TWILIO_PHONE_NUMBER,
                chosen.get("phone_number"),
            )

        self._phone_number_id = chosen.get("phone_number_id")
        logger.info(
            "Resolved agent phone number id %s (%s)",
            self._phone_number_id,
            chosen.get("phone_number"),
        )
        return self._phone_number_id

    def phone_number_id_for_agent(self, agent_id: str) -> str | None:
        """Find the phone_number_id assigned to a specific agent in ElevenLabs."""
        for number in self.list_phone_numbers():
            assigned = number.get("assigned_agent") or {}
            if assigned.get("agent_id") == agent_id:
                return number.get("phone_number_id")
        return None

    # -- Outbound calls --------------------------------------------------------

    def initiate_outbound_call(
        self,
        to_number: str,
        dynamic_variables: dict | None = None,
        agent_id: str | None = None,
    ) -> dict:
        """Trigger an outbound call run entirely by the ElevenLabs agent.

        Args:
            to_number: Destination number in E.164 format.
            dynamic_variables: Values injected into the agent prompt / first
                message (e.g. {"contact_name": "Alice"}). The agent must
                reference these as {{contact_name}} in its dashboard config.
            agent_id: ElevenLabs agent to use; defaults to the configured agent.

        Returns:
            dict with success, conversation_id, call_sid, message, and error.
        """
        agent_id = agent_id or self.agent_id

        # Prefer the number assigned to this agent; fall back to the default.
        if agent_id == self.agent_id:
            phone_number_id = self.resolve_agent_phone_number_id()
        else:
            phone_number_id = (
                self.phone_number_id_for_agent(agent_id)
                or self.resolve_agent_phone_number_id()
            )
        if not phone_number_id:
            return {
                "success": False,
                "error": "No ElevenLabs phone number available to call from",
            }

        payload = {
            "agent_id": agent_id,
            "agent_phone_number_id": phone_number_id,
            "to_number": to_number,
        }
        if dynamic_variables:
            payload["conversation_initiation_client_data"] = {
                "dynamic_variables": dynamic_variables
            }

        try:
            url = f"{self.base_url}/convai/twilio/outbound-call"
            headers = {**self.headers, "Content-Type": "application/json"}
            response = requests.post(url, json=payload, headers=headers, timeout=_TIMEOUT)

            body = {}
            try:
                body = response.json()
            except ValueError:
                pass

            if response.status_code != 200 or not body.get("success", False):
                error = body.get("message") or response.text
                logger.error("Outbound call failed %s: %s", response.status_code, error)
                return {"success": False, "error": f"Outbound call failed: {error}"}

            logger.info(
                "Outbound call started conversation=%s call_sid=%s",
                body.get("conversation_id"),
                body.get("callSid"),
            )
            return {
                "success": True,
                "conversation_id": body.get("conversation_id"),
                "call_sid": body.get("callSid"),
                "message": body.get("message", "Call initiated"),
            }
        except Exception as exc:
            logger.exception("Exception while initiating outbound call")
            return {"success": False, "error": f"Error initiating call: {exc}"}

    # -- Conversations ---------------------------------------------------------

    def fetch_raw_conversations(self, max_items: int = 500) -> list[dict]:
        """Fetch raw conversation list items, following pagination cursors."""
        out: list[dict] = []
        cursor = None
        try:
            url = f"{self.base_url}/convai/conversations"
            while len(out) < max_items:
                params = {"page_size": 100}
                if cursor:
                    params["cursor"] = cursor
                response = requests.get(url, headers=self.headers, params=params, timeout=_TIMEOUT)
                if response.status_code != 200:
                    break
                data = response.json()
                out.extend(data.get("conversations", []))
                cursor = data.get("next_cursor")
                if not data.get("has_more") or not cursor:
                    break
        except Exception:
            logger.exception("Exception while fetching conversations")
        return out[:max_items]

    def list_conversations(
        self, direction: str | None = None, page_size: int = 100, enrich_numbers: bool = False
    ) -> list[dict]:
        """List ElevenLabs conversations (inbound + outbound), newest first.

        Optionally filter by ``direction`` ("inbound"/"outbound") and enrich each
        item with the caller/agent phone numbers (one extra request per item).
        """
        try:
            url = f"{self.base_url}/convai/conversations"
            response = requests.get(
                url, headers=self.headers, params={"page_size": page_size}, timeout=_TIMEOUT
            )
            if response.status_code != 200:
                logger.error("List conversations error %s", response.status_code)
                return []

            items = response.json().get("conversations", [])
            result = []
            for c in items:
                if direction and c.get("direction") != direction:
                    continue
                result.append(
                    {
                        "conversation_id": c.get("conversation_id"),
                        "agent_id": c.get("agent_id"),
                        "agent_name": (c.get("agent_name") or "").strip(),
                        "direction": c.get("direction"),
                        "status": c.get("status"),
                        "call_successful": c.get("call_successful"),
                        "summary": c.get("transcript_summary") or c.get("call_summary_title"),
                        "duration_secs": c.get("call_duration_secs"),
                        "start_time": c.get("start_time_unix_secs"),
                        "message_count": c.get("message_count"),
                    }
                )

            if enrich_numbers:
                for item in result:
                    details = self.get_conversation_details(item["conversation_id"])
                    phone = (details or {}).get("metadata", {}).get("phone_call") or {}
                    item["external_number"] = phone.get("external_number")
                    item["agent_number"] = phone.get("agent_number")

            return result
        except Exception:
            logger.exception("Exception while listing conversations")
            return []

    # -- Recordings ------------------------------------------------------------

    def get_conversation_audio(self, conversation_id: str) -> bytes | None:
        """Fetch the full conversation recording (MP3 bytes) from ElevenLabs."""
        try:
            url = f"{self.base_url}/convai/conversations/{conversation_id}/audio"
            response = requests.get(url, headers=self.headers, timeout=(5, 60))
            if response.status_code != 200:
                logger.warning(
                    "Conversation audio not ready (%s) for %s: %s",
                    response.status_code,
                    conversation_id,
                    response.text[:200],
                )
                return None
            return response.content
        except Exception:
            logger.exception("Exception while fetching conversation audio")
            return None

    def download_conversation_audio(
        self, conversation_id: str, dest_dir: str, retries: int = 3, delay: float = 2.0
    ) -> str | None:
        """Fetch and save the conversation recording locally.

        Audio can lag slightly behind the post-call webhook, so we retry a few
        times. Returns the saved file path, or None if it never became ready.
        """
        for attempt in range(1, retries + 1):
            content = self.get_conversation_audio(conversation_id)
            if content:
                os.makedirs(dest_dir, exist_ok=True)
                path = os.path.join(dest_dir, f"{conversation_id}.mp3")
                with open(path, "wb") as f:
                    f.write(content)
                logger.info("Saved recording %s (%d bytes)", path, len(content))
                return path
            if attempt < retries:
                time.sleep(delay)
        logger.error("Recording never became available for %s", conversation_id)
        return None

    # -- Transcripts -----------------------------------------------------------

    def get_conversation_details(self, conversation_id: str) -> dict | None:
        """Fetch the full conversation record (transcript, analysis, metadata)."""
        try:
            url = f"{self.base_url}/convai/conversations/{conversation_id}"
            response = requests.get(url, headers=self.headers, timeout=(5, 30))
            if response.status_code != 200:
                logger.warning(
                    "Conversation details not ready (%s) for %s",
                    response.status_code,
                    conversation_id,
                )
                return None
            return response.json()
        except Exception:
            logger.exception("Exception while fetching conversation details")
            return None

    def save_transcript(
        self, conversation_id: str, dest_dir: str, data: dict | None = None
    ) -> str | None:
        """Save the conversation transcript locally as JSON + readable text.

        If ``data`` (e.g. the post-call webhook payload) is provided it is used
        directly; otherwise the conversation is fetched from ElevenLabs.
        Returns the JSON file path, or None if unavailable.
        """
        if data is None:
            data = self.get_conversation_details(conversation_id)
        if not data:
            return None

        os.makedirs(dest_dir, exist_ok=True)
        json_path = os.path.join(dest_dir, f"{conversation_id}.json")
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)

        # Human-readable transcript ("role: message" per turn).
        transcript = data.get("transcript") or []
        txt_path = os.path.join(dest_dir, f"{conversation_id}.txt")
        with open(txt_path, "w", encoding="utf-8") as f:
            for turn in transcript:
                role = turn.get("role", "?")
                message = turn.get("message") or ""
                f.write(f"{role}: {message}\n")

        logger.info("Saved transcript %s (%d turns)", json_path, len(transcript))
        return json_path
