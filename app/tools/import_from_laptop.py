"""One-time move of the laptop version's data (~/MirrorMode) into the Home agent.

Reads the journal and chat databases, settings, goal, coach memory and the daily summary, and POSTs them to
/agents/home/<name>/import. Re-running replaces the imported tables. Photos and voice notes are uploaded separately.
Usage: python3 import_from_laptop.py [--url http://localhost:5173] [--name me]
"""
import argparse, json, os, sqlite3, urllib.request

p = argparse.ArgumentParser()
p.add_argument("--url", default="http://localhost:5173")
p.add_argument("--name", default="me")
a = p.parse_args()
H = os.path.expanduser(os.environ.get("MIRROR_HOME", "~/MirrorMode"))
token = next(l.split("=", 1)[1].strip() for l in open(os.path.join(os.path.dirname(__file__), "..", ".dev.vars")) if l.startswith("IMPORT_TOKEN="))

def rows(db, table, drop=()):
    con = sqlite3.connect(os.path.join(H, "data", db)); con.row_factory = sqlite3.Row
    out = [{k: r[k] for k in r.keys() if k not in drop} for r in con.execute(f"SELECT * FROM {table}")]
    con.close(); return out

def read(path):
    try: return open(os.path.join(H, path)).read()
    except FileNotFoundError: return None

def media_key(path):
    """Old rows store absolute or home-relative file paths; the new app stores R2 keys under media/."""
    if not path: return None
    rel = path[len(H) + 1:] if path.startswith(H) else path
    return "media/" + rel

tables = {t: rows("mirror.sqlite", t) for t in ["meals", "workouts", "sets", "weights", "diary", "health_daily", "body_estimates"]}
for m in tables["meals"]: m["photo_path"] = media_key(m.get("photo_path"))
for b in tables["body_estimates"]: b["photo_path"] = media_key(b.get("photo_path"))

msgs = rows("communicator.sqlite", "messages", drop=("thread", "updated_at"))
for m in msgs:
    att = json.loads(m["attachments"] or "[]")
    m["attachments"] = json.dumps([{k: v for k, v in {**x, "key": media_key(x.get("file"))}.items() if k != "file"} for x in att])
    if m["status"] in ("queued", "processing"): m["status"] = "error"
tables["messages"] = msgs

cfg = json.load(open(os.path.join(H, "config.json")))
settings = {k: cfg[k] for k in ("timezone", "plan", "heightCm", "age", "startWeight", "targetWeight", "morningTime") if k in cfg}
kv = {"settings": settings}
goal = read("goal/goal.json")
if goal:
    g = json.loads(goal)
    # goal.json stores the photo relative to the home folder ("goal/goal.jpg") or as an absolute path.
    if g.get("photo"): g["photo"] = media_key(g["photo"] if g["photo"].startswith("/") else os.path.join(H, g["photo"]))
    kv["goal"] = g
summary = read("profile/summary.txt")
if summary: kv["summary"] = {"text": summary.strip().split("\n")[0], "at": None}

memory = []
for coach in ("orchestrator", "gym", "food"):
    root = os.path.join(H, "coaches", coach, "memory")
    for dirpath, _, files in os.walk(root):
        for f in files:
            if f.endswith(".md"):
                full = os.path.join(dirpath, f)
                memory.append({"coach": coach, "path": os.path.relpath(full, root), "content": open(full).read()})
about = read("shared/ABOUT_ME.md")
if about: memory.append({"coach": "shared", "path": "ABOUT_ME.md", "content": about})

body = json.dumps({"tables": tables, "kv": kv, "memory": memory}).encode()
req = urllib.request.Request(f"{a.url}/agents/home/{a.name}/import", data=body, method="POST",
                             headers={"authorization": f"Bearer {token}", "content-type": "application/json"})
print(urllib.request.urlopen(req, timeout=60).read().decode())
