"""Send a test message to the local Home agent and wait for the reply.
Usage: python3 send.py "text" [--name test] [--coach gym] [--photo file.jpg] [--url http://localhost:5173] [--wait 300]
"""
import argparse, base64, json, mimetypes, os, time, urllib.request, uuid

p = argparse.ArgumentParser()
p.add_argument("text", nargs="?", default=""); p.add_argument("--coach"); p.add_argument("--photo", action="append", default=[])
p.add_argument("--url", default="http://localhost:5173"); p.add_argument("--wait", type=int, default=300)
p.add_argument("--name", default="test", help="Home agent to talk to; tests use the copy named test, never your own data")
a = p.parse_args()
token = next(l.split("=", 1)[1].strip() for l in open(os.path.join(os.path.dirname(__file__), "..", ".dev.vars")) if l.startswith("IMPORT_TOKEN="))
H = {"authorization": f"Bearer {token}", "content-type": "application/json"}
att = [{"kind": "photo", "mime": mimetypes.guess_type(f)[0] or "image/jpeg", "data": base64.b64encode(open(f, "rb").read()).decode()} for f in a.photo]
mid = str(uuid.uuid4())
body = json.dumps({"id": mid, "text": a.text, "coach": a.coach, "attachments": att}).encode()
seq = json.load(urllib.request.urlopen(urllib.request.Request(f"{a.url}/agents/home/{a.name}/send", data=body, method="POST", headers=H), timeout=60))["seq"]
end = time.time() + a.wait
while time.time() < end:
    msgs = json.load(urllib.request.urlopen(urllib.request.Request(f"{a.url}/agents/home/{a.name}/messages?after={seq}", headers=H), timeout=30))
    replies = [m for m in msgs if m["role"] == "coach"]
    if replies and all(m["status"] != "processing" for m in replies):
        for m in replies:
            print(f"--- {m['coach']} [{m['status']}] steps: {[s['label'] + ('' if not s.get('detail') else ' (' + s['detail'] + ')') for s in m['steps']]}\n{m['text']}")
        break
    time.sleep(3)
else:
    print("TIMEOUT waiting for reply")
