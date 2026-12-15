"""Print the last N messages with steps: python3 watch.py [N]"""
import json, os, sys, urllib.request
cfg = json.load(open(os.path.expanduser("~/MirrorMode/config.json")))
n = sys.argv[1] if len(sys.argv) > 1 else "6"
req = urllib.request.Request(f"http://127.0.0.1:{cfg['port']}/v1/messages?limit={n}", headers={"Authorization": f"Bearer {cfg['token']}"})
for m in json.load(urllib.request.urlopen(req, timeout=10)):
    print(f"[{m['role']}/{m['coach']}] {m['status']}  {m['text'][:400]!r}")
    if m.get("transcript"): print("   transcript:", m["transcript"][:300])
    for s in m["steps"]: print(f"   - {s['state']:7} {s['label']}  {s.get('detail') or ''}")
