#!/usr/bin/env python3
"""`hive buy` for a sandboxed agent (projects/hive-buy/BOXED-BUY.md). Off unless config.json "buy-box" is "on".
An agent names a shop that has a shop file, products and quantities; everything the browser and Link are told comes from that file and the shop's page.
The broker runs this file outside the sandbox, once per request, as the agent it knows the caller to be. It runs the buy module, and answers in its own words
from a fixed list of fields: nothing the module, the recorder or a page printed goes back. What they printed is kept in ~/.hive/buy-box/log, outside.
  in the sandbox   request(argv) reads the command line; core/hive sends it to the broker
  outside          python3 -I buybox.py serve (one request on stdin) | checkout ID (detached) | reset SHOP (the owner's: that shop's quotes count from 0 again)"""
import argparse, contextlib, fcntl, importlib.util, io, json, os, re, subprocess, sys, time
from pathlib import Path

CORE = Path(__file__).resolve().parent
# each verb's own values, and which of them must be there; anything else in a request is refused
VERBS = {"quote": {"shop": True, "items": True}, "ask": {"quote": True, "why": True}, "wait": {"id": True}, "record": {"id": True},
         "cancel": {"id": True, "why": False}, "list": {}, "show": {"id": True}}
QUOTES_DAY, ASKS_DAY, ASKS_ALL, SHOP_QUOTES, QUOTE_S = 10, 3, 6, 30, 240   # quotes and asks a day per agent; asks a day from all of them; quotes per shop over all agents until the owner resets it; seconds per quote
DIGITS = re.compile(r"(?:\d[^\w\n]{0,3}){12,18}\d")   # 13 to 19 digits in a row, however they are spaced
ELSEWHERE = "For anything else: `hive order new` puts it on the Orders page, where the owner opens the shop and pays."

class No(Exception): pass

def on():
    try: v = json.loads((CORE / "config.json").read_text()).get("buy-box", "off")
    except (OSError, ValueError, AttributeError): return False
    return v is True or str(v).lower() == "on"

# ---- in the sandbox
def request(argv):
    """The command line as one request for the broker. No file is read here and no path crosses."""
    p = argparse.ArgumentParser(prog="hive buy", allow_abbrev=False, description="Buy one thing from a shop that has a shop file (modules/buy/shops.d). The owner approves it in their Link app; "
                                "the checkout runs outside the sandbox. " + ELSEWHERE)
    sp = p.add_subparsers(dest="do", required=True, metavar="{" + ",".join(VERBS) + "}")
    def add(name, about): return sp.add_parser(name, help=about, description=about, allow_abbrev=False)
    q = add("quote", "what the shop asks for these products, delivered; nothing is ordered"); q.add_argument("--shop", required=True); q.add_argument("--item", dest="items", action="append", required=True, metavar="ID:QTY", help="repeat for more products")
    q = add("ask", "ask the owner to approve a quote in Link"); q.add_argument("--quote", required=True); q.add_argument("--why", required=True, help="a sentence for the owner")
    for n, about in (("wait", "where the buy stands now (a post wakes you when that changes)"), ("record", "start the checkout of an approved buy; a post wakes you at the end"), ("show", "one of your buys")): add(n, about).add_argument("id")
    q = add("cancel", "cancel a buy whose checkout hasn't started"); q.add_argument("id"); q.add_argument("--why", default="")
    add("list", "your own buys")
    a = vars(p.parse_args(argv)); return {"verb": "buy", "do": a.pop("do"), "values": {k: v for k, v in a.items() if v not in (None, "")}}

# ---- outside
def checked(req):
    """(verb, values) of a request in exactly the shape it may have."""
    do, v = req.get("do"), req.get("values")
    if not isinstance(do, str) or do not in VERBS: raise No(f"in the sandbox `hive buy` has {', '.join(VERBS)}. " + ELSEWHERE)
    want = VERBS[do]
    if not isinstance(v, dict) or set(v) - set(want) or any(must and k not in v for k, must in want.items()): raise No(f"{do} takes {', '.join(want) or 'nothing'}")
    for k, x in v.items():
        if k == "items":
            if not isinstance(x, list) or not 1 <= len(x) <= 20 or not all(isinstance(i, str) and 0 < len(i) <= 100 for i in x): raise No("name 1 to 20 products, each as ID:QTY")
        elif not isinstance(x, str) or not 0 < len(x) <= (600 if k == "why" else 100): raise No(f"{k} is one piece of text" + (", 600 characters at most" if k == "why" else ""))
        if k != "id" and DIGITS.search(" ; ".join(x) if k == "items" else x): raise No("13 or more digits in a row can be a card number, which must never be written down: leave them out")
    return do, v

def module():
    """The buy module, read fresh: this process lives for one request."""
    f = CORE.parent / "modules" / "buy" / "buy.py"
    if not f.is_file(): raise No("buying comes with the buy module: hive module add buy")
    s = importlib.util.spec_from_file_location("buy_module", f); m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
    if not hasattr(m, "ask_quoted"): raise No("the buy module here is too old for buying from the sandbox: the owner updates it")
    m.FILE = f; m.BOX = m.STATE / "buy-box"; m.BOX.mkdir(mode=0o700, parents=True, exist_ok=True); return m

def passes(f, *a):
    """The module's own check, asked for a yes or no: its words stay here."""
    try:
        with contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()): f(*a); return True
    except SystemExit: return False

def run(m, *args, timeout, **env):
    """buy.py as this agent, its whole output into the log. Returns the exit code, or None when it ran out of time."""
    try:
        r = subprocess.run([sys.executable, "-I", str(m.FILE), *args], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace", timeout=timeout, env={**os.environ, **env})
        rc, out = r.returncode, r.stdout
    except subprocess.TimeoutExpired as x: rc, out = None, x.stdout if isinstance(x.stdout, str) else (x.stdout or b"").decode(errors="replace")
    log(m, f"{args[0]} -> {rc}\n{(out or '')[-3000:]}"); return rc

def log(m, text):
    f = m.BOX / "log"; fd = os.open(f, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "a") as h: h.write(f"{m.iso()} {os.environ.get('HIVE_NAME')} {text}\n")

def tries(m):
    try: ls = (m.BOX / "tries.jsonl").read_text().splitlines()
    except FileNotFoundError: return []
    return [json.loads(l) for l in ls if l.strip()]   # a line that won't read stops buying rather than losing count

def tried(m, **e):
    with open(m.BOX / "tries.jsonl", "a") as f: f.write(json.dumps({"at": m.iso(), **e}) + "\n"); f.flush(); os.fsync(f.fileno())

def count(m, name, do, shop=None):
    """An attempt is on the books before it starts, so one that fails counts too. The caller holds the lock its verb runs under."""
    ts, day = tries(m), m.now() - m.dt.timedelta(days=1)
    mine = sum(t.get("do") == do and t.get("agent") == name and m.parse_t(t["at"]) > day for t in ts)
    most = QUOTES_DAY if do == "quote" else ASKS_DAY
    if mine >= most: raise No(f"{most} {do}s a day is the most for one agent: go on tomorrow, or put it on the Orders page with `hive order new`")
    if do == "ask" and sum(t.get("do") == "ask" and m.parse_t(t["at"]) > day for t in ts) >= ASKS_ALL: raise No(f"agents in the sandbox have asked {ASKS_ALL} times today, the most there may be: go on tomorrow")
    if shop:
        n = 0
        for t in ts:
            if t.get("shop") == shop: n = 0 if t.get("do") == "reset" else n + (t.get("do") == "quote")
        if n >= SHOP_QUOTES: raise No(f"{SHOP_QUOTES} quotes have been read at this shop from the sandbox, the most there may be: the owner starts the count again")
    tried(m, do=do, agent=name, **({"shop": shop} if shop else {}))

def box_max(m):
    try: v = json.loads(m.CONF.read_text()).get("box_month_max")
    except (OSError, ValueError, AttributeError): v = None
    if type(v) not in (int, float) or not 0 < v < 1e6: return 0
    return round(v * 100)

def box_spent(m):
    """As the owner's own month counts: every boxed ask still open or done this month, and every one Link ever approved. Test buys too."""
    ym = m.now().strftime("%Y-%m")
    return sum(int(b.get("amount") or 0) for b in m.buys().values() if b.get("boxed") and (b.get("was_approved") or b.get("status") not in {"denied", "expired", "failed", "canceled"})
               and str(b.get("first_asked") or b.get("updated") or "")[:7] == ym)

def own(m, name, bid):
    b = m.buys().get(bid)   # the whole id, and only a buy this agent asked for from the sandbox
    if not b or b.get("agent") != name or not b.get("boxed"): raise No(f"no buy of yours has that id: `hive buy list` shows them")
    return b

def state(m, b):
    s = b.get("status"); bid = b["id"]
    return s + {"approved": f": `hive buy record {bid}` starts the checkout", m.STARTED: ": a post wakes you when it ends", m.CHECK: ": the order may be placed; the owner looks at the shop and closes it",
                m.ORDERED: ": the order may be placed", "done": ": bought", "canceled": ": nothing more happens with it"}.get(s, ": the owner hasn't answered yet; a post wakes you" if s in m.OPEN else "")

def card(m, b):
    """The fixed list of fields an agent may see of its own buy."""
    cur = b.get("currency") if b.get("currency") in m.CURRENCIES else "usd"
    f = {"id": b["id"], "state": b.get("status"), "shop": m.said(b.get("merchant"), 80), "item": m.said(b.get("item"), 120), "total": m.fmt(int(b.get("amount") or 0), cur),
         "shipping": m.fmt(int(b.get("shipping") or 0), cur), "tax": m.fmt(int(b.get("tax") or 0), cur)}
    if re.fullmatch(r"\d{4}", str(b.get("last4") or "")): f["last4"] = b["last4"]
    if type(b.get("charged")) is int: f["charged"] = m.fmt(b["charged"], cur)
    return f

def quote(m, name, v):
    sf = shop = None
    def look():
        nonlocal sf, shop
        sf, shop, _ = m.shop_of(v["shop"])
    if not passes(look):
        have = sorted(p.stem for p in (m.FILE.parent / "shops.d").glob("*.json"))
        raise No("that shop has no shop file that works. " + (f"Shops with one: {', '.join(have)}. " if have else "No shop has one yet. ") + ELSEWHERE)
    try: its = sf.items(shop, v["items"])
    except sf.ShopError: raise No(f"at {shop['name']} each product is ID:QTY, with an id that fits {shop['product']['id']} in full, a whole number from 1 to {shop['product']['max_qty']}, and no product twice") from None
    with m.held("box-quote", 0) as lock:
        if lock is None: raise No("another quote is being read: try again in a few minutes")
        count(m, name, "quote", shop["key"])
        have = {p.name for p in m.QUOTES.glob("q_*.json")} if m.QUOTES.is_dir() else set()
        rc = run(m, "quote", f"--shop={shop['key']}", *(f"--item={i['id']}:{i['qty']}" for i in its), timeout=QUOTE_S + 90, HIVE_BUY_RUN_MAX=str(QUOTE_S))
        new = [json.loads(p.read_text()) for p in m.QUOTES.glob("q_*.json") if p.name not in have] if rc == 0 else []
        q = next((q for q in new if q.get("agent") == name and q.get("shop") == shop["key"]), None)
    if not q: raise No(f"no quote from {shop['name']}: its pages didn't go the way its shop file says. A product may be sold out, the total may be over the limit for one purchase, or the shop changed its pages. " + ELSEWHERE)
    cur = q["currency"]
    return "\n".join([*(f"{int(l['qty']):4} x \"{m.said(l['title'], 80)}\" ({i['id']})  {m.fmt(int(l['amount']), cur)}" for l, i in zip(q["lines"], its)),
                      f"shipping {m.fmt(int(q['shipping']), cur)}, tax {'included' if q.get('tax_included') else m.fmt(int(q['tax']), cur)}, total {m.fmt(int(q['total']), cur)} at {shop['name']} (the titles are the shop's words)",
                      f"quote {q['id']}, good for {m.QUOTE_HOURS} h: hive buy ask --quote {q['id']} --why \"...\""])

def unsaid(m, b):
    """The post for a request that Link has and whose card never went out. One marked "over" (Link lets the shop charge more than a limit allows) is
    ended instead, by the module's own cancel and post; else the post says how much more the shop may charge, and a yes covers that from then on."""
    if b.get("over"): passes(m.over_limit, b["id"]); raise No("Link would let the shop charge more than the total, and that can't stand: nothing was bought, and a post says so")
    more = f" {m.buffer_over(b, b['buffer'])}" if b.get("buffer") else ""
    if m.post(b, f"Asking to buy {b['item']} at {b['merchant']} for {m.fmt(b['amount'], b['currency'])} (shipping and tax included).{more} Approve or decline it in your Link app. Nothing is spent unless you approve in Link.", as_="buy") is not False and more: m.told(b)

def ask(m, name, v):
    qid, why = v["quote"], v["why"].strip()
    if len(why) < 20: raise No("--why: a sentence for the owner on why this is needed")
    try: q = json.loads((m.QUOTES / f"{qid}.json").read_text()) if re.fullmatch(r"q_[0-9a-f]{12}", qid) else None
    except (OSError, ValueError): q = None
    if not q or q.get("agent") != name: raise No("no quote of yours has that id: `hive buy quote` gives one")
    thread = os.environ.get("HIVE_THREAD") or ""
    if not thread: raise No("this run has no thread to ask in")
    test = False
    with contextlib.suppress(OSError, ValueError, AttributeError): test = json.loads(m.CONF.read_text()).get("box_test") is True   # the owner's file: an agent can't ask for test mode
    with m.held("box-ask", 5) as lock:   # from the checks to the ledger's line: two asks can't both fit under one limit
        if lock is None: raise No("another ask is on its way to Link: try again in a minute")
        bs = m.buys().values()
        if m.now() - m.parse_t(q["at"]) > m.dt.timedelta(hours=m.QUOTE_HOURS): raise No(f"that quote is over {m.QUOTE_HOURS} h old: quote again")
        if any(b.get("quote") == qid for b in bs): raise No("that quote was already asked: `hive buy list` shows it; quote again for another")
        mine = next((b for b in bs if b.get("agent") == name and b.get("boxed") and b.get("status") in m.LIVE), None)
        if mine: raise No(f"you still have {mine['id']} open ({mine['status']}): one at a time")
        most, spent, cur = box_max(m), box_spent(m), q["currency"]
        if not most: raise No("the owner hasn't set how much agents in the sandbox may ask for in a month (\"box_month_max\"), so none can ask. " + ELSEWHERE)
        if spent + q["total"] > most: raise No(f"{m.fmt(q['total'], cur)} would go over what agents in the sandbox may ask for this month ({m.fmt(most, cur)}, {m.fmt(spent, cur)} of it used)")
        if m.cap_no(q["total"], cur): raise No("the total is over the limit for one purchase")
        if not passes(m.month_check, q["total"], cur): raise No("it would go over the owner's limit for this month")
        if not passes(m.shop_open, q["url"], q["merchant"], test, True): raise No("another order at this shop is being placed, or waits for the owner to look whether it went through: no new ask there until that one is closed")
        if not passes(m.quote_spec, argparse.Namespace(quote=qid, why=why, thread=thread, test=test)): raise No("the shop file changed since that quote: quote again")
        count(m, name, "ask")
        rc = run(m, "ask", f"--quote={qid}", f"--why={why}", f"--thread={thread}", *(["--test"] if test else []), timeout=300)
        b = next((b for b in m.buys().values() if b.get("quote") == qid), None)
    if b and b.get("status") == m.ASKING: raise No("Link gave no answer, but it may have the request: don't ask again, a post follows")
    if not b or rc != 0 and b.get("status") not in m.LIVE: raise No("Link or a rule outside refused it: nothing was asked and nothing was bought. The owner finds the reason in ~/.hive/buy-box/log")
    if b["id"] not in (m.HOME / "board.jsonl").read_text(errors="replace"):   # Link has the request, and the module stopped before its card went out
        unsaid(m, b)
    return f"{b['id']}  {state(m, b)}. End your turn."

def record(m, name, v):
    b = own(m, name, v["id"]); bid = b["id"]
    if b.get("status") != "approved": raise No(f"it is {state(m, b)}. Only an approved buy whose checkout hasn't run can be checked out")
    with m.held("box-start", 0) as lock:
        if lock is None or running(m): raise No("another checkout is running: try again in a few minutes")
        with open(os.open(m.BOX / "log", os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600), "a") as out:
            p = subprocess.Popen([sys.executable, "-I", str(Path(__file__).resolve()), "checkout", bid], stdin=subprocess.DEVNULL, stdout=out, stderr=out, start_new_session=True, cwd=str(m.HOME))
        end = time.time() + 20   # until it holds the checkout lock, so the next one sees it
        while time.time() < end and p.poll() is None and not running(m): time.sleep(0.1)
        if p.poll() is not None and m.buys()[bid].get("status") == "approved": raise No("the checkout didn't start: nothing was bought. A post says why")
        if p.poll() is None and not running(m): raise No("the checkout is slow to start: a post wakes you at its end. Don't start it again")
    return f"{bid} started: the checkout runs outside the sandbox. End your turn; a post wakes you when it is over."

def running(m):
    if any(b.get("status") == m.STARTED for b in m.buys().values()): return True
    with m.held("box-checkout", 0) as lock: return lock is None

def checkout(m, bid):
    """The detached end of `record`. The module posts how the checkout ended; one that never began has nobody else to say so."""
    with m.held("box-checkout", 5) as lock:
        rc = run(m, "record", bid, timeout=m.RUN_MAX + 300) if lock is not None else None
        b = m.get(bid, exact=True)
        if b.get("status") == "approved":
            m.post(b, f"{m.wake_name(b)}The checkout for {b['item']} at {b['merchant']} didn't start: nothing was bought. The shop file may have changed since the quote, the delivery details may be missing, or an order "
                      f"at this shop may still wait for the owner's look. `hive buy cancel {bid}` gives the card back.", as_="buy")
    return rc or 0

def cancel(m, name, v):
    b = own(m, name, v["id"]); bid = b["id"]
    if b.get("status") in m.ENDED: raise No(f"it is over already: {state(m, b)}")
    if m.closed_to_agents(b): raise No(f"it is {state(m, b)}. It can't be canceled now")
    rc = run(m, "cancel", f"--why={v.get('why', '')}", "--", bid, timeout=300); b = m.buys()[bid]
    if rc or b.get("status") != "canceled": raise No(f"it couldn't be canceled: it is {state(m, b)}")
    return f"{bid} canceled: nothing was bought"

def serve(req, name):
    do, v = checked(req); m = module()
    if do == "quote": return quote(m, name, v)
    if do == "ask": return ask(m, name, v)
    if do == "record": return record(m, name, v)
    if do == "cancel": return cancel(m, name, v)
    if do == "wait": b = own(m, name, v["id"]); return f"{b['id']}  {state(m, b)}"
    if do == "show": return json.dumps(card(m, own(m, name, v["id"])), indent=1, ensure_ascii=False)
    bs = sorted((b for b in m.buys().values() if b.get("agent") == name and b.get("boxed")), key=lambda b: str(b.get("updated")), reverse=True)[:20]
    return "\n".join(f"{c['id']}  {c['state']}  {c['total']}  {c['shop']}  {c['item']}" for c in (card(m, b) for b in bs)) or "you have no buys"

def main(argv):
    if argv == ["serve"]:
        try: out = {"out": serve(json.loads(sys.stdin.read(65536)), os.environ["HIVE_NAME"])}
        except No as x: out = {"err": f"buy: {x}"}
        except Exception as x:   # its words can hold a path or a page's text
            print(f"buybox: {type(x).__name__}: {x}", file=sys.stderr); out = {"err": "buy: something went wrong outside the sandbox. `hive buy list` shows what is on the books"}
        print(json.dumps(out)); return 0
    if len(argv) == 2 and argv[0] == "checkout": return checkout(module(), argv[1])
    if len(argv) == 2 and argv[0] == "reset":
        if os.environ.get("HIVE_NAME"): print("the owner starts a shop's count again, not an agent", file=sys.stderr); return 1
        m = module(); tried(m, do="reset", shop=argv[1]); print(f"{argv[1]}: quotes from the sandbox count from 0 again"); return 0
    print(__doc__, file=sys.stderr); return 2

if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
