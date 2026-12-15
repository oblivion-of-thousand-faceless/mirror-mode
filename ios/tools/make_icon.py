"""Draws the Mirror_Mode app icon: wordmark-style "m_" in Righteous with the amber underscore."""
import sys
from PIL import Image, ImageDraw, ImageFont
S = 1024
font_path, out = sys.argv[1], sys.argv[2]
img = Image.new("RGB", (S, S), (12, 15, 17))
d = ImageDraw.Draw(img)
f = ImageFont.truetype(font_path, 600)
text = "m"
bbox = d.textbbox((0, 0), text, font=f)
w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
x = (S - w) / 2 - bbox[0] - 60
y = (S - h) / 2 - bbox[1] + 10
d.text((x, y), text, font=f, fill=(238, 242, 243))
# amber underscore = load colour
ux = x + bbox[0] + w + 28
d.rounded_rectangle([ux, y + bbox[1] + h - 46, ux + 150, y + bbox[1] + h + 4], radius=25, fill=(242, 169, 59))
img.save(out)
