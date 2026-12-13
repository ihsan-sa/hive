#!/usr/bin/env python3
"""E379: the small model a shared page may ask, one question at a time (dash.py, POST /si/ID/ask).

The engine is one Messages API request to an API provider from core/config.json "providers" (web.json "page_model_provider",
default "openrouter"; model web.json "page_model_name"). The request carries no tools field, so the model can only write text: no
board, files, shell or memory, and each question is asked alone (no earlier question goes with it). Not the claude CLI: that brings
the login's account details into the model's context, and a subscription login may not serve outside people. It refuses when the
provider is paused, is a harness, has no key, or has no spend guard (key_check) that says there is room this month; the guard is
read the same way as providers.py check_openrouter (monthly_usd, min_credit) and cached for a minute.

Keys are read from the provider's key_file and never logged or returned. The caller (dash.py) checks who asks and counts the
per-link daily cap (share_links.may_ask); this file only asks. Tests: test_app.py (a fake local endpoint) and web/test/run_share.py."""
import json, threading, time, urllib.error, urllib.request
from pathlib import Path
from urllib.parse import urlsplit

MAX_Q, MAX_A, MAX_TOKENS = 1000, 4000, 600
DEFAULT_PROVIDER, DEFAULT_MODEL = "openrouter", "anthropic/claude-haiku-5.5"
SYSTEM = ("You answer one question from a visitor to a web page someone shared with them. You have no tools and no memory: you can't "
          "look anything up, open files or links, remember earlier questions, or act for anyone. Answer the question briefly and plainly "
          "in text. If it asks for something you can't do, say so in a sentence. Never claim to be a person.")
_GUARD, _LOCK = {}, threading.Lock()


def _url_ok(u):
    """https anywhere, plain http only to this machine (the tests' fake endpoint)."""
    p = urlsplit(str(u or ""))
    return p.scheme == "https" and bool(p.hostname) or (p.scheme == "http" and p.hostname in ("127.0.0.1", "localhost"))


def provider(home, web):
    """(name, entry) for the page model's provider, or (name, why it can't be used)."""
    name = web.get("page_model_provider") if isinstance(web.get("page_model_provider"), str) else DEFAULT_PROVIDER
    try: c = json.loads((Path(home) / "core" / "config.json").read_text())
    except (OSError, ValueError): c = {}
    pc = (c.get("providers") or {}).get(name) if isinstance(c, dict) and isinstance(c.get("providers"), dict) else None
    if not isinstance(pc, dict): return name, "no such provider in config.json"
    if pc.get("paused"): return name, "that provider is paused"
    if pc.get("harness"): return name, "that provider runs a harness, not an API"
    if not _url_ok(pc.get("base_url")): return name, "that provider has no usable base_url"
    if not pc.get("key_file"): return name, "that provider has no key_file"
    if not _url_ok(pc.get("key_check")): return name, "that provider has no spend guard (key_check)"
    try:   # the person's own monthly line from the dashboard, as providers.py lines() lays it over config.json
        over = json.loads((Path(home) / ".hive" / "provider_limits.json").read_text()).get(name) or {}
        if isinstance(over.get("monthly_usd"), (int, float)): pc = {**pc, "monthly_usd": over["monthly_usd"]}
    except (OSError, ValueError, AttributeError): pass
    return name, pc


def _key(pc):
    try: return Path(pc["key_file"]).expanduser().read_text().strip() or None
    except (OSError, KeyError): return None


def _auth(pc, k):
    return {"x-api-key": k} if pc.get("key_env") == "api" else {"Authorization": f"Bearer {k}"}


def room(pc, k):
    """None if the key has room this month, else why (as providers.py check_openrouter). No answer means no: a question costs money."""
    ck = (pc["key_check"], pc["key_file"])
    with _LOCK:
        hit = _GUARD.get(ck)
        if hit and time.time() - hit[0] < 60: return hit[1]
    try:
        d = json.load(urllib.request.urlopen(urllib.request.Request(pc["key_check"], headers=_auth(pc, k)), timeout=15)).get("data") or {}
        month, cap = d.get("usage_monthly"), pc.get("monthly_usd")
        why = None
        if cap is None and d.get("limit") is None: why = "no monthly_usd in config and no limit on the key"
        elif cap is not None and not isinstance(month, (int, float)): why = "the key check gave no usage_monthly"
        elif cap is not None and month >= cap: why = "the provider's monthly limit is reached"
        left, acct = d.get("limit_remaining"), (d.get("effective_budget") or {}).get("remaining_usd")
        if not why and isinstance(left, (int, float)) and left < pc.get("min_credit", 1): why = "too little left on the key"
        if not why and isinstance(acct, (int, float)) and acct < pc.get("min_credit", 1): why = "too little credit on the account"
    except Exception as e:
        why = f"the spend check failed ({type(e).__name__})"
    with _LOCK: _GUARD[ck] = (time.time(), why)
    return why


def ready(home, web):
    """(entry, key) when the page model can be asked now, else (None, why). dash.py calls it before counting a question,
    so a paused provider, a missing key or a spent month takes nothing off the link's cap."""
    pc = provider(home, web)[1]
    if not isinstance(pc, dict): return None, f"The page's model isn't available: {pc}."
    k = _key(pc)
    if not k: return None, "The page's model isn't available: no key."
    why = room(pc, k)
    if why: return None, f"The page's model isn't available: {why}."
    return pc, k


def ask(home, web, question, title="", timeout=45):
    """(answer, None, True) or (None, why, cost): cost says whether the question may have cost money, so it counts on the link's
    cap. A request refused before it went out, one that never connected, or an error answer from the provider costs nothing.
    question: a string of 1..MAX_Q characters (the caller checked). Never raises."""
    try:
        pc, k = ready(home, web)
        if pc is None: return None, k, False
        model = web.get("page_model_name") if isinstance(web.get("page_model_name"), str) and web["page_model_name"].strip() else DEFAULT_MODEL
        system = SYSTEM + (f" The page is titled: {str(title)[:120]}." if title else "")
        body = {"model": model.strip(), "max_tokens": MAX_TOKENS, "system": system,
                "messages": [{"role": "user", "content": str(question)[:MAX_Q]}]}   # no "tools": the model can only answer in text
        req = urllib.request.Request(pc["base_url"].rstrip("/") + "/v1/messages", data=json.dumps(body).encode(), method="POST",
                                     headers={**_auth(pc, k), "content-type": "application/json", "anthropic-version": "2023-06-01"})
    except Exception as e:
        return None, f"The page's model isn't available ({type(e).__name__}).", False
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r: d = json.loads(r.read(2_000_000))
        blocks = d.get("content") if isinstance(d, dict) else None
        text = "".join(b["text"] for b in (blocks if isinstance(blocks, list) else [])
                       if isinstance(b, dict) and b.get("type") == "text" and isinstance(b.get("text"), str)).strip()
    except urllib.error.HTTPError as e:   # the provider's error answer isn't billed
        return None, f"The page's model didn't answer (HTTP {e.code}).", False
    except urllib.error.URLError as e:   # never connected, unless it timed out after sending
        return None, f"The page's model didn't answer ({type(e.reason).__name__}).", isinstance(e.reason, TimeoutError)
    except Exception as e:
        return None, f"The page's model didn't answer ({type(e).__name__}).", True
    if not text: return None, "The page's model gave no answer.", True
    return text[:MAX_A], None, True
