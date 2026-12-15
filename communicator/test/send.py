"""Send a test message to the local communicator: python3 send.py [text] [--photo f] [--audio f] [--coach c]"""
import argparse, base64, json, os, urllib.request, uuid
p = argparse.ArgumentParser()
p.add_argument("text", nargs="?", default="")
p.add_argument("--photo", action="append", default=[])
p.add_argument("--audio", action="append", default=[])
p.add_argument("--coach")
a = p.parse_args()
cfg = json.load(open(os.path.expanduser("~/MirrorMode/config.json")))
att = [{"kind": "photo", "mime": "image/jpeg", "data": base64.b64encode(open(f, "rb").read()).decode()} for f in a.photo]
att += [{"kind": "audio", "mime": "audio/m4a", "data": base64.b64encode(open(f, "rb").read()).decode()} for f in a.audio]
body = json.dumps({"id": str(uuid.uuid4()), "text": a.text, "coach": a.coach, "attachments": att}).encode()
req = urllib.request.Request(f"http://127.0.0.1:{cfg['port']}/v1/messages", data=body, method="POST",
                             headers={"Authorization": f"Bearer {cfg['token']}", "content-type": "application/json"})
print(json.load(urllib.request.urlopen(req, timeout=30))["id"])
