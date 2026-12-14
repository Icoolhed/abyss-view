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
