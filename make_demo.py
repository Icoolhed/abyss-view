"""Writes demo-data.js: a made-up vault, so the standalone preview (test.html) has something to show.
Usage: python make_demo.py"""
import json, os, random
random.seed(7)
PROJECTS = [("Inbox", 34, "#8c98a4"), ("Orbit Engine", 30, "#ff9248"), ("Field Notes", 24, "#3fc7c7"), ("Tide Tracker", 20, "#c77dff"),
            ("Reading", 16, "#4c8dff"), ("Garden Log", 12, "#6ed897"), ("Lighthouse", 10, "#ffd166"), ("Paper Kites", 9, "#ff7a6b"),
            ("Recipes", 8, "#7fd1ff"), ("Synth Patches", 7, "#5ee6d0"), ("Travel", 6, "#d9c27a"), ("Workshop", 5, "#9b7bff"),
            ("Letters", 4, "#f6efe0"), ("Archive", 3, "#8c98a4")]
WORDS = "plan sketch review draft idea notes log outline questions summary roadmap list test study brief map".split()
now = 1796000000000; nodes = []; edges = set()
for name, count, colour in PROJECTS:
    h = colour.lstrip("#"); rgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]; first = len(nodes)
    for k in range(count):
        title = "%s - %s %d" % (name, random.choice(WORDS).capitalize(), k + 1)
        nodes.append({"path": "%s/%s.md" % (name, title), "name": title, "group": name, "color": rgb, "deg": 0,
                      "mtime": now - int(random.random() ** 2 * 60 * 864e5), "ctime": now - int((0.2 + random.random()) * 200 * 864e5)})
    for k in range(1, count):          # every project hangs together, with a hub note and a few cross links
        edges.add((first, first + k) if random.random() < 0.55 else tuple(sorted((first + random.randrange(k), first + k))))
for _ in range(40):
    a, b = random.randrange(len(nodes)), random.randrange(len(nodes))
    if a != b: edges.add(tuple(sorted((a, b))))
for a, b in edges: nodes[a]["deg"] += 1; nodes[b]["deg"] += 1
data = {"vault": "Demo", "nodes": nodes, "edges": sorted(edges)}
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "demo-data.js"), "w", encoding="utf-8", newline="\n").write("var DATA=" + json.dumps(data) + ";")
print(len(nodes), "notes", len(edges), "links")
