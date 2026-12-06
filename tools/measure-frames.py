import os, json
import numpy as np
from PIL import Image

ws = r"C:\Users\acer\AppData\Local\hermes\cache\browser-use\workspace\local-e4b599c33d4da358c54623e3b1ac0c998b1a3f5a37c14d2f57c8ffdc501808d6"
res = {}
for g in ["idle", "core", "heart"]:
    rows = []
    for i in range(8):
        im = Image.open(os.path.join(ws, f"v-{g}-{i}.png")).convert("RGB")
        a = np.asarray(im).astype(np.int16)
        h, w, _ = a.shape
        bright = a.max(axis=2) > 110
        mask = np.zeros_like(bright)
        mask[:, : int(w * 0.72)] = True
        mask[int(h * 0.90):, :] = False
        m = bright & mask
        ys, xs = np.where(m)
        if len(ys) == 0:
            rows.append(None)
            continue
        rows.append(
            dict(
                top=int(ys.min()),
                bottom=int(ys.max()),
                left=int(xs.min()),
                right=int(xs.max()),
                bot_margin_pct=round((h - 1 - ys.max()) / h * 100, 1),
                top_margin_pct=round(ys.min() / h * 100, 1),
                w=w,
                h=h,
                px=int(m.sum()),
            )
        )
    res[g] = rows
print(json.dumps(res, indent=1))
