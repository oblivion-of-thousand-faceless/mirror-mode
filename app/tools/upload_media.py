"""One-time upload of the laptop version's photos and voice notes (~/MirrorMode/inbox and goal/) to the media store.
Keys match what import_from_laptop.py wrote into the journal: media/<path relative to ~/MirrorMode>.
Usage: python3 upload_media.py [--url http://localhost:5173]
"""
import argparse, mimetypes, os, urllib.request

p = argparse.ArgumentParser(); p.add_argument("--url", default="http://localhost:5173"); a = p.parse_args()
H = os.path.expanduser(os.environ.get("MIRROR_HOME", "~/MirrorMode"))
token = next(l.split("=", 1)[1].strip() for l in open(os.path.join(os.path.dirname(__file__), "..", ".dev.vars")) if l.startswith("IMPORT_TOKEN="))
n = 0
for top in ("inbox", "goal"):
    for dirpath, _, files in os.walk(os.path.join(H, top)):
        for f in files:
            full = os.path.join(dirpath, f)
            key = "media/" + os.path.relpath(full, H)
            req = urllib.request.Request(f"{a.url}/{urllib.request.quote(key)}", data=open(full, "rb").read(), method="PUT",
                                         headers={"authorization": f"Bearer {token}", "content-type": mimetypes.guess_type(f)[0] or "application/octet-stream"})
            urllib.request.urlopen(req, timeout=60).read(); n += 1
print(f"uploaded {n} files")
