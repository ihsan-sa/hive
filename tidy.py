#!/usr/bin/env python3
"""The tidy audit (the person, 2026-11-08, post 110815388fca): every tidy_every_s the starter runs `tidy.py due --mark`, which costs
no model use. It lists what the agents should have done at their own hand-offs and didn't: a conversation in no focus, one still
titled by its board id, a focus whose summary is older than a result posted in it. Only when it finds something does the starter
start one agent on ~/core/tidy.md, which fixes the misses and, above all, finds out from the responsible agent's run log why it
didn't do it, so the mechanism gets fixed. The hive is time invariant when the passes find nothing: `tidy.py stats` is that measure.

  tidy.py due [--mark] [--json]   what was missed since the last mark (a Hive new to this: the whole board, each pass until one
                                  finds nothing or 2 days pass, so all its earlier work gets sorted)
  tidy.py due --mark --held       the same, the row tagged as a pass made while the rounds were held
  tidy.py due --look              no mark; misses found are logged as a held row with `waiting` (starter tidy_held)
  tidy.py due --all               what is still unsorted on the whole board, without marking
  tidy.py stats [DAYS]            misses per pass, by kind, oldest first
Records: ~/.hive/tidy.json {at: last mark}, ~/.hive/tidy.jsonl {at, since, n, [held,] file, title, summary, misses: [{kind, thread, post, agents}]} per pass."""
import argparse, glob, json, os, sys, time
from pathlib import Path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import focus as fc

HOME = Path.home(); STATE = HOME / ".hive"; MARK, LOG = STATE / "tidy.json", STATE / "tidy.jsonl"
GRACE_S = 900          # an agent still finishing its run gets its own hand-off first
SUMMARY_SLACK_S = 600   # a summary written within 10 min before the result is not stale (R33: 3 of 5 post-ask misses were this order)
CATCHUP_S = 2 * 86400   # the whole-board passes of a Hive new to this stop after 2 days, sorted or not
HOLD_MAX_S = 6 * 3600   # a run still going this long after its post is not about to hand off: the miss is reported anyway
# The starter's own threads: what runs there is housekeeping the person needn't see (tidy.md: tag them --off), never a conversation to file.
# Counted, they fed themselves on a sandboxed Hive: its agents' `hive focus tag --off` lands in the box's own focus store, which this never
# reads, so each tidy report in thread tidy was the next pass's "in no focus" miss and started the next audit (demo t1: ~45 a day, idle; k4348).
PLUMBING = {"tidy", "keeper", "improve", "kb-dream", "starter", "timers"}

def live_runs():
    """{name: start of its current run} for every run still going (~/run/NAME.json, its pid alive). An agent that posted in a thread
    in the run it is still in gets asked at that run's own Stop, so a pass in the middle of it is too early: GRACE_S counts from the
    last post, and a run waiting on a test or a helper outlives it (11-23: ae757 posted 19:29, the 19:49 pass took its thread, it
    stopped at 19:59 with the work already done for it; a79ca, live 19:50-21:36, had two of its threads taken at 20:19)."""
    out = {}
    for f in (HOME / "run").glob("*.json"):
        try:
            r = json.loads(f.read_text())
            if fc.run_live(r): out[f.stem] = fc.ts(r.get("at"))
        except (OSError, ValueError, KeyError, TypeError, AttributeError): pass
    return out

AGENT = __import__("re").compile(r"a[0-9a-f]{4}")
def is_agent(who): return bool(AGENT.fullmatch(str(who or "").lower()))
WARDEN = __import__("re").compile(r"w[0-9a-f]{4}")   # starter.WARDEN: hex, so a code like we406 is a warden. The Stop hook asks no warden for a card
def is_warden(who): return bool(WARDEN.fullmatch(str(who or "").lower()))

def runlog(name):
    """Where to read why: the agent's newest Claude transcript (from ~/run/NAME.json) and its newest session output file."""
    out = {}
    try:
        r = json.loads((HOME / "run" / f"{name}.json").read_text())
        hits = glob.glob(os.path.expanduser(r.get("login") or "~/.claude") + f"/projects/*/{r.get('session')}.jsonl")
        if hits: out["transcript"] = hits[0].replace(str(HOME) + "/", "~/")
    except (OSError, ValueError): pass
    s = sorted(glob.glob(str(HOME / "sessions" / f"{name}-*.jsonl")), key=lambda p: (os.path.getmtime(p) if os.path.exists(p) else 0, p))   # by time: the name holds no year
    if s: out["session"] = s[-1].replace(str(HOME) + "/", "~/")
    return out

def asked():
    try: return {(r.get("thread"), r.get("name")) for r in map(json.loads, filter(str.strip, fc.FILE_ASKED.read_text().splitlines()))}
    except (OSError, ValueError): return set()

LEAD = __import__("re").compile(r"^\s*(?:@\S+\s+)*(?:\([^)\n]*\)\s*)?")
def quiet(text):
    """A title quoted in the starter's @new brief: drop the leading @names and "(from ...)" and defuse any other @, so quoting a
    thread does not wake its agents again (the first pass, post 110816144744, woke two more agents and rootwarden that way)."""
    return LEAD.sub("", text).replace("@", "\uff20")

def faded():
    """{thread: when} for threads under an agent's `hive fade` mark: the person needn't look, so no focus or title is owed (a stray copy, thread tidy, 12-14)."""
    out = {}
    try: lines = (fc.STATE / "faded.jsonl").read_text().splitlines()
    except OSError: return out
    for ln in lines:
        try: r = json.loads(ln); th = r["thread"]; at = float(r["at"])
        except (ValueError, KeyError, TypeError): continue
        if r.get("off"): out.pop(th, None)
        else: out[th] = at
    return out

def revived(ps, at):   # as the dashboard does: a post from the person or for them after the mark takes the thread off grey
    return any(fc.ts(p.get("at")) >= int(at) and (p.get("from") == "person" or "person" in (p.get("to") or []) or "For you:" in str(p.get("text", ""))) for p in ps)

def run_starts():
    """{name: start of its newest run} from ~/run/NAME.json, live or not: a run the starter parks keeps its record until it resumes."""
    out = {}
    for f in (HOME / "run").glob("*.json"):
        try: out[f.stem] = fc.ts(json.loads(f.read_text()).get("at"))
        except (OSError, ValueError, KeyError, TypeError, AttributeError): pass
    return out

def limit_cuts():
    """{name: when a usage limit, a move off a spent login, or a post that broke into a compaction last ended its run} from
    ~/log.jsonl: that run got no Stop either (a47e5, 12-24: its run ended "by": "moved", and the pass 2 min later took the thread its
    resumed run was still working in; a1315, 12-27: a "woken" end after a "woken" row with "yielded", so no summary ask before the pass).
    Any other "woken" end came after a Stop."""
    out, yielded = {}, set()
    try:
        with (HOME / "log.jsonl").open() as f:
            for line in f:
                if '"by": "limit"' not in line and '"by": "moved"' not in line and '"by": "woken"' not in line and '"yielded"' not in line: continue
                try:
                    r = json.loads(line)
                    if r.get("event") == "woken" and r.get("yielded"): yielded.add((r["name"], r.get("pid")))
                    elif r.get("event") == "end" and (r.get("by") != "woken" or (r["name"], r.get("pid")) in yielded): out[r["name"]] = fc.ts(r.get("at"))
                except (ValueError, KeyError, TypeError, AttributeError): pass
    except OSError: pass
    return out

def due(since, t=None, posts=None, live=None, held=None, hold=None, started=None, limited=None):
    """[{kind, thread|focus, what, agents: [{name, asked, ...runlog}]}] missed since `since`, settled for GRACE_S.
    live: live_runs() (read when None). A miss whose agent is still in the run that posted it is held, not reported: written into
    `hold` as {key: since}, and the next pass passes it back as `held`, so the thread is looked at again from that since even once
    the mark has moved past its last post (held at most HOLD_MAX_S)."""
    t = t or time.time(); st = fc.state(); posts = fc.board_posts() if posts is None else posts
    live = live_runs() if live is None else live; hold = {} if hold is None else hold
    held = {k: float(v) for k, v in held.items() if isinstance(v, (int, float))} if isinstance(held, dict) else {}   # a bad mark must not fail every pass after it
    # an agent the starter stopped at a usage or stop line (its notice carries "stop": [{name}]) and that has not started a run since is
    # parked: that run got no Stop, and its resumed run's Stop asks (focus.look_back). 12-16 ~02:57Z one stop line parked
    # a6b4f, a55cb and a94bd; the 04:04 pass took a summary and two titles from them, owed by runs that were 3-10 min from resuming
    # (hive-meta Person ladder, 121719436391: 3 of the 4 Dec 16 pickups)
    cut = {}
    for p in posts:
        if p.get("from") == "starter" and isinstance(p.get("stop"), list):
            for x in p["stop"]:
                if isinstance(x, dict) and is_agent(x.get("name")) and (c := fc.ts(p.get("at"))) <= t: cut[x["name"]] = max(cut.get(x["name"], 0), c)
    if limited is None: limited = limit_cuts() if live else {}
    for n, c in limited.items():
        if c <= t: cut[n] = max(cut.get(n, 0), c)
    if cut and started is None: started = run_starts()
    started = started or {}
    def parked(n): return n in cut and n not in live and started.get(n, 0) < cut[n]
    def resumed(n, pt):  # cut after this post and running again: its Stop still looks back to it (a2764, 12-24: limit at 01:58, resumed, reported at 02:03)
        return n in live and pt <= cut.get(n, 0) and pt >= live[n] - fc.EARLIER_S
    def going(ps, s):  # an agent posted here, since s and within HOLD_MAX_S (its own post, not anyone's), in the run it is still in, or parked: its own Stop asks it
        return any(s <= (pt := fc.ts(p.get("at"))) and t - pt < HOLD_MAX_S and ((n := str(p.get("from", "")).lower()) in live and pt >= live[n] or parked(n) or resumed(n, pt)) for p in ps)
    tagged = set()
    try: tagged = {r.get("thread") for r in map(json.loads, filter(str.strip, fc.FILE.read_text().splitlines())) if r.get("kind") == "tag"}
    except (OSError, ValueError): pass
    by = {}
    for p in posts: by.setdefault(p["thread"], []).append(p)
    ask, out, grey = asked(), [], faded()
    def who(th, kind, since=since):
        names = []
        for p in sorted(by.get(th, []), key=lambda p: fc.ts(p.get("at"))):
            n = str(p.get("from", "")).lower()
            if is_agent(n) and fc.ts(p.get("at")) >= since and n not in names: names.append(n)
        return [{"name": n, "asked": (th, n) in ask, **runlog(n)} for n in names[-3:]]
    def last_agent(th, since=since):  # the newest agent post since `since` in the thread: the one to read to see why
        ps = [p for p in by.get(th, []) if is_agent(p.get("from")) and fc.ts(p.get("at")) >= since]
        return max(ps, key=lambda p: fc.ts(p.get("at")))["id"] if ps else None
    for th, ps in by.items():
        s = min(since, held.get(th, since))
        last = max(fc.ts(p.get("at")) for p in ps)
        if last < s: continue
        if t - last < GRACE_S:   # still settling: a held thread keeps its hold (a reply by the person in the window would otherwise lose it for good)
            if th in held: hold[th] = held[th]
            continue
        if not any(is_agent(p.get("from")) and fc.ts(p.get("at")) >= s for p in ps): continue
        if fc.test_chat(th, ps): continue
        first = min(ps, key=lambda p: fc.ts(p.get("at"))); title = quiet((str(first.get("text", "")).strip().splitlines() or [""])[0])[:70]
        mine = []
        if th in grey and not revived(ps, grey[th]): continue
        if th not in tagged and not th.endswith("-security-read") and th not in PLUMBING and fc.focus_of(st, th, posts) is None:  # a rootwarden read of one PR is plumbing, not a line of work (R38-1)
            mine.append({"kind": "file", "thread": th, "post": last_agent(th, s), "what": f"in no focus: {title}", "agents": who(th, "file", s)})
        if not fc._titled(th):
            mine.append({"kind": "title", "thread": th, "post": last_agent(th, s), "what": f"no title, shows: {title}", "agents": who(th, "title", s)})
        if mine and going(ps, s): hold[th] = s
        else: out += mine
    for f in st["foci"]:
        ths = {th for th, fid in st["tags"].items() if fid == f["id"]} | {x for x in (f.get("thread"), f["id"]) if x}
        ths = {x for x in ths if not fc.asked_only(x)}
        rt, p = fc.newest_result(ths, [x for x in posts if not is_warden(x.get("from"))])   # a warden's ruling owes the card nothing: inbox.focus_nudge never asks one
        s = f.get("summary"); sat = float(s.get("at") or 0) if s else 0; hk = "focus:" + f["id"]; hs = min(since, held.get(hk, since))
        if p and p.get("via") != "relay" and rt >= hs and t - rt >= GRACE_S and rt - sat > SUMMARY_SLACK_S:  # a starter relay of a run that ended without posting comes after its Stop: no check could have asked (a77d0, ac623 on 11-19)  # a summary written just before the result post (the Stop nudge order) is current
            if going([p], hs): hold[hk] = hs; continue   # the result's agent is still in the run that posted it: its Stop asks for the card
            n = str(p.get("from", "")).lower()
            out.append({"kind": "summary", "focus": f["id"], "thread": p.get("thread"), "post": p.get("id"), "what": f"summary of {f['name']} is older than {n}'s result {p.get('id')}",
                        "agents": [{"name": n, "asked": None, "nudged": nudged_since(n, rt), **runlog(n)}]})
    return out

def nudged_since(name, t):
    """Did the Stop hook ask `name` about a focus summary after time `t`? The mark is "RUN_AT TIME", overwritten at each ask: its mere existence says only that the agent was asked once, ever."""
    try: return float((STATE / "focus-asked" / name).read_text().split()[1]) >= t
    except (OSError, ValueError, IndexError): return False

def fmt(items):
    if not items: return "nothing missed"
    rows = []
    for i in items:
        ag = "; ".join(f"{a['name']} ({'asked at Stop' if a['asked'] else 'never asked' if a['asked'] is False else 'nudged at Stop' if a.get('nudged') else 'no summary nudge since that result'}"
                       + "".join(f", {k} {v}" for k, v in a.items() if k in ("transcript", "session")) + ")" for a in i["agents"]) or "no agent"
        rows.append(f"- {i['kind']}: {i.get('focus') or ''}{' ' if i.get('focus') else ''}#{i['thread']}: {i['what']}\n    who: {ag}")
    return "\n".join(rows)

def main(argv=None):
    ap = argparse.ArgumentParser(prog="tidy.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("due"); p.add_argument("--mark", action="store_true"); p.add_argument("--json", action="store_true")
    p.add_argument("--held", action="store_true", help="with --mark: tag the row as a pass made while the hive's rounds were held (starter tidy_held)")
    p.add_argument("--look", action="store_true", help="misses found are logged as a look (a held row with `waiting`), the mark stays: the first pass after the hold still reports them")
    p.add_argument("--all", action="store_true", help="the whole board, whatever the mark: what is still unsorted (a long first list is cut off in the post)")
    p = sp.add_parser("stats"); p.add_argument("days", nargs="?", type=float, default=7)
    p = sp.add_parser("report", help="24 h totals and, per nonzero pass, who and which post missed"); p.add_argument("--hours", type=float, default=24)
    a = ap.parse_args(argv); t = time.time()
    if a.cmd == "report":
        try: rows = [json.loads(l) for l in LOG.read_text().splitlines() if l.strip()]
        except (OSError, ValueError): rows = []
        rows = [r for r in rows if r["at"] >= t - a.hours * 3600]
        cu = [r for r in rows if r.get("catchup")]; rows = [r for r in rows if not r.get("catchup")]
        if cu: print(f"{len(cu)} catch-up passes (old unsorted work, not counted below): {cu[0]['n']} unsorted at the first, {cu[-1]['n']} at the last")
        # a look during a hold that found misses (due --look): they are counted by the pass that marks them, so only the newest row,
        # with no such pass after it yet, counts its own
        if rows and rows[-1].get("waiting"): rows[-1] = {**rows[-1], **rows[-1]["waiting"]}
        tot = {k: sum(r.get(k, 0) for r in rows) for k in ("file", "title", "summary")}
        print(f"{len(rows)} passes in the last {a.hours:g} h: file {tot['file']}, title {tot['title']}, summary {tot['summary']}" + (f" ({h} while held)" if (h := sum(1 for r in rows if r.get("held"))) else ""))
        for r in rows:
            if not r.get("n"): continue
            print(time.strftime("%m-%d %H:%M", time.gmtime(r["at"])), f"{r['n']} misses")
            for m in r.get("misses") or [{"kind": "?", "thread": "?", "post": "not recorded (before R35)", "agents": []}]:
                print(f"  {m['kind']} #{m['thread']} post {m['post']} agents {','.join(m['agents']) or '-'}")
        if not any(r.get("n") for r in rows): print("0 misses")
        return 0
    if a.cmd == "due":
        # The first pass, as on a Hive that just updated to one with this, looks at the whole board, and so does every pass after it
        # until one finds nothing (at most CATCHUP_S): a Hive's earlier work all gets sorted into foci (the person, 2026-11-08, post 11081821428e).
        try: m = json.loads(MARK.read_text()); since = float(m["at"]) - GRACE_S
        except (OSError, ValueError, KeyError): m = {"catchup": t}; since = 0
        first = bool(m.get("catchup")) and t - m["catchup"] < CATCHUP_S
        if first or a.all: since = 0
        hold = {}
        items = due(since, t, live={} if a.all else None, held={} if first or a.all else m.get("held") or {}, hold=hold)   # --all: everything unsorted, live or not
        if a.mark:
            STATE.mkdir(parents=True, exist_ok=True)
            MARK.write_text(json.dumps({"at": t, **({"catchup": m["catchup"]} if first and items else {}), **({"held": hold} if hold else {})}))
            with LOG.open("a") as f:
                # a catch-up pass lists old unsorted work, not hand-offs missed since the last pass: flagged, counts only (no 800-entry
                # misses list per pass), and left out of report's and stats' miss totals, so the R34/R38 measure stays a hand-off measure
                f.write(json.dumps({"at": t, "since": since, "n": len(items), **({"held": True} if a.held else {}), **{k: sum(i["kind"] == k for i in items) for k in ("file", "title", "summary")},
                                    **({"catchup": True} if first else {"misses": [{"kind": i["kind"], "thread": i.get("thread"), "post": i.get("post"), "agents": [x["name"] for x in i["agents"]]} for i in items]})}) + "\n")
        elif a.look and items and not first and not a.all:
            # every look of a hold (12-15: 21 h) used to leave no row while one miss waited, and pickups_per_day read None
            row = {"n": len(items), **{k: sum(i["kind"] == k for i in items) for k in ("file", "title", "summary")},
                   "misses": [{"kind": i["kind"], "thread": i.get("thread"), "post": i.get("post"), "agents": [x["name"] for x in i["agents"]]} for i in items]}
            with LOG.open("a") as f: f.write(json.dumps({"at": t, "since": since, "n": 0, "held": True, "file": 0, "title": 0, "summary": 0, "waiting": row}) + "\n")
        print(json.dumps(items) if a.json else ("Catch-up pass: this Hive is new to sorting, so this is everything on the board still unsorted, not just since the last pass. Follow the catch-up note in tidy.md.\n" if first and items and not a.all else "") + fmt(items))
        return 0 if items else 1
    try: rows = [json.loads(l) for l in LOG.read_text().splitlines() if l.strip()]
    except (OSError, ValueError): rows = []
    rows = [r for r in rows if r["at"] >= t - a.days * 86400]
    for r in rows: print(time.strftime("%m-%d %H:%M", time.gmtime(r["at"])), f"{r['n']:3d}  file {r['file']}  title {r['title']}  summary {r['summary']}" + (f"  ({r['waiting']['n']} waiting for the hold to end)" if r.get("waiting") else "") + ("  (catch-up: old work)" if r.get("catchup") else ""))
    rows = [r for r in rows if not r.get("catchup")]
    clean = sum(1 for r in rows if not r["n"] and not r.get("waiting"))
    print(f"{len(rows)} passes, {clean} found nothing" + (f", last {rows[-1]['n']} misses" if rows else ""))
    return 0

if __name__ == "__main__":
    try: sys.exit(main())
    except Exception as e: print(f"tidy.py: {type(e).__name__}: {e}", file=sys.stderr); sys.exit(3)   # 1 means nothing missed: never on a crash
