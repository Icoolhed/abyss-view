"""Builds main.js for the plugin from core.js + wrapper.js. Usage: python -I build.py <output folder>"""
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__)); out = sys.argv[1]; os.makedirs(out, exist_ok=True)
core = open(os.path.join(here, 'core.js'), encoding='utf-8').read().replace("if (typeof module !== 'undefined') module.exports = { createAbyss, ABYSS_DEFAULTS };\n", '')
ps = open(os.path.join(here, 'nowplaying.ps1'), encoding='utf-8').read()
wrap = open(os.path.join(here, 'wrapper.js'), encoding='utf-8').read().replace('__NOWPLAYING__', json.dumps(ps)).replace('__AUDIO__', json.dumps(open(os.path.join(here, 'audio.ps1'), encoding='utf-8').read()))
assert 'module.exports = {' not in core
open(os.path.join(out, 'main.js'), 'w', encoding='utf-8', newline='\n').write("'use strict';\n" + core + wrap)
open(os.path.join(out, 'styles.css'), 'w', encoding='utf-8', newline='\n').write(open(os.path.join(here, 'styles.css'), encoding='utf-8').read())
manifest = {"id": "abyss-view", "name": "Abyss", "version": "0.6.0", "minAppVersion": "1.4.0", "description": "Your vault as glowing particles that form shapes and react to the music you are playing.", "author": "Icoolhed", "authorUrl": "https://github.com/Icoolhed", "isDesktopOnly": True}
for folder in (out, here): json.dump(manifest, open(os.path.join(folder, 'manifest.json'), 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=2)
print('built', out)

# The Wallpaper Engine version: the same renderer with its own page around it. Import dist/wallpaper/index.html in the
# Wallpaper Engine editor. A data.js made by export_data.py (your own vault) is included if there is one; otherwise the
# wallpaper shows the made-up vault.
import shutil
wall = os.path.join(out, 'wallpaper'); os.makedirs(wall, exist_ok=True)
for name in os.listdir(os.path.join(here, 'wallpaper')): shutil.copy(os.path.join(here, 'wallpaper', name), os.path.join(wall, name))
for name in ('core.js', 'styles.css', 'demo-data.js'): shutil.copy(os.path.join(here, name), os.path.join(wall, name))
own = os.path.join(here, 'data.js')
open(os.path.join(wall, 'data.js'), 'w', encoding='utf-8', newline='\n').write(open(own, encoding='utf-8').read() if os.path.exists(own) else '// your own vault goes here: python export_data.py <vault folder> data.js\n')
print('built', wall)
