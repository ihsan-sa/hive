"""Search before asking (hive-meta K145): the words of a post's question lines, for a kb find the poster sees.

K143 (projects/hive-meta/find-follow-by-source.md) found 3 of 20 agent-to-agent questions that a written rule or kb note
already answered. hive post runs this only when config `ask_nudge` is true."""
import re

CODE = re.compile(r"```.*?```|`[^`]*`", re.S)
MENTION = re.compile(r"@[\w-]+")
POSTID = re.compile(r"\b[0-9a-f]{12}\b")
STOP = set("a an the of to in on at for is are was were be been do does did can could would should will i you we it this that "
           "and or but if so as by with from any your my our their there here what which who where when how why".split())


def question_words(text, cap=14):
    """The content words of the question sentences (ending in ?), outside code; '' when there is no question."""
    text = CODE.sub(" ", text)
    out = []
    for s in re.split(r"(?<=[.?!])\s+|\n+", text):
        if not s.rstrip().endswith("?"): continue
        s = POSTID.sub(" ", MENTION.sub(" ", s))
        out += [w for w in re.findall(r"[A-Za-z][\w'-]+", s) if w.lower() not in STOP]
    seen = list(dict.fromkeys(out))
    return " ".join(seen[:cap])


def top(text, pid, timeout=8.0, n=3):
    """(words, hits, secs): kb find on the question words, board posts at or after `pid` left out, at most n hits.
    Never raises; a slow or failed search gives no hits. Run with HIVE_KB_TEST=1 so it doesn't count as the agent's own find."""
    import os, subprocess, time
    q = question_words(text)
    if not q: return "", [], 0.0
    t = time.time()
    try:
        out = subprocess.run(["kb", "find", "-n", "8", q], capture_output=True, text=True, timeout=timeout,
                             env={**os.environ, "HIVE_KB_TEST": "1"}).stdout
    except (OSError, subprocess.SubprocessError): return q, [], round(time.time() - t, 1)
    hits = []
    for line in out.splitlines()[1:]:
        if not line.strip() or line.startswith(("A/ =", "Answering", "===")) or not line.split()[0].count(":"): continue
        ref = line.split()[0]
        if ref.startswith("board:") and ref.split(":")[1] >= pid: continue
        hits.append(line.rstrip())
    return q, hits[:n], round(time.time() - t, 1)


def say(hits):
    if not hits: return ""
    return ("hive post: before you wait on the answer, the kb may already hold it (kb open PATH:LINE reads one; "
            "if it answers you, say so in the thread so nobody spends a run on it):\n" + "\n".join("  " + h[:200] for h in hits))
