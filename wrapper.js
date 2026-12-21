
/* ---------- Obsidian plugin ---------- */
const { Plugin, ItemView, Notice, debounce, requestUrl } = require('obsidian');
// The script that asks Windows what is playing (see nowplaying.ps1). Put in by build.py.
const NOWPLAYING_PS = __NOWPLAYING__;
// The script that listens to one sound output and prints its spectrum (see audio.ps1). Put in by build.py.
const AUDIO_PS = __AUDIO__;
const VIEW_TYPE = 'abyss-view';
// Colours for top folders. Every folder gets a colour of its own, worked out from its name. To choose the colours yourself,
// put a palette.json next to main.js: { "Folder": "#rrggbb", "Folder/Subfolder": "#rrggbb" } (see palette.example.json).
let PALETTE = {};

function rgb(hex) { const h = hex.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255); }
function autoColour(name) {
	let h = 2166136261; for (let i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 16777619); } h >>>= 0;
	const hue = h % 360, s = 0.62 + ((h >> 9) % 20) / 100, l = 0.62 + ((h >> 15) % 12) / 100;
	const f = n => { const k = (n + hue / 30) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
	return [f(0), f(8), f(4)];
}

function buildData(app) {
	const ignored = p => app.metadataCache.isUserIgnored ? app.metadataCache.isUserIgnored(p) : false;
	const files = app.vault.getMarkdownFiles().filter(f => !ignored(f.path)).sort((a, b) => a.path.localeCompare(b.path));
	const index = new Map(files.map((f, i) => [f.path, i]));
	const tops = [...new Set(files.filter(f => f.path.includes('/')).map(f => f.path.split('/')[0]))].sort((a, b) => b.length - a.length);
	const groupOf = f => f.path.includes('/') ? f.path.split('/')[0] : (tops.find(t => f.basename.startsWith(t)) || 'Root');
	const colourOf = (path, group) => {
		let best = null;
		for (const k of Object.keys(PALETTE)) if ((path.startsWith(k + '/') || group === k) && (!best || k.length > best.length)) best = k;
		return best ? rgb(PALETTE[best]) : autoColour(group);
	};
	const deg = new Array(files.length).fill(0), seen = new Set(), edges = [];
	const links = app.metadataCache.resolvedLinks || {};
	for (const src of Object.keys(links)) {
		const a = index.get(src); if (a === undefined) continue;
		for (const dst of Object.keys(links[src])) {
			const b = index.get(dst); if (b === undefined || b === a) continue;
			const key = a < b ? a + '-' + b : b + '-' + a; if (seen.has(key)) continue;
			seen.add(key); edges.push([Math.min(a, b), Math.max(a, b)]); deg[a]++; deg[b]++;
		}
	}
	const tagsOf = f => {
		const c = app.metadataCache.getFileCache(f) || {}, out = (c.tags || []).map(t => t.tag.replace(/^#/, ''));
		const fm = c.frontmatter && c.frontmatter.tags;
		if (Array.isArray(fm)) fm.forEach(t => out.push(String(t).replace(/^#/, ''))); else if (typeof fm === 'string') fm.split(/[,\s]+/).forEach(t => t && out.push(t.replace(/^#/, '')));
		return out;
	};
	const nodes = files.map((f, i) => { const g = groupOf(f); return { path: f.path, name: f.basename, group: g, color: colourOf(f.path, g), deg: deg[i], mtime: f.stat.mtime, ctime: f.stat.ctime, tags: tagsOf(f) }; });
	const day = Math.floor(Date.now() / 864e5);
	return { vault: app.vault.getName(), nodes, edges, sig: nodes.map(n => n.path + ':' + Math.floor(n.mtime / 864e5)).join('|') + '#' + edges.length + '#' + day };
}

class AbyssView extends ItemView {
	constructor(leaf, plugin) { super(leaf); this.plugin = plugin; }
	getViewType() { return VIEW_TYPE; }
	getDisplayText() { return 'Abyss'; }
	getIcon() { return 'sparkles'; }
	async onOpen() {
		const data = buildData(this.app); this.sig = data.sig;
		this.abyss = createAbyss(this.contentEl, data, {
			settings: this.plugin.settings,
			onOpen: path => this.app.workspace.openLinkText(path, '', 'tab'),
			onSettings: s => { this.plugin.settings = s; this.plugin.saveData(s); },
			onAlbum: on => (on ? this.startNowPlaying() : this.stopNowPlaying()),
			onAudioDevice: name => (name ? this.startAudioHelper(name) : this.stopAudioHelper()),
			listAudio: cb => this.listAudio(cb),
			onRecording: blob => this.saveRecording(blob),
			onTraining: (title, text) => this.saveTraining(title, text),
			// The words of the song, with their times. Only asked for while "Lyrics" is on: the title and the artist are sent
			// to lrclib.net, a free lyrics service, and nothing else.
			fetchLyrics: (title, artist, dur, cb) => {
				const pick = (list, dur) => { const ok = (Array.isArray(list) ? list : []).filter(x => x && x.syncedLyrics); if (!ok.length) return ''; if (dur > 0) ok.sort((a, b) => Math.abs((a.duration || 0) - dur) - Math.abs((b.duration || 0) - dur)); return ok[0].syncedLyrics; };
				requestUrl({ url: 'https://lrclib.net/api/search?track_name=' + encodeURIComponent(title) + '&artist_name=' + encodeURIComponent(artist), headers: { 'User-Agent': 'abyss-view (https://github.com/Icoolhed/abyss-view)' } })
					.then(r => cb(pick(r.json, dur))).catch(() => cb(''));
			},
		});
		// Follow the vault: new, renamed, deleted and edited notes, new links and new project folders all show up by
		// themselves a couple of seconds later. Notes that already existed keep their place; new ones fly in.
		const refresh = debounce(() => {
			if (!this.abyss) return;
			const d = buildData(this.app);
			if (d.sig !== this.sig) { this.sig = d.sig; this.abyss.setData(d); }
			this.pending.forEach(p => this.abyss.pulse(p)); this.pending.clear();     // the notes that were just written to flare up
		}, 2000, true);
		this.pending = new Set();
		this.registerEvent(this.app.vault.on('modify', f => { if (f.path && f.path.endsWith('.md')) { this.pending.add(f.path); refresh(); } }));
		this.registerEvent(this.app.metadataCache.on('resolved', refresh));
		this.registerEvent(this.app.vault.on('create', f => { if (f.path && f.path.endsWith('.md')) this.pending.add(f.path); refresh(); }));
		this.registerEvent(this.app.vault.on('delete', refresh));
		this.registerEvent(this.app.vault.on('rename', refresh));
		this.registerInterval(window.setInterval(refresh, 10 * 60 * 1000));
		this.contentEl.focus({ preventScroll: true });
		this.killAll = () => { this.stopAudioHelper(); if (this.np) { try { this.np.kill(); } catch (e) {} this.np = null; } };
		window.addEventListener('beforeunload', this.killAll);
		if (this.plugin.settings.album) this.startNowPlaying();
	}
	// Asks Windows, every few seconds, which track is playing and gets its cover. Runs only while the setting is on.
	startNowPlaying() {
		this.stopNowPlaying();
		try {
			const { spawn } = require('child_process');
			const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.nowScript()].concat(this.lease()), { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
			let buf = '';
			ps.stdout.setEncoding('utf8');
			ps.stdout.on('data', chunk => {
				buf += chunk; let nl;
				while ((nl = buf.indexOf('\n')) >= 0) {
					const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
					if (!line) continue;
					try { const info = JSON.parse(line); if (this.abyss) { if (info.tick) this.abyss.setPosition(info.pos, info.playing); else this.abyss.setNowPlaying(info); } } catch (e) { /* not a full line of JSON */ }
				}
			});
			ps.on('error', () => { this.np = null; });
			this.np = ps;
		} catch (e) { this.np = null; }
	}
	// The sound helper is a script file in the temp folder, started only while music reaction with a chosen output is on.
	// One lease per open view. Helpers started for an older lease stop by themselves within a couple of seconds.
	lease() {
		const fs = require('fs'), path = require('path');
		if (!this.leaseId) { this.leaseId = String(Date.now()) + '-' + Math.floor(Math.random() * 1e6); this.leaseFile = path.join(require('os').tmpdir(), 'abyss-lease.txt'); fs.writeFileSync(this.leaseFile, this.leaseId, 'utf8'); }
		return ['-Lease', this.leaseFile, '-LeaseId', this.leaseId, '-ParentPid', String(process.pid)];
	}
	nowScript() {
		const fs = require('fs'), path = require('path'), file = path.join(require('os').tmpdir(), 'abyss-nowplaying.ps1');
		fs.writeFileSync(file, '\ufeff' + NOWPLAYING_PS, 'utf8'); return file;
	}
	audioScript() {
		const fs = require('fs'), path = require('path'), file = path.join(require('os').tmpdir(), 'abyss-audio.ps1');
		fs.writeFileSync(file, '\ufeff' + AUDIO_PS, 'utf8'); return file;
	}
	listAudio(cb) {
		try {
			const { execFile } = require('child_process');
			execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.audioScript(), '-List'], { windowsHide: true, encoding: 'utf8', timeout: 20000 },
				(err, out) => cb(err ? [] : String(out).split(/\r?\n/).map(l => l.trim()).filter(Boolean)));
		} catch (e) { cb([]); }
	}
	startAudioHelper(name) {
		this.stopAudioHelper();
		try {
			const { spawn } = require('child_process');
			const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.audioScript(), '-Device', name].concat(this.lease()), { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
			let buf = '';
			ps.stdout.setEncoding('utf8');
			ps.stdout.on('data', chunk => {
				buf += chunk; const nl = buf.lastIndexOf('\n'); if (nl < 0) return;
				const lines = buf.slice(0, nl).split('\n'); buf = buf.slice(nl + 1);
				const last = lines[lines.length - 1].trim();            // only the newest reading matters
				if (last && last[0] >= '0' && last[0] <= '9' && this.abyss) this.abyss.feedSpectrum(last.split(' ').map(Number));
			});
			ps.on('error', () => { this.au = null; });
			this.au = ps;
		} catch (e) { this.au = null; }
	}
	stopAudioHelper() { if (this.au) { try { this.au.kill(); } catch (e) {} this.au = null; } }
	stopNowPlaying() { if (this.np) { try { this.np.kill(); } catch (e) {} this.np = null; } if (this.abyss) this.abyss.setNowPlaying(null); }
	async saveRecording(blob) {
		try {
			const dir = 'Abyss recordings', d = new Date(), pad = n => String(n).padStart(2, '0');
			if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
			const name = dir + '/Abyss ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.webm';
			await this.app.vault.createBinary(name, await blob.arrayBuffer());
			new Notice('Abyss: the recording was saved as ' + name);
		} catch (e) { new Notice('Abyss: the recording could not be saved (' + e.message + ')'); }
	}
	async saveTraining(title, text) {
		try {
			const dir = 'Abyss recordings', d = new Date(), pad = n => String(n).padStart(2, '0');
			if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
			const safe = String(title).replace(/[\\/:*?"<>|#^\[\]]/g, '').trim().slice(0, 60) || 'unknown';
			const name = dir + '/Training ' + safe + ' ' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.txt';
			await this.app.vault.create(name, text);
			new Notice('Abyss: the training was saved as ' + name);
		} catch (e) { new Notice('Abyss: the training could not be saved (' + e.message + ')'); }
	}
	async onClose() { if (this.killAll) window.removeEventListener('beforeunload', this.killAll); this.stopAudioHelper(); this.stopNowPlaying(); if (this.abyss) { this.abyss.destroy(); this.abyss = null; } }
}

module.exports = class AbyssPlugin extends Plugin {
	async onload() {
		this.settings = Object.assign({}, ABYSS_DEFAULTS, await this.loadData());
		try { const file = this.manifest.dir + '/palette.json'; if (await this.app.vault.adapter.exists(file)) PALETTE = JSON.parse(await this.app.vault.adapter.read(file)) || {}; } catch (e) { PALETTE = {}; }
		this.registerView(VIEW_TYPE, leaf => new AbyssView(leaf, this));
		this.addRibbonIcon('sparkles', 'Abyss', () => this.activateView());
		this.addCommand({ id: 'open', name: 'Open', callback: () => this.activateView() });
		this.addCommand({ id: 'show', name: 'Presentation mode', callback: async () => { const v = await this.activateView(); if (v && v.abyss) v.abyss.setShow(true); } });
		this.addCommand({ id: 'shuffle', name: 'Toggle shuffle', callback: async () => { const v = await this.activateView(); if (v && v.abyss) v.abyss.set({ shuffle: !this.settings.shuffle }); } });
	}
	async activateView() {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
		if (!leaf) { leaf = workspace.getLeaf('tab'); await leaf.setViewState({ type: VIEW_TYPE, active: true }); }
		workspace.revealLeaf(leaf);
		return leaf.view;
	}
};
