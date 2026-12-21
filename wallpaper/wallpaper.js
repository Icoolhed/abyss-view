// Abyss as a Wallpaper Engine web wallpaper.
// The renderer is the same core.js as the Obsidian plugin. Here Wallpaper Engine supplies what the plugin gets from its
// helper scripts: the sound of the computer, and the track that is playing with its cover and position.
(function () {
	'use strict';
	const $ = id => document.getElementById(id);
	const lyricEl = $('lyric');
	const root = $('abyss'), clockEl = $('clock'), dateEl = $('date'), trackEl = $('track'), artistEl = $('artist'), barEl = $('bar'), barFill = $('bar-fill'), topEl = $('top'), bottomEl = $('bottom');

	// what the wallpaper has learned about each song is kept between sessions
	let saved = {}; try { saved = JSON.parse(localStorage.getItem('abyss-wallpaper') || '{}') || {}; } catch (e) { saved = {}; }
	const settings = {
		stats: false, list: false, activity: false, panel: false, labels: false, names: false,
		music: true, audioDevice: 'Wallpaper Engine', album: true, daily: false, saveBg: false,
		shuffle: true, shuffleEvery: 90, transTime: 8, anim: 0, far: 1.32, songs: saved.songs || {},
	};
	const abyss = createAbyss(root, DATA, {
		settings, onOpen() {}, onAudioDevice() {}, onAlbum() {}, listAudio: cb => cb([]),
		// the cover's colours on the text, and the line being sung (only fetched while "Lyrics" is on: the title and the
		// artist go to lrclib.net, nothing else)
		onPalette: pal => { document.documentElement.style.setProperty('--accent', pal ? pal[0] : '#7ff0d6'); },
		onLyric: text => { lyricEl.textContent = text; lyricEl.classList.toggle('is-on', !!text); },
		fetchLyrics: (title, artist, dur, cb) => {
			const pick = (list, dur) => { const ok = (Array.isArray(list) ? list : []).filter(x => x && x.syncedLyrics); if (!ok.length) return ''; if (dur > 0) ok.sort((a, b) => Math.abs((a.duration || 0) - dur) - Math.abs((b.duration || 0) - dur)); return ok[0].syncedLyrics; };
			fetch('https://lrclib.net/api/search?track_name=' + encodeURIComponent(title) + '&artist_name=' + encodeURIComponent(artist)).then(r => r.json()).then(j => cb(pick(j, dur))).catch(() => cb(''));
		},
		onSettings: s => { try { localStorage.setItem('abyss-wallpaper', JSON.stringify({ songs: s.songs || {} })); } catch (e) { /* no storage: nothing is remembered */ } },
	});

	// ---------- which shape to show ----------
	let mode = 'album', playing = false, hasCover = false;
	function applyMode() {
		const names = abyss.shapes(), at = n => names.indexOf(n);
		if (mode === 'album') { if (playing && hasCover && at('Album') >= 0) abyss.set({ shape: at('Album'), shuffle: false }); else abyss.set({ shuffle: true }); }
		else if (mode === 'shuffle' || at(mode) < 0) abyss.set({ shuffle: true });
		else abyss.set({ shape: at(mode), shuffle: false });
	}

	// ---------- clock and date ----------
	function tick() {
		const d = new Date();
		clockEl.textContent = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
		dateEl.textContent = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
	}
	tick(); setInterval(tick, 5000);

	// ---------- the sound: 64 bands for the left ear and 64 for the right, about 30 times a second ----------
	// Wallpaper Engine gives plain volume; the renderer wants loudness the way the ear hears it, 0..255 per band.
	let gain = 1; const vals = new Array(74).fill(0);
	const loud = v => { const x = (20 * Math.log10(v * gain + 1e-4) + 60) / 60; return x <= 0 ? 0 : x >= 1 ? 255 : Math.round(x * 255); };
	function onAudio(a) {
		let L = 0, R = 0;
		for (let k = 0; k < 64; k++) { const l = a[k] || 0, r = a[k + 64] || 0; vals[k] = loud((l + r) / 2); L += l; R += r; }
		for (let g = 0; g < 8; g++) { let l = 0, r = 0; for (let k = g * 8; k < g * 8 + 8; k++) { l += a[k] || 0; r += a[k + 64] || 0; } vals[64 + g] = Math.round(128 + 127 * (r - l) / (r + l + 1e-4)); }
		vals[72] = loud(L / 64); vals[73] = loud(R / 64);
		abyss.feedSpectrum(vals);
	}

	// ---------- the track: title, artist, cover, where in the song ----------
	const now = { title: '', artist: '', thumb: '', dur: 0, pos: 0, at: 0 };
	let sendTimer = 0;
	function sendTrack() {          // title and cover arrive separately; they are handed over together
		clearTimeout(sendTimer);
		sendTimer = setTimeout(() => {
			trackEl.textContent = now.title; artistEl.textContent = now.artist; bottomEl.classList.toggle('is-on', !!now.title);
			abyss.setNowPlaying(now.title ? { title: now.title, artist: now.artist, thumbUrl: now.thumb, dur: now.dur, pos: position() } : null);
			setTimeout(applyMode, 900); setTimeout(applyMode, 2500);
		}, 200);
	}
	function position() { return playing ? now.pos + (performance.now() - now.at) / 1000 : now.pos; }
	setInterval(() => {
		if (!now.title) return;
		abyss.setPosition(position(), playing);
		barEl.classList.toggle('is-on', now.dur > 0); if (now.dur > 0) barFill.style.width = Math.max(0, Math.min(100, position() / now.dur * 100)) + '%';
	}, 1000);

	if (window.wallpaperRegisterAudioListener) window.wallpaperRegisterAudioListener(onAudio);
	if (window.wallpaperRegisterMediaPropertiesListener) window.wallpaperRegisterMediaPropertiesListener(e => { now.title = e.title || ''; now.artist = e.artist || ''; now.pos = 0; now.at = performance.now(); sendTrack(); });
	if (window.wallpaperRegisterMediaThumbnailListener) window.wallpaperRegisterMediaThumbnailListener(e => { const t = e.thumbnail || ''; hasCover = t.length > t.indexOf(',') + 20; now.thumb = hasCover ? t : ''; sendTrack(); });
	if (window.wallpaperRegisterMediaPlaybackListener) window.wallpaperRegisterMediaPlaybackListener(e => {
		const M = window.wallpaperMediaIntegration || {}, was = playing; now.pos = position(); now.at = performance.now();
		playing = e.state === (M.PLAYBACK_PLAYING === undefined ? 1 : M.PLAYBACK_PLAYING);
		if (e.state === (M.PLAYBACK_STOPPED === undefined ? 0 : M.PLAYBACK_STOPPED)) { now.title = ''; sendTrack(); }
		if (was !== playing) applyMode();
	});
	if (window.wallpaperRegisterMediaTimelineListener) window.wallpaperRegisterMediaTimelineListener(e => { now.pos = e.position || 0; now.dur = e.duration || 0; now.at = performance.now(); });

	// ---------- the settings shown in Wallpaper Engine ----------
	window.wallpaperPropertyListener = {
		applyUserProperties(p) {
			if (p.mode) { mode = p.mode.value; applyMode(); }
			if (p.showclock) topEl.classList.toggle('is-off', !p.showclock.value);
			if (p.showtrack) bottomEl.classList.toggle('is-off', !p.showtrack.value);
			if (p.brightness) abyss.set({ bright: p.brightness.value });
			if (p.dust) abyss.set({ dust: p.dust.value });
			if (p.reaction) abyss.set({ musicAmt: p.reaction.value });
			if (p.sensitivity) gain = p.sensitivity.value;
			if (p.rotation) abyss.set({ spin: p.rotation.value });
			if (p.speed) abyss.set({ speed: p.speed.value });
			if (p.changeevery) abyss.set({ shuffleEvery: p.changeevery.value });
			for (const [key, name] of [['songparts', 'aParts'], ['covercolours', 'aPalette'], ['drawwithsong', 'aDraw'], ['recentcovers', 'aHistory'], ['depth', 'aRelief'], ['lyrics', 'aLyrics']]) if (p[key]) abyss.set({ [name]: !!p[key].value });
			if (p.size) abyss.set({ far: 1.32 / Math.max(0.3, p.size.value) });
		},
		applyGeneralProperties(p) { if (p.fps) abyss.set({ fpsCap: p.fps >= 60 ? 60 : 30 }); },
	};

	// ---------- opened in an ordinary browser (index.html#demo): a made-up song, to see it work ----------
	// It is quiet for nine seconds and then everything comes in, so the drop shows; after a while the record changes.
	if (!window.wallpaperRegisterAudioListener && location.hash === '#demo') {
		const cover = (c1, c2, c3) => { const c = document.createElement('canvas'); c.width = c.height = 200; const x = c.getContext('2d');
			const g = x.createLinearGradient(0, 0, 200, 200); g.addColorStop(0, c1); g.addColorStop(0.5, c2); g.addColorStop(1, c3); x.fillStyle = g; x.fillRect(0, 0, 200, 200);
			x.fillStyle = '#0b1020'; x.beginPath(); x.arc(100, 100, 52, 0, 7); x.fill(); x.fillStyle = '#ffd166'; x.beginPath(); x.arc(100, 100, 18, 0, 7); x.fill(); return c.toDataURL(); };
		const play = (title, thumb, pos) => { now.title = title; now.artist = 'Demo artist'; now.thumb = thumb; now.dur = 200; now.pos = pos; now.at = performance.now(); hasCover = true; playing = true; sendTrack(); };
		window.abyssDemo = abyss;
		play('Demo song', cover('#ff7a6b', '#c77dff', '#3fc7c7'), 110);
		setTimeout(() => play('Second song', cover('#ffd166', '#ff9248', '#6ed897'), 60), 30000);
		let n = 0; setInterval(() => { const t = n++ / 30, loudPart = t % 24 > 9, beat = loudPart ? Math.pow(Math.max(0, Math.sin(t * Math.PI * 2)), 12) : 0, a = new Array(128);
			for (let k = 0; k < 64; k++) { const v = (k < 8 ? 0.02 + 0.5 * beat : 0.012 + 0.03 * Math.abs(Math.sin(t * 1.3 + k * 0.4))) * (1 - k / 90) * (loudPart ? 1 : 0.06); a[k] = v; a[k + 64] = v * (0.8 + 0.2 * Math.sin(t)); }
			onAudio(a); }, 33);
	}
})();
