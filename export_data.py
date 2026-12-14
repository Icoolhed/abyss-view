"""Exports a vault as test data for the standalone preview (the plugin reads Obsidian's own index instead).
Usage: python export_data.py <vault folder> data.js"""
import json, os, re, sys
vault, out = sys.argv[1], sys.argv[2]
pal_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "palette.json")
PAL = json.load(open(pal_file, encoding="utf-8")) if os.path.exists(pal_file) else {}
files = []
for d, dirs, fs in os.walk(vault):
    dirs[:] = [x for x in dirs if not x.startswith(".")]
    rel = os.path.relpath(d, vault).replace("\\", "/")
    for f in fs:
        if f.endswith(".md"):
            files.append((("" if rel == "." else rel + "/") + f, os.path.join(d, f)))
by_name = {os.path.basename(p)[:-3].lower(): i for i, (p, _) in enumerate(files)}
top = {p.split("/")[0] for p, _ in files if "/" in p}
def group(p):
    if "/" in p: return p.split("/")[0]
    n = p[:-3]
    for t in sorted(top, key=len, reverse=True):
        if n.startswith(t): return t
    return "Rot"
def colour(p, g):
    best = None
    for k, v in PAL.items():
        if (p.startswith(k + "/") or g == k) and (best is None or len(k) > len(best[0])): best = (k, v)
    h = (best[1] if best else "#8c98a4").lstrip("#")
    return [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
edges, deg = set(), [0] * len(files)
for i, (p, full) in enumerate(files):
    txt = open(full, encoding="utf-8", errors="ignore").read()
    for m in re.findall(r"\[\[([^\]|#]+)", txt):
        j = by_name.get(m.strip().split("/")[-1].lower())
        if j is not None and j != i: edges.add((min(i, j), max(i, j)))
for a, b in edges: deg[a] += 1; deg[b] += 1
nodes = []
for i, (p, full) in enumerate(files):
    g = group(p)
    nodes.append({"path": p, "name": os.path.basename(p)[:-3], "group": g, "color": colour(p, g), "deg": deg[i], "mtime": int(os.path.getmtime(full) * 1000)})
data = {"vault": os.path.basename(os.path.normpath(vault)), "nodes": nodes, "edges": sorted(edges)}
open(out, "w", encoding="utf-8").write(("DATA=" + json.dumps(data) + ";") if out.endswith(".js") else json.dumps(data))
print(len(nodes), "notes", len(edges), "links", len({n["group"] for n in nodes}), "groups")
