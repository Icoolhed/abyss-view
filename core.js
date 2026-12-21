/*
 * Abyss: the vault as glowing particles.
 * createAbyss(root, data, opts) draws into `root` and returns { destroy, setData, set }.
 * data = { vault, nodes: [{ path, name, group, color: [r,g,b] 0..1, deg, mtime }], edges: [[a, b]] }
 * opts = { settings, onOpen(path), onSettings(settings) }
 * No dependencies. Works in a plain browser page and inside Obsidian.
 */
const ABYSS_DEFAULTS = {
	shape: 0, anim: 0,
	shuffle: false, shuffleEvery: 20, shuffleAnim: true,
	morph: 1, spin: 1, speed: 0.4,
	dust: 1, starSize: 1, dustSize: 1, glow: 1, links: 1, twinkle: 1, bg: 1, bright: 1,
	color: 'project', hue: 170, sat: 1,
	labels: true, names: true, stats: true, list: true, activity: true, panel: false,
	images: [], imgColor: true,
	music: false, musicAmt: 1, musicSmooth: 0.5, musicDelay: 0,
	mGlow: true, mByProject: false, mNodes: true, mLinks: false, mPulse: false, mShimmer: false, mFlash: false,
	mPan: true, mTint: false, mSize: false, mZoom: false, mSpin: false, mNotes: true,
	mWave: true, mBristle: true, mFlow: true, mHaze: true, mTrails: true, mDrop: true, mBreath: true, mSway: true, mSections: true, mThreads: true, audioDevice: '', album: false, tourPace: 1, daily: false, tour: false, timeline: false, recSeconds: 10,
	songs: {},
	saveBg: true, still: false, shapeMove: 1, shapeName: '', dailyKey: '', far: 1,
	// the album view: each of these can be switched off on its own
	aParts: true, aPalette: true, aDraw: true, aHistory: true, aRelief: true, aLyrics: false,      // far: how far back the camera stands (the wallpaper leaves room for its text)
	drag: 'pan', idle: 5, trans: 'stream', transTime: 6, fpsCap: 60,
};

function createAbyss(root, data, opts) {
	opts = opts || {};
	const S = Object.assign({}, ABYSS_DEFAULTS, opts.settings || {});
	// settings saved by versions before 0.6 used other names for these choices
	{ const OLD = { color: { projekt: 'project', 'ålder': 'age', 'länkar': 'links', 'enfärgad': 'single' }, drag: { flytta: 'pan', rotera: 'rotate' }, trans: { 'ström': 'stream', 'våg': 'wave', utandning: 'exhale', slumpad: 'random', direkt: 'instant' } };
		for (const k in OLD) if (OLD[k][S[k]]) S[k] = OLD[k][S[k]]; }
	const TAU = Math.PI * 2, GOLD = 2.39996323;
	const BG = 1600;
	let DUST = 40;

	// ---------- deterministic randomness ----------
	function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
	function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
	function gauss(r) { return Math.sqrt(-2 * Math.log(r() * 0.999 + 1e-9)) * Math.cos(TAU * r()); }
	const clamp01 = v => v < 0 ? 0 : v > 0.9999 ? 0.9999 : v;

	// ---------- DOM ----------
	root.classList.add('abyss-root');
	while (root.firstChild) root.removeChild(root.firstChild);
	const canvas = root.appendChild(document.createElement('canvas'));
	canvas.className = 'abyss-canvas';
	const el = (cls, parent, text, tag) => { const d = (parent || root).appendChild(document.createElement(tag || 'div')); d.className = cls; if (text != null) d.textContent = text; return d; };
	const clear = n => { while (n.firstChild) n.removeChild(n.firstChild); };
	const labelLayer = el('abyss-labels');
	const hud = el('abyss-hud');
	const tip = el('abyss-tip');
	const hint = el('abyss-hint');
	const panel = el('abyss-panel');
	const caption = el('abyss-caption');
	const ui = {};
	const cockpit = el('abyss-cockpit');
	['tl', 'tr', 'bl', 'br'].forEach(c => el('abyss-cock-corner is-' + c, cockpit));
	el('abyss-cock-ring', cockpit); el('abyss-cock-tick is-h', cockpit); el('abyss-cock-tick is-v', cockpit);
	{ const box = el('abyss-cock-read', cockpit); el('abyss-cock-key', box, 'heading for'); ui.cockName = el('abyss-cock-name', box); ui.cockData = el('abyss-cock-data', box); }

	const gl = canvas.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
	if (!gl) { el('abyss-error', root, 'WebGL could not be started.'); return { destroy() { clear(root); }, setData() {}, set() {} }; }

	// ---------- shaders ----------
	const VS = `
attribute vec3 aPos; attribute vec4 aCol; attribute vec3 aSz;
uniform float uT, uDist, uAspect, uPx, uF, uTw, uFlash; uniform mediump float uLine; uniform vec2 uRot; uniform vec3 uCenter; uniform float uPulse; uniform float uGlow; uniform float uSpec[8]; uniform float uPan8[8]; uniform float uPanAmt; uniform float uTint; uniform float uGrow;
uniform float uWaveAge[4]; uniform float uWaveAmp, uBristle, uFlow, uFlowT, uHaze, uLinkLit, uSweepY, uSweepAmt;
varying vec4 vCol; varying float vCore;
void main() {
	float cy = cos(uRot.x), sy = sin(uRot.x), cp = cos(uRot.y), sp = sin(uRot.y);
	vec3 q0 = aPos; float r0 = length(q0); vec3 dir = r0 > 0.001 ? q0 / r0 : vec3(0.0, 1.0, 0.0);
	float near = step(r0, 40.0);                                   // the far background stars are left alone
	float isDust = (uLine < 0.5 && aSz.z > 0.01 && aSz.z < 0.9) ? 1.0 : 0.0;
	// dust stands up when its own slice of the sound is struck
	float push = isDust * uBristle * uSpec[int(floor(fract(aSz.y) * 7.999))] * (0.3 + 0.045 * r0);
	// every kick sends a shell of pressure out from the middle; notes, links and dust ride it as it passes
	for (int k = 0; k < 4; k++) { float a = uWaveAge[k]; if (a >= 0.0) { float d = r0 - a * 13.0; push += uWaveAmp * exp(-d * d * 0.3) * max(0.0, 1.0 - a * 0.5); } }
	q0 += dir * push * near;
	// and the dust drifts in a slow current that runs faster the more sound there is
	q0 += isDust * near * uFlow * vec3(sin(aPos.y * 0.7 + uFlowT + aSz.y * 6.28), sin(aPos.z * 0.6 + uFlowT * 1.3 + aSz.y * 40.0), sin(aPos.x * 0.8 + uFlowT * 0.9 + aSz.y * 17.0));
	vec3 w = q0 * uPulse - uCenter;
	vec3 p = vec3(cy * w.x + sy * w.z, w.y, -sy * w.x + cy * w.z);
	p = vec3(p.x, cp * p.y - sp * p.z, sp * p.y + cp * p.z);
	float z = p.z + uDist;
	gl_Position = vec4(uF * p.x / uAspect, uF * p.y, 0.0, z);
	float tw = 1.0 - uTw * 0.3 * (1.0 - sin(uT * (0.5 + fract(aSz.y * 7.13) * 1.9) + aSz.y * 6.2832));
	float geo = uPx * uF / max(z, 0.1), ref = uPx * uF / 27.0;
	// stars and dust grow slower than the scene when you fly in, so they stay points instead of blobs
	gl_PointSize = clamp(aSz.x * (aSz.z > 0.01 ? ref * pow(geo / ref, 0.5) : geo), 1.0, 420.0);
	float lit = 1.0; vec3 rgb = aCol.rgb;
	if (uLine < 0.5) {
		int sl = int(floor(fract(aSz.y) * 7.999)); float e = uSpec[sl];
		float sx = clamp(gl_Position.x / max(gl_Position.w, 0.001), -1.0, 1.0);          // where on the screen, left to right
		lit = (1.0 + uGlow * e) * (1.0 + uPanAmt * clamp(uPan8[sl] * sx * 1.8, -0.8, 1.0));  // the side the sound is on is brighter
		lit *= 1.0 + near * uSweepAmt * exp(-(aPos.y - uSweepY) * (aPos.y - uSweepY) * 0.3);
		vec3 tint = 0.55 + 0.45 * cos(6.2832 * (float(sl) / 8.0 * 0.75 + vec3(0.0, 0.33, 0.67)));
		rgb = mix(rgb, tint, clamp(uTint * e, 0.0, 0.85));
		if (aSz.z > 0.01) gl_PointSize = gl_PointSize * (1.0 + uGrow * e);
		else gl_PointSize = gl_PointSize * (1.0 + uHaze * e);          // the cloud around each note swells with its slice
	} else { lit = 1.0 + uLinkLit; }
	vCol = vec4(rgb, aCol.a * mix(tw, 1.0, uLine) * uFlash * lit);
	vCore = aSz.z;
}`;
	const FS = `
precision mediump float;
varying vec4 vCol; varying float vCore; uniform float uLine;
void main() {
	if (uLine > 0.5) { gl_FragColor = vec4(vCol.rgb * vCol.a, 1.0); return; }
	vec2 q = gl_PointCoord - 0.5; float d = dot(q, q) * 4.0;
	if (d > 1.0) discard;
	if (vCore < 0.01) { gl_FragColor = vec4(vCol.rgb * (exp(-d * 4.5) - 0.0111) * vCol.a, 1.0); return; }
	float disc = smoothstep(0.085, 0.03, d);                 // a crisp little disc
	float halo = exp(-d * 9.0) * 0.75 + exp(-d * 2.6) * 0.1 - 0.0075;
	gl_FragColor = vec4((vCol.rgb * (halo + disc * 0.7) + vec3(disc * vCore * 0.75)) * vCol.a, 1.0);
}`;
	function shader(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
	const prog = gl.createProgram();
	gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
	gl.linkProgram(prog);
	if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Abyss shader: ' + gl.getProgramInfoLog(prog));
	gl.useProgram(prog);
	const A = { pos: gl.getAttribLocation(prog, 'aPos'), col: gl.getAttribLocation(prog, 'aCol'), sz: gl.getAttribLocation(prog, 'aSz') };
	const U = {}; ['uT', 'uDist', 'uAspect', 'uPx', 'uF', 'uLine', 'uRot', 'uTw', 'uCenter', 'uFlash', 'uPulse', 'uGlow', 'uSpec', 'uPan8', 'uPanAmt', 'uTint', 'uGrow', 'uWaveAge', 'uWaveAmp', 'uBristle', 'uFlow', 'uFlowT', 'uHaze', 'uLinkLit', 'uSweepY', 'uSweepAmt'].forEach(n => U[n] = gl.getUniformLocation(prog, n));
	const buf = { pos: gl.createBuffer(), col: gl.createBuffer(), sz: gl.createBuffer(), lpos: gl.createBuffer(), lcol: gl.createBuffer(), spos: gl.createBuffer(), scol: gl.createBuffer(), tpos: gl.createBuffer(), tcol: gl.createBuffer(), tsz: gl.createBuffer() };
	gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
	// a second, tiny program that lays a see-through sheet of background colour over the last frame
	const QP = (() => {
		const pr2 = gl.createProgram();
		gl.attachShader(pr2, shader(gl.VERTEX_SHADER, 'attribute vec2 aP; void main() { gl_Position = vec4(aP, 0.0, 1.0); }'));
		gl.attachShader(pr2, shader(gl.FRAGMENT_SHADER, 'precision mediump float; uniform vec4 uC; void main() { gl_FragColor = uC; }'));
		gl.linkProgram(pr2); const b2 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b2); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
		return { p: pr2, a: gl.getAttribLocation(pr2, 'aP'), c: gl.getUniformLocation(pr2, 'uC'), b: b2, ok: gl.getProgramParameter(pr2, gl.LINK_STATUS) };
	})();
	gl.useProgram(prog);
	let needClear = true, swayT = 0, frozen = false;

	// ---------- state ----------
	const cam = { yaw: 0.5, pitch: 0.42, dist: 30, f: 1.9, free: false, c: [0, 0, 0], follow: -1 };
	let lastInput = -100, spinAmt = 1, names = [], frameNo = 0, recentre = false, animT = 20, transType = 0, transT0 = -100, transDrop = false;
	const TRANS = ['instant', 'stream', 'wave', 'exhale'];
	let hidden = new Uint8Array(0), timeCut = 1, timePlay = false, tMin = 0, tMax = 1, query = '', matchSet = null, pathIdx = new Map();
	let pulseAt = new Float32Array(0), alphaBase = new Float32Array(0), pulsing = false, tone = [1, 1, 1], tourNext = 0, tourSeen = [];
	let albumHist = [], albumProg = 1, lyr = null, lyrKey = '', lyrShown = '';
	let albumIm = null, nowInfo = null, rec = null, recEnd = 0, pulseK = 1, dailyTimer = 0;
	let colT = new Float32Array(0), lcolT = new Float32Array(0), szT = new Float32Array(0), fadeUntil = -1, snapNext = true;
	let arriveAt = new Float32Array(0), arriveUntil = -1, albumT = -100, audioDevices = null;
	// Threads of light: up to 14 at a time, each a string of 44 small points along a bent path between two notes.
	const TH = 14, TK = 44, thr = [], tpos = new Float32Array(TH * TK * 3), tcol = new Float32Array(TH * TK * 4), tsz = new Float32Array(TH * TK * 3), tcolP = new Float32Array(TH * TK * 4);
	for (let n = 0; n < TH; n++) thr.push({ on: false, a: 0, b: 0, t0: 0, dur: 2, bx: 0, by: 0, bz: 0, wx: 0, wy: 0, wz: 0 });
	for (let k = 0; k < TH * TK; k++) { tsz[k * 3] = 0.5; tsz[k * 3 + 1] = (Math.floor(k / TK) * 0.137) % 1; tsz[k * 3 + 2] = 0; }      // soft glows, not dust: they melt together into one streak
	let nodeEdges = [], anyThread = false, lastThread = -9, train = null;
	let camKick = 0, frameMs = 16, slowT = 0, lite = false, noteNode = new Int32Array(61);
	// the 61 keys from C2 to C7: where each sits, and whether it is a black key
	const keyX = new Float32Array(61), keyBlk = new Uint8Array(61);
	{ let w = 0; for (let m = 0; m < 61; m++) { const blk = ((0x54A >> (m % 12)) & 1) === 1; keyBlk[m] = blk ? 1 : 0; keyX[m] = ((blk ? w - 0.5 : w++) - 17.5) * 0.52; } }
	// how hard a key is being played right now: from the sound, or a quiet made-up figure when nothing is listened to
	function noteNow(m, t) {
		if (audio.on && audio.hasNotes) return audio.noteOn[m];
		const stp = Math.floor(t * 3), fig = [0, 4, 7, 12, 16, 12, 7, 4][((stp % 8) + 8) % 8]; return m === 24 + fig || m === 12 + (Math.floor(stp / 8) % 2 ? 5 : 0) ? 1 : 0;
	}
	function nh(r, k) { r = r < 0 ? 0 : r > 47 ? 47 : Math.floor(r); return audio.noteHist[((audio.head - r + 96) % 48) * 61 + k]; }
	let pulseAmp = new Float32Array(0), pulseRate = new Float32Array(0), phase0 = new Float32Array(0), colOld = new Float32Array(0), albumO = [0, 0], albumFade = false, idleDrop = 0;
	const tour = { to: -1, t0: 0, from: [0, 0, 0], speed: 0, seen: 0, dir: [0, 0, 1], vel: [0, 0, 0], fly: 7, stay: 4 }, STREAKS = 170;
	const spos = new Float32Array(STREAKS * 3), slin = new Float32Array(STREAKS * 6), scol = new Float32Array(STREAKS * 8);
	const audio = { on: false, src: '', level: 0, bass: 0, tre: 0, beat: 0, peak: 0.3, ext: false, fedAt: -10, raw: new Float32Array(64), fine: new Float32Array(64), mean: new Float32Array(64), fast: new Float32Array(64), hold64: new Float32Array(64), env8: new Float32Array(8), gmax: new Float32Array(8), queue: [], pan8: new Float32Array(8), panT8: new Float32Array(8), pan: 0, L: 0, R: 0, LT: 0, RT: 0, stereo: false, hasNotes: false, noteRaw: new Float32Array(61), noteAvg: new Float32Array(61), noteOn: new Float32Array(61), noteAct: new Uint8Array(61), noteT: new Float32Array(61), noteHist: new Float32Array(48 * 61), kicks: [], period: 0.5, clockB: 0, jet: 0, snare: 0, waves: [-9, -9, -9, -9], wa: new Float32Array(4), sp: 0, spv: 0, flowT: 0, long: 0.2, boom: 0, dropCool: 8, mood: 0.5, flux: 0.1, rate: 0,
		sec: { cen: 0.35, bass: 0.5, high: 0.4, lvl: 0.5, bassLong: 0.5, hist: new Float32Array(80 * 4), hp: 0, clk: 0, n: 0, cenF: 0.35, state: '', stT: -9, leftT: -9, build: 0, held: 0, bs: 0, rest: 0, hype: 0, sw: 0, sweepY: 0, roll: 0, lastKick: -9, quiet: 0, dropAt: -99, dropPow: 0, outroU: 0, iN: 0, iF: 0, iS: 0, iLo: 0, iHi: 0, rel: 0.5, lowT: -99, dropEnd: -99, lvlF: 0, lvlLong: 0, brk: -1, hush: 0, songT0: -1e9, dur: 0, mn: 9, mx: -9, moodSum: 0, known: false, playing: true, tickT: -99, heard: 0, mem: [], memLast: -9, got: [], clockBad: false, rb: new Float32Array(160), rp: 0, jumpN: 0, kickC: -9, armed: false, intro: false, chorus: false, hi: false, perRef: 0.5, tc: 0, to: 0, hiT: -99, tempoLbl: '', tempoT: -99, label: '', songKey: '' }, hit: new Float32Array(3), cool3: [0, 0, 0], drops: [], levelS: 0, hold: new Float32Array(32), hist: new Float32Array(48 * 32), head: 0, clock: 0, frac: 0, spec: new Float32Array(32), an: null, buf: null, ctx: null, stream: null };
	// what a music shape reads: the live spectrum, or a slow made-up swell when no sound is being listened to
	// the recent past of the sound: 48 moments of 32 bands, newest first. r and b may fall between rows and bands.
	function hv(r, b) {
		r = r < 0 ? 0 : r > 46.999 ? 46.999 : r; b = b < 0 ? 0 : b > 30.999 ? 30.999 : b;
		const r0 = Math.floor(r), b0 = Math.floor(b), fr = r - r0, fb = b - b0, H = audio.hist, a = ((audio.head - r0 + 96) % 48) * 32, c = ((audio.head - r0 - 1 + 96) % 48) * 32;
		return (H[a + b0] * (1 - fb) + H[a + b0 + 1] * fb) * (1 - fr) + (H[c + b0] * (1 - fb) + H[c + b0 + 1] * fb) * fr;
	}
	function pushHist(dt, t) {
		audio.clockB += dt / audio.period;          // a clock that counts beats, kept in step by the kicks it hears
		audio.clock += dt; const STEP = 1 / 22;
		while (audio.clock >= STEP) {
			audio.clock -= STEP; audio.head = (audio.head + 1) % 48;
			for (let m = 0; m < 61; m++) audio.noteHist[audio.head * 61 + m] = noteNow(m, t);
			for (let k = 0; k < 32; k++) audio.hist[audio.head * 32 + k] = sv(k, t);
		}
		audio.frac = audio.clock / STEP;
		for (let k = 0; k < 32; k++) { const v = sv(k, t); audio.hold[k] = Math.max(audio.hold[k] - dt * 0.3, v); }
		for (let k = 0; k < 64; k++) { const v = svf(k, t); audio.hold64[k] = Math.max(audio.hold64[k] - dt * 0.28, v); }
		audio.levelS += ((audio.on ? audio.level : 0) - audio.levelS) * Math.min(1, dt * 4);
	}
	function fr1(x) { x = (x * 0.6180339) % 1; return x < 0 ? x + 1 : x; }
	// loudness of the left (-1) or right (+1) channel
	function lv(side, t) { return audio.on ? (audio.stereo ? (side < 0 ? audio.L : audio.R) : audio.level) : 0.4 + 0.25 * Math.sin(t * 2 + side); }
	function svf(k, t) { return audio.on ? audio.fine[k < 0 ? 0 : k > 63 ? 63 : k] : 0.3 + 0.24 * Math.sin(t * 1.7 + k * 0.35) * Math.sin(t * 0.9 + k * 0.16); }
	function sv(k, t) { return audio.on ? audio.spec[k < 0 ? 0 : k > 31 ? 31 : k] : 0.32 + 0.26 * Math.sin(t * 1.7 + k * 0.7) * Math.sin(t * 0.9 + k * 0.31); }
	let N = 0, P = 0, nodes = [], edges = [], groups = [], adj = [], maxDeg = 1;
	let tgt, tgtAll = 3, awayNow = false, shapeT = 20, stillNow = false;
	let from, cur, col, sz, slot, jit, rate, lpos, lcol, order, groupOf, rankIn, baseAlpha, baseSize, kind, wmix, bgCol, nd, fresh;
	let hover = -1, focusGroup = -1, raf = 0, dead = false, t0 = performance.now(), last = t0, lastCam = t0, drawMs = 16, trailBase = 0, keepNow = 1, flashBase = 1, sceneReady = false, W = 1, H = 1, dpr = 1;
	let labels = [], drag = null, moved = 0, show = false, lastSwitch = 0, tNow = 0, captionUntil = 0;

	function build(d) {
		const old = new Map(), oldCur = cur, oldN = N, oldDust = DUST; if (cur) nodes.forEach((n, i) => old.set(n.path, i));
		nodes = d.nodes; edges = d.edges; N = nodes.length;
		DUST = Math.max(0, Math.min(110, Math.round(15000 / Math.max(1, N) * S.dust)));
		const now = Date.now();
		nd = new Float32Array(N * 4); fresh = new Float32Array(N); maxDeg = 1;
		nodes.forEach((n, i) => {
			const r = rng(hash(n.path) ^ 0xabc), a = r() * TAU, y = r() * 2 - 1, s = Math.sqrt(1 - y * y);
			nd.set([Math.cos(a) * s, y, Math.sin(a) * s, 0.75 + r() * 0.5], i * 4);
			fresh[i] = Math.max(0, 1 - Math.max(0, (now - n.mtime) / 864e5) / 45); maxDeg = Math.max(maxDeg, n.deg);
		});
		const gmap = new Map();
		nodes.forEach((n, i) => { if (!gmap.has(n.group)) gmap.set(n.group, { name: n.group, ids: [] }); gmap.get(n.group).ids.push(i); });
		groups = [...gmap.values()].sort((a, b) => b.ids.length - a.ids.length);
		groupOf = new Int32Array(N); rankIn = new Float32Array(N); order = new Int32Array(N);
		let k = 0;
		groups.forEach((g, gi) => {
			g.ids.sort((a, b) => nodes[b].deg - nodes[a].deg);
			g.ids.forEach((id, r) => { groupOf[id] = gi; rankIn[id] = g.ids.length > 1 ? r / (g.ids.length - 1) : 0; order[id] = k++; });
			const c = [0, 0, 0]; g.ids.forEach(id => { for (let j = 0; j < 3; j++) c[j] += nodes[id].color[j] / g.ids.length; }); g.color = c;
			const r = 3.5 * Math.sqrt(gi + 0.35), a = gi * GOLD + 0.6, h = rng(hash(g.name));
			g.home = [Math.cos(a) * r, (h() - 0.5) * 5, Math.sin(a) * r];
			g.rad = 0.6 + 0.42 * Math.sqrt(g.ids.length);
		});
		pathIdx = new Map(nodes.map((n, i) => [n.path, i]));
		for (let m = 0; m < 61; m++) noteNode[m] = N ? Math.min(N - 1, Math.floor((m + 0.5) / 61 * N)) : -1;          // rank along the projects; turned into note numbers below
		hidden = new Uint8Array(N); arriveAt = new Float32Array(N).fill(-1e9); pulseAt = new Float32Array(N).fill(-1e9); pulseAmp = new Float32Array(N).fill(1); pulseRate = new Float32Array(N).fill(1.4); alphaBase = new Float32Array(2 * N);
		tMin = Infinity; tMax = -Infinity; nodes.forEach(n => { const c = n.ctime || n.mtime; if (c < tMin) tMin = c; if (c > tMax) tMax = c; });
		adj = nodes.map(() => []); nodeEdges = nodes.map(() => []);
		edges.forEach(([a, b], e) => { nodeEdges[a].push(e); nodeEdges[b].push(e); });
		thr.forEach(th => { th.on = false; }); tcol.fill(0); tcolP.fill(0); anyThread = false;
		edges.forEach(([a, b]) => { adj[a].push(b); adj[b].push(a); });

		P = N * (DUST + 2) + BG;
		cur = new Float32Array(P * 3); tgt = new Float32Array(P * 3); tgtAll = 3; from = new Float32Array(P * 3); col = new Float32Array(P * 4); sz = new Float32Array(P * 3);
		slot = new Float32Array(P * 2); jit = new Float32Array(P * 3); rate = new Float32Array(P);
		baseAlpha = new Float32Array(P); baseSize = new Float32Array(P); kind = new Uint8Array(P); wmix = new Float32Array(P); bgCol = new Float32Array(BG * 3);
		let p = 0;
		const put = (kd, i, ds, g, size, alpha, core, w, rt, ph) => {
			slot[p * 2] = i; slot[p * 2 + 1] = ds; jit.set(g, p * 3); kind[p] = kd; wmix[p] = w;
			baseAlpha[p] = alpha; baseSize[p] = size; sz.set([size, ph, core], p * 3); rate[p] = rt; p++;
		};
		for (let i = 0; i < N; i++) { const n = nodes[i], r = rng(hash(n.path)); put(0, i, 0, [0, 0, 0], 0.30 + 0.17 * Math.sqrt(n.deg), 0.5 + 0.5 * fresh[i], 1, 1, 2.2 + r() * 2.5, r()); }
		for (let i = 0; i < N; i++) { const r = rng(hash(nodes[i].path) ^ 0x9e37); put(1, i, 0, [gauss(r) * 0.4, gauss(r) * 0.4, gauss(r) * 0.4], 3.2 + r() * 2.6, 0.035, 0, 1, 1.2 + r() * 1.2, r()); }
		for (let i = 0; i < N; i++) {
			const r = rng(hash(nodes[i].path) ^ 0x51ed);
			for (let k2 = 0; k2 < DUST; k2++) put(2, i, gauss(r) * 1.6, [gauss(r), gauss(r), gauss(r)], 0.05 + r() * r() * 0.16, 0.25 + r() * 0.55, 0.25, 0.55 + r() * 0.45, 0.9 + r() * 2.6, r());
		}
		const rb = rng(77);
		for (let i = 0; i < BG; i++) {
			const a = rb() * TAU, y = rb() * 2 - 1, s = Math.sqrt(1 - y * y), rad = 55 + rb() * 60, b = 0.6 + rb() * 0.4;
			bgCol.set([0.75 * b, 0.85 * b, b], i * 3);
			put(3, -1, 0, [Math.cos(a) * s * rad, y * rad, Math.sin(a) * s * rad], 0.12 + rb() * rb() * 0.32, 0.12 + rb() * 0.4, 0.4, 1, 1, rb());
		}
		const rs = rng(5);
		for (let i = 0; i < P; i++) {
			if (slot[i * 2] < 0) { cur.set(jit.subarray(i * 3, i * 3 + 3), i * 3); continue; }
			const ni = slot[i * 2], oi = old.get(nodes[ni].path);      // notes that already existed stay where they were
			if (oi !== undefined) {
				let src = oi;                                          // the same particle in the old arrays, if the layout matches
				if (oldDust === DUST) { if (i >= 2 * N) src = 2 * oldN + oi * DUST + (i - 2 * N - ni * DUST); else if (i >= N) src = oldN + oi; }
				const j = src === oi && i >= N ? 0.2 : 0;
				cur[i * 3] = oldCur[src * 3] + jit[i * 3] * j; cur[i * 3 + 1] = oldCur[src * 3 + 1] + jit[i * 3 + 1] * j; cur[i * 3 + 2] = oldCur[src * 3 + 2] + jit[i * 3 + 2] * j; continue;
			}
			cur[i * 3] = gauss(rs) * 14; cur[i * 3 + 1] = gauss(rs) * 14; cur[i * 3 + 2] = gauss(rs) * 14;
		}
		lpos = new Float32Array(edges.length * 6); lcol = new Float32Array(edges.length * 8); lcolT = new Float32Array(edges.length * 8);
		colT = new Float32Array(P * 4); colOld = new Float32Array(P * 4); szT = new Float32Array(P); snapNext = true;
		phase0 = new Float32Array(P); for (let q2 = 0; q2 < P; q2++) phase0[q2] = sz[q2 * 3 + 1]; setPhases();
		updateMatch(); computeHidden(true);
		{ const inv = new Int32Array(N); for (let i = 0; i < N; i++) inv[order[i]] = i; for (let m = 0; m < 61; m++) if (noteNode[m] >= 0) noteNode[m] = inv[noteNode[m]]; }
		buildHud(d); buildLabels(); resizeSprites(); recolor();
		cam.follow = -1; transType = 0;
	}

	// ---------- shapes ----------
	// Every shape maps a particle to a position. i = note, s = where the note sits in the project-ordered sequence (0..1),
	// fi = the same as a running index, g = the particle's own jitter, star = the note itself (dust has jitter, stars do not).
	const out = [0, 0, 0];
	const SHAPES = [
		{ name: 'Clusters', dist: 31, pitch: 0.5, smear: 0, fn(i, s, fi, gx, gy, gz, t, star) {
			const g = groups[groupOf[i]], rad = g.rad * Math.pow(rankIn[i], 0.62) * nd[i * 4 + 3];
			const sp = star ? 0 : 0.26 * g.rad + 0.14, b = 1 + 0.035 * Math.sin(t * 0.5 + groupOf[i]);
			out[0] = g.home[0] + (nd[i * 4] * rad + gx * sp) * b; out[1] = g.home[1] + (nd[i * 4 + 1] * rad + gy * sp) * b; out[2] = g.home[2] + (nd[i * 4 + 2] * rad + gz * sp) * b;
		} },
		{ name: 'Galaxy', dist: 27, pitch: 0.95, smear: 4, fn(i, s, fi, gx, gy, gz, t, star) {
			if (!star && Math.abs(gy) > 1.45) { out[0] = gx * 1.5; out[1] = gz * 0.55; out[2] = (fi - order[i]) * 0.24; return; }
			const arm = Math.floor(s * 2), q = s * 2 - arm, r = 1.6 + 11 * Math.pow(q, 0.8);
			const th = arm * Math.PI + 2.9 * Math.log(1 + r * 0.55) + (star ? nd[i * 4] * 0.12 : 0), sp = (star ? 0.5 : 0.45) + q;
			out[0] = Math.cos(th) * r + (star ? nd[i * 4 + 1] : gx) * sp; out[2] = Math.sin(th) * r + (star ? nd[i * 4 + 2] : gz) * sp;
			out[1] = (star ? nd[i * 4] * 0.5 : gy) * (0.5 - 0.3 * q);
		} },
		{ name: 'Jellyfish', dist: 23, pitch: 0.1, smear: 1.6, fn(i, s, fi, gx, gy, gz, t) {
			const CUT = 0.56;
			if (s < CUT) {
				const u = s / CUT, a = Math.sqrt(u) * 1.62, az = fi * GOLD + gx * 0.05, beat = Math.sin(t * 1.25 - a * 1.6), sq = 1 + 0.085 * beat * (0.35 + u);
				const R = 5.0 * (1 - 0.06 * Math.abs(gy)), lip = u > 0.86 ? (u - 0.86) * 7 : 0;
				out[0] = Math.cos(az) * Math.sin(a) * R * sq + gx * 0.1; out[2] = Math.sin(az) * Math.sin(a) * R * sq + gz * 0.1;
				out[1] = 4.6 + Math.cos(a) * R * 0.78 - lip * 0.5 - 0.12 * beat + gy * 0.1;
			} else {
				const u = (s - CUT) / (1 - CUT), T = 11, k = Math.min(T - 1, Math.floor(u * T)), q = u * T - k, inner = k % 3 === 0;
				const rk = inner ? 1.1 : 4.3, L = inner ? 8.5 : 12.5, th = k * TAU / T + 0.4, sway = q * (inner ? 1.1 : 0.75), ph = t * 0.85 + k * 1.9 - q * 4.2, w = inner ? 0.42 * (1 - 0.6 * q) : 0.13;
				out[0] = Math.cos(th) * rk * (1 - 0.45 * q) + Math.sin(ph) * sway + gx * w; out[2] = Math.sin(th) * rk * (1 - 0.45 * q) + Math.cos(ph * 0.8) * sway + gz * w;
				out[1] = 4.4 - q * L - 0.12 * Math.sin(t * 1.25 - 2.6) + gy * w;
			}
		} },
		{ name: 'Brain', dist: 22, pitch: 0.12, smear: 1.6, fn(i, s, fi, gx, gy, gz, t) {
			if (s < 0.8) {                         // cerebrum: projects become lobes from front to back
				const cz = 1 - 2 * (s / 0.8), rad = Math.sqrt(Math.max(0, 1 - cz * cz)), az = fi * GOLD;
				const fold = 1 + 0.085 * Math.sin(7 * az + 5 * Math.sin(cz * 9)) * rad + 0.04 * Math.sin(13 * cz * 3 + az * 3);
				const fill = 1 - 0.1 * Math.abs(gy), taper = 0.84 + 0.16 * Math.sin((s / 0.8) * Math.PI);
				let x = Math.cos(az) * rad * 3.5 * fold * fill * taper, y = Math.sin(az) * rad * 3.1 * fold * fill;
				if (y < 0) y *= 0.6;
				y -= 0.75 * Math.exp(-x * x * 2.2);          // the dip between the hemispheres
				x += (x < 0 ? -1 : 1) * 0.24;
				out[0] = x + gx * 0.07; out[1] = y + 2.6 + gy * 0.07; out[2] = cz * 4.7 * fill + gz * 0.07;
			} else if (s < 0.89) {                 // cerebellum, tucked in under the back
				const cy = 1 - 2 * ((s - 0.8) / 0.09), rad = Math.sqrt(Math.max(0, 1 - cy * cy)), az = fi * GOLD, rr = 1.55 * (1 + 0.06 * Math.sin(cy * 22));
				out[0] = Math.cos(az) * rad * rr * 1.35 + gx * 0.05; out[1] = 0.55 + cy * rr * 0.72 + gy * 0.05; out[2] = 3.1 + Math.sin(az) * rad * rr + gz * 0.05;
			} else {                               // brain stem and spinal cord
				const q = (s - 0.89) / 0.11, w = 0.42 * (1 - 0.7 * q);
				out[0] = Math.sin(q * 2.4 + t * 0.7) * 0.3 * q + gx * w; out[1] = 1.2 - q * 10 + gy * 0.2; out[2] = 2.0 - q * 1.4 + Math.cos(q * 3 + t * 0.5) * 0.3 * q + gz * w;
			}
		} },
		{ name: 'Sphere', dist: 24, pitch: 0.3, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			const cy = 1 - 2 * s, rad = Math.sqrt(Math.max(0, 1 - cy * cy)), az = fi * GOLD;
			const R = !star && Math.abs(gy) > 1.35 ? 6.9 + Math.abs(gz) * 1.3 : 6 * (1 + gx * 0.012);
			out[0] = Math.cos(az) * rad * R; out[1] = cy * R; out[2] = Math.sin(az) * rad * R;
		} },
		{ name: 'Saturn', dist: 27, pitch: 0.38, smear: 1.6, fn(i, s, fi, gx, gy, gz, t) {
			if (s < 0.38) {
				const cy = 1 - 2 * (s / 0.38), rad = Math.sqrt(Math.max(0, 1 - cy * cy)), az = fi * GOLD, R = 3.4 * (1 + gx * 0.015);
				out[0] = Math.cos(az) * rad * R; out[1] = cy * R * 0.92; out[2] = Math.sin(az) * rad * R;
			} else {
				const q = (s - 0.38) / 0.62, r = 5.2 + 5.2 * q + (q > 0.52 ? 0.8 : 0) + gx * 0.12, ang = fi * GOLD + t * 0.22 * (1.6 - q);
				out[0] = Math.cos(ang) * r; out[1] = gy * 0.05; out[2] = Math.sin(ang) * r;
			}
		} },
		{ name: 'DNA', dist: 27, pitch: 0.2, smear: 1.2, fn(i, s, fi, gx, gy, gz, t, star) {
			const strand = order[i] & 1, R = 2.7;
			let y = (s - 0.5) * 23;
			if (!star && Math.abs(gy) > 1.0) {     // rungs between the strands
				y = Math.round(y * 1.1) / 1.1; const a = y * 0.42 + t * 0.35, m = Math.max(-1, Math.min(1, gx * 0.62));
				out[0] = Math.cos(a) * R * m; out[1] = y + gz * 0.03; out[2] = Math.sin(a) * R * m; return;
			}
			const a = y * 0.42 + strand * Math.PI + t * 0.35;
			out[0] = Math.cos(a) * R + gx * 0.2; out[1] = y + gy * 0.12; out[2] = Math.sin(a) * R + gz * 0.2;
		} },
		{ name: 'Vortex', dist: 28, pitch: 0.22, smear: 1.6, fn(i, s, fi, gx, gy, gz, t) {
			const r = 0.5 + 7 * Math.pow(s, 1.7), ang = fi * GOLD + t * (1.9 - 1.3 * s), cx = Math.sin(t * 0.5 + s * 3) * 1.4 * s;
			out[0] = cx + Math.cos(ang) * r * (1 + gx * 0.08); out[1] = -9 + 18 * s + gy * 0.25; out[2] = Math.cos(t * 0.4 + s * 2.2) * 1.1 * s + Math.sin(ang) * r * (1 + gz * 0.08);
		} },
		{ name: 'Ocean', dist: 27, pitch: 0.42, smear: 2.5, fn(i, s, fi, gx, gy, gz, t, star) {
			const x = (s - 0.5) * 30 + gx * 0.5, z = nd[i * 4 + 2] * 10 + (star ? 0 : gz * 2.4);
			out[0] = x; out[2] = z;
			out[1] = 1.3 * Math.sin(x * 0.42 + t * 1.1) + 0.9 * Math.sin(z * 0.55 - t * 0.8) + 0.45 * Math.sin((x + z) * 0.9 + t * 1.7) + gy * 0.08;
		} },
		{ name: 'Knot', dist: 27, pitch: 0.75, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			const a = s * TAU + t * 0.04, R = 5.4 + 2.3 * Math.cos(3 * a), w = star ? 0.22 : 0.3;
			out[0] = R * Math.cos(2 * a) + (star ? nd[i * 4] : gx) * w; out[1] = 3.4 * Math.sin(3 * a) + (star ? nd[i * 4 + 1] : gy) * w; out[2] = R * Math.sin(2 * a) + (star ? nd[i * 4 + 2] : gz) * w;
		} },
		{ name: 'Black hole', dist: 28, pitch: 0.28, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			if (!star && Math.abs(gz) > 1.55) { const up = gx > 0 ? 1 : -1; out[0] = gy * 0.16; out[1] = up * (1.4 + Math.abs(gx) * 7); out[2] = (fi - order[i]) * 0.1; return; }   // jets
			if (!star && Math.abs(gy) > 1.6) { const a = fi * GOLD, c = gx * 0.6; out[0] = Math.cos(a) * 2.25 * Math.sqrt(Math.max(0, 1 - c * c)); out[1] = c * 2.25; out[2] = Math.sin(a) * 2.25 * Math.sqrt(Math.max(0, 1 - c * c)); return; }   // photon shell
			const r = 3.0 + 9.5 * Math.pow(s, 1.25) + gx * 0.15, ang = fi * GOLD + t * 3.2 / Math.pow(r, 1.2);
			out[0] = Math.cos(ang) * r; out[1] = gy * 0.035 * r; out[2] = Math.sin(ang) * r;
		} },
		{ name: 'Nautilus', dist: 21, pitch: 0.08, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			const th = s * TAU * 2.6, rad = 0.72 * Math.exp(0.155 * th), tr = 0.4 * rad * (1 - 0.14 * Math.pow(Math.max(0, Math.sin(th * 7)), 6));
			const phi = star ? Math.atan2(nd[i * 4 + 2], nd[i * 4]) : fi * GOLD * 3.1, c = Math.cos(phi) * tr, j = star ? 0 : 0.035 * rad;
			out[0] = Math.cos(th) * (rad + c) - 2 + gx * j; out[1] = Math.sin(th) * (rad + c) + 1 + gy * j; out[2] = Math.sin(phi) * tr + gz * j;
		} },
		{ name: 'Heart', dist: 25, pitch: 0.05, smear: 1.6, flat: true, fn(i, s, fi, gx, gy, gz) {
			const cy = 1 - 2 * s, rad = Math.sqrt(Math.max(0, 1 - cy * cy)) * (1 - 0.07 * Math.abs(gy)), a = fi * GOLD, k = 0.36;
			out[0] = 16 * Math.pow(Math.sin(a), 3) * rad * k + gx * 0.05;
			out[1] = (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * rad * k + 1 + gz * 0.05;
			out[2] = cy * 3.2 * (0.6 + 0.4 * rad);
		} },
		{ name: 'Tree', dist: 27, pitch: 0.12, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			if (s < 0.2) {                         // trunk, flaring into roots
				const q = s / 0.2, r = 0.95 * (1 - 0.5 * q) * (1 + 1.8 * Math.exp(-q * 9)), a = fi * GOLD;
				out[0] = Math.cos(a) * r * (1 + gx * 0.08); out[1] = -9 + q * 9 + gy * 0.1; out[2] = Math.sin(a) * r * (1 + gz * 0.08); return;
			}
			const u = (s - 0.2) / 0.8, B = 9, b = Math.min(B - 1, Math.floor(u * B)), q = u * B - b;   // branches, each project its own
			const th = b * GOLD, el = 0.35 + 0.6 * ((b * 0.381) % 1), len = 6.5 + (b % 3) * 1.4, sp = 0.2 + 1.9 * q * q, sway = Math.sin(t * 0.8 + b) * 0.25 * q;
			const jx = star ? nd[i * 4] * 0.6 : gx, jy = star ? nd[i * 4 + 1] * 0.6 : gy, jz = star ? nd[i * 4 + 2] * 0.6 : gz;
			out[0] = Math.cos(th) * Math.cos(el) * len * q + jx * sp + sway; out[1] = Math.sin(el) * len * q + 1.6 * q * q + jy * sp * 0.8; out[2] = Math.sin(th) * Math.cos(el) * len * q + jz * sp;
		} },
		{ name: 'Atom', dist: 27, pitch: 0.3, smear: 1.6, fn(i, s, fi, gx, gy, gz, t) {
			if (s < 0.24) { const cy = 1 - 2 * (s / 0.24), rad = Math.sqrt(Math.max(0, 1 - cy * cy)), a = fi * GOLD, R = 1.9 * (1 - 0.25 * Math.abs(gy)); out[0] = Math.cos(a) * rad * R; out[1] = cy * R; out[2] = Math.sin(a) * rad * R; return; }
			const u = (s - 0.24) / 0.76, k = Math.min(2, Math.floor(u * 3)), q = u * 3 - k, a = q * TAU + t * (0.55 + 0.2 * k), tilt = k * Math.PI / 3 + 0.3, R = 8;
			out[0] = Math.cos(a) * R + gx * 0.1; out[1] = Math.sin(a) * R * Math.cos(tilt) + gy * 0.1; out[2] = Math.sin(a) * R * Math.sin(tilt) + gz * 0.1;
		} },
		{ name: 'Eye', dist: 25, pitch: 0, smear: 1.6, flat: true, fn(i, s, fi, gx, gy, gz, t) {
			const blink = 1 - 0.92 * Math.pow(Math.max(0, Math.sin(t * 0.45)), 60);
			if (s < 0.6) {                         // iris, with a dark pupil left open in the middle
				const r = 1.5 + 3.4 * (s / 0.6) + gx * 0.1, a = fi * GOLD;
				out[0] = Math.cos(a) * r; out[1] = Math.sin(a) * r * Math.min(1, blink * 1.5); out[2] = -0.05 * r * r + gz * 0.08; return;
			}
			const u = (s - 0.6) / 0.4, up = u < 0.5 ? 1 : -1, q = (u < 0.5 ? u : u - 0.5) * 2, x = (q - 0.5) * 19;
			out[0] = x + gx * 0.12; out[1] = up * 5.4 * Math.pow(Math.max(0, 1 - (2 * q - 1) * (2 * q - 1)), 0.75) * (up > 0 ? blink : 1) + gy * 0.12; out[2] = -1.2 + gz * 0.12;
		} },
		{ name: 'Torus', dist: 27, pitch: 0.6, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			const a = s * TAU + t * 0.05, b = star ? Math.atan2(nd[i * 4 + 1], nd[i * 4]) * 2 : fi * GOLD * 2.7, r = 2.5 * (1 + gx * 0.035), R = 6.3 + r * Math.cos(b);
			out[0] = R * Math.cos(a); out[1] = r * Math.sin(b); out[2] = R * Math.sin(a);
		} },
		{ name: 'Cube', dist: 28, pitch: 0.45, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			const h = 5;
			if (!star && Math.abs(gy) > 1.05) {    // dust that draws the twelve edges
				const k = Math.abs(Math.floor(fi * 7.3)) % 12, ax = k % 3, sa = k & 4 ? 1 : -1, sb = k & 8 ? 1 : -1, v = Math.max(-1, Math.min(1, gx * 0.6)) * h;
				out[ax] = v; out[(ax + 1) % 3] = sa * h; out[(ax + 2) % 3] = sb * h; return;
			}
			const cy = 1 - 2 * s, rad = Math.sqrt(Math.max(0, 1 - cy * cy)), a = fi * GOLD, x = Math.cos(a) * rad, z = Math.sin(a) * rad, m = h / Math.max(Math.abs(x), Math.abs(cy), Math.abs(z));
			out[0] = x * m; out[1] = cy * m; out[2] = z * m;
		} },
		{ name: 'Hourglass', dist: 27, pitch: 0.15, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			if (!star && Math.abs(gy) > 1.2) {     // sand: a thin stream and a growing pile
				const f = (t * 0.22 + fi * 0.618) % 1; out[0] = gx * 0.12 * (1 + f * 4); out[1] = -f * 8.6; out[2] = gz * 0.12 * (1 + f * 4); return;
			}
			const y = (s - 0.5) * 18, r = 0.4 + 5.6 * Math.pow(Math.abs(y) / 9, 0.85), a = fi * GOLD;
			out[0] = Math.cos(a) * r * (1 + gx * 0.03); out[1] = y; out[2] = Math.sin(a) * r * (1 + gz * 0.03);
		} },
		{ name: 'Comet', dist: 28, pitch: 0.2, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			if (s < 0.26) { const cy = 1 - 2 * (s / 0.26), rad = Math.sqrt(Math.max(0, 1 - cy * cy)), a = fi * GOLD, R = 2.1 * (1 - 0.2 * Math.abs(gy)); out[0] = 9 + Math.cos(a) * rad * R; out[1] = 3.5 + cy * R; out[2] = Math.sin(a) * rad * R; return; }
			let q = (s - 0.26) / 0.74; if (!star) q = (q + t * 0.05 + Math.abs(gy) * 0.05) % 1;       // dust streams down the tail
			const w = 0.35 + 3.0 * q;
			out[0] = 8.5 - q * 21 + gx * w * 0.5; out[1] = 3.3 - q * 4 - q * q * 3.5 + (star ? nd[i * 4 + 1] : gy) * w * 0.5; out[2] = (star ? nd[i * 4 + 2] : gz) * w;
		} },
		{ name: 'Mobius', dist: 26, pitch: 0.5, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			const a = s * TAU + t * 0.06, w = (star ? nd[i * 4 + 1] : Math.max(-1, Math.min(1, gx * 0.62))) * 2.6, R = 6.2 + w * Math.cos(a / 2);
			out[0] = R * Math.cos(a); out[1] = w * Math.sin(a / 2) + gy * 0.04; out[2] = R * Math.sin(a);
		} },
		{ name: 'Flower', dist: 27, pitch: 0.7, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			if (!star && Math.abs(gz) > 1.5) { out[0] = gx * 0.14; out[1] = -1 - ((fi * 0.618) % 1 + 1) % 1 * 10; out[2] = gy * 0.14; return; }   // stem
			const a = fi * GOLD, open = 0.85 + 0.15 * Math.sin(t * 0.6);
			const r = s < 0.1 ? 1.3 * Math.sqrt(s / 0.1) : (1.3 + 6.6 * ((s - 0.1) / 0.9)) * (0.3 + 0.7 * Math.abs(Math.cos(3 * a)));
			out[0] = Math.cos(a) * r * open + gx * 0.05; out[1] = (s < 0.1 ? 0.5 : 0.05 * r * r * (2 - open) - 1) + gy * 0.06; out[2] = Math.sin(a) * r * open + gz * 0.05;
		} },
		{ name: 'Pyramid', dist: 28, pitch: 0.3, smear: 1.6, fn(i, s, fi, gx, gy, gz) {
			const q = Math.sqrt(s), h = 6.4 * q, e = (((fi * 0.618) % 1) + 1) % 1 * 4, side = Math.floor(e), f = (e - side) * 2 - 1;
			const x = side === 0 ? f : side === 1 ? 1 : side === 2 ? -f : -1, z = side === 0 ? -1 : side === 1 ? f : side === 2 ? 1 : -f;
			out[0] = x * h + gx * 0.04; out[1] = 5.5 - 11 * q + gy * 0.04; out[2] = z * h + gz * 0.04;
		} },
		{ name: 'Mountain', dist: 27, pitch: 0.4, smear: 2.5, fn(i, s, fi, gx, gy, gz, t, star) {
			const x = (s - 0.5) * 30 + gx * 0.5, z = nd[i * 4 + 2] * 10 + (star ? 0 : gz * 2.4);
			out[0] = x; out[2] = z;
			out[1] = 4.2 * Math.abs(Math.sin(x * 0.33 + 1.3 * Math.sin(z * 0.3))) * Math.exp(-z * z * 0.012) + 1.6 * Math.abs(Math.sin(z * 0.6 + x * 0.21)) - 3.5 + gy * 0.07;
		} },
		{ name: 'Star', dist: 26, pitch: 0, smear: 1.6, flat: true, fn(i, s, fi, gx, gy, gz) {
			const sec = TAU / 5, a = (((fi * GOLD) % TAU) + TAU) % TAU, k = Math.floor(a / sec), f = a / sec - k, A0 = k * sec + Math.PI / 2;
			const ox = Math.cos(A0) * 8, oy = Math.sin(A0) * 8, ix = Math.cos(A0 + sec / 2) * 3.3, iy = Math.sin(A0 + sec / 2) * 3.3, px = Math.cos(A0 + sec) * 8, py = Math.sin(A0 + sec) * 8;
			const ex = f < 0.5 ? ox + (ix - ox) * f * 2 : ix + (px - ix) * (f - 0.5) * 2, ey = f < 0.5 ? oy + (iy - oy) * f * 2 : iy + (py - iy) * (f - 0.5) * 2, r = Math.sqrt(s);
			out[0] = ex * r + gx * 0.05; out[1] = ey * r + gy * 0.05; out[2] = (gz > 0 ? 1 : -1) * 1.5 * (1 - r) + gz * 0.06;
		} },
		{ name: 'Diamond', dist: 27, pitch: 0.2, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			let r, y;
			if (s < 0.14) { r = 3.2 * Math.sqrt(s / 0.14); y = 4; }
			else if (s < 0.4) { const u = (s - 0.14) / 0.26; r = 3.2 + 3.3 * u; y = 4 - 2.4 * u; }
			else { const u = (s - 0.4) / 0.6; r = 6.5 * (1 - u); y = 1.6 - 9 * u; }
			let a = fi * GOLD; const o = Math.PI / 4;
			if (!star && Math.abs(gy) > 1.0) a = Math.round(a / o) * o;                 // dust that draws the facet edges
			const m = ((a % o) + o) % o - o / 2, f = Math.cos(o / 2) / Math.cos(m);
			out[0] = Math.cos(a) * r * f + gx * 0.03; out[1] = y + 1.5 + gz * 0.03; out[2] = Math.sin(a) * r * f;
		} },
		{ name: 'Crown', dist: 26, pitch: 0.28, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			const a = fi * GOLD, R = 5;
			if (!star && Math.abs(gz) > 1.6) {     // a jewel on each point
				const k = Math.abs(Math.floor(fi)) % 5, ja = k * TAU / 5 + TAU / 10, l = Math.hypot(gx, gy, 1) * 1.6; out[0] = Math.cos(ja) * R * 1.13 + gx / l; out[1] = 4.3 + gy / l; out[2] = Math.sin(ja) * R * 1.13 + 1 / l - 0.3; return;
			}
			let y;
			if (s < 0.45) y = -3 + 2.6 * (s / 0.45); else { const h = 4.6 * Math.pow(Math.abs(Math.sin(2.5 * a)), 1.6); y = -0.4 + ((((fi * 0.618) % 1) + 1) % 1) * h; }
			const r = R * (1 + 0.035 * (y + 3)) * (1 + gx * 0.012);
			out[0] = Math.cos(a) * r; out[1] = y; out[2] = Math.sin(a) * r;
		} },
		{ name: 'Lightning', dist: 27, pitch: 0, smear: 1.6, flat: true, fn(i, s, fi, gx, gy, gz, t, star) {
			const X = [2.6, -3.2, 1.2, -2.4], Y = [9.5, 0.4, 1.6, -9.5], cut = [0, 0.48, 0.62, 1];
			const k = s < cut[1] ? 0 : s < cut[2] ? 1 : 2, q = (s - cut[k]) / (cut[k + 1] - cut[k]), w = (k === 1 ? 0.5 : 1.5 * (1 - 0.75 * Math.abs(s - 0.3))) * (star ? 0.5 : 1);
			out[0] = X[k] + (X[k + 1] - X[k]) * q + (star ? nd[i * 4] : gx) * w * 0.55 + 0.12 * Math.sin(t * 9 + s * 30); out[1] = Y[k] + (Y[k + 1] - Y[k]) * q + (star ? nd[i * 4 + 1] : gy) * 0.2; out[2] = gz * 0.15;
		} },
		{ name: 'Fire', dist: 27, pitch: 0.1, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			if (!star && Math.abs(gy) > 1.25) {    // embers rising out of the flame
				const f = (((t * 0.3 + fi * 0.618) % 1) + 1) % 1; out[0] = gx * 1.4 * (1 - f) + Math.sin(t * 2 + fi) * 0.5 * f; out[1] = -5 + f * 17; out[2] = gz * 1.4 * (1 - f); return;
			}
			const r = 4.6 * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.55)), 1.1) * Math.pow(1 - s, 0.35) * (1 - 0.12 * Math.abs(gx)), a = fi * GOLD, y = -6.5 + 15 * s, lick = Math.sin(t * 2.6 + y * 0.55) * 0.7 * s;
			out[0] = Math.cos(a) * r + lick; out[1] = y; out[2] = Math.sin(a) * r + Math.cos(t * 2.1 + y * 0.4) * 0.5 * s;
		} },
		{ name: 'Wings', dist: 28, pitch: 0, smear: 1.6, flat: true, fn(i, s, fi, gx, gy, gz, t) {
			const side = order[i] & 1 ? 1 : -1, F = 10, f = Math.min(F - 1, Math.floor(s * F)), q = s * F - f;
			const L = 5.5 + 7 * Math.sin(Math.PI * (f + 1.5) / (F + 2)), th = -0.75 + f * 0.19 + 0.22 * Math.sin(t * 1.3) * (0.3 + q), w = 0.3 * (1 - 0.5 * q);
			out[0] = side * (0.9 + Math.cos(th) * L * q) + gx * w; out[1] = Math.sin(th) * L * q + 1.5 - 0.05 * L * q * q + gy * w; out[2] = -1.8 * q * q + gz * 0.2;
		} },
		{ name: 'Solar system', dist: 29, pitch: 0.45, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			if (s < 0.22) { const cy = 1 - 2 * (s / 0.22), rad = Math.sqrt(Math.max(0, 1 - cy * cy)), a = fi * GOLD, R = 2.4 * (1 - 0.2 * Math.abs(gy)); out[0] = Math.cos(a) * rad * R; out[1] = cy * R; out[2] = Math.sin(a) * rad * R; return; }
			const k = Math.min(5, Math.floor((s - 0.22) / 0.78 * 6)), R = 4.4 + 1.9 * k;
			if (!star && Math.abs(gy) > 0.85) { const a = fi * GOLD; out[0] = Math.cos(a) * R; out[1] = gz * 0.03; out[2] = Math.sin(a) * R; return; }       // the orbit itself
			const a = t * (0.9 / (1 + k * 0.55)) + k * 1.7, pr2 = 0.32 + 0.11 * k;                                                                              // the planet
			out[0] = Math.cos(a) * R + (star ? nd[i * 4] : gx * 0.6) * pr2; out[1] = (star ? nd[i * 4 + 1] : gy * 0.6) * pr2; out[2] = Math.sin(a) * R + (star ? nd[i * 4 + 2] : gz * 0.6) * pr2;
		} },
		{ name: 'Fireworks', dist: 29, pitch: 0.1, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			const k = Math.min(4, Math.floor(s * 5)), cx = [-8, 6.5, -1, 9, -5][k], cy = [3, 5, 6.5, -1, -4][k], cz = [0, -3, 3, 2, -2][k];
			const f = (((t * 0.16 + k * 0.23) % 1) + 1) % 1, R = (4.2 + k * 0.5) * (1 - Math.exp(-f * 4.5));
			let dx = star ? nd[i * 4] : gx, dy = star ? nd[i * 4 + 1] : gy, dz = star ? nd[i * 4 + 2] : gz; const l = Math.hypot(dx, dy, dz) + 0.001;
			out[0] = cx + dx / l * R; out[1] = cy + dy / l * R - f * f * 3.2; out[2] = cz + dz / l * R;
		} },
		{ name: 'Equalizer', dist: 27, pitch: 0, smear: 1.6, flat: true, live: true, fn(i, s, fi, gx, gy, gz, t, star) {
			const k = Math.min(31, Math.floor(s * 32)), v = (svf(k * 2, t) + svf(k * 2 + 1, t)) / 2, hold = Math.max(audio.hold64[k * 2], audio.hold64[k * 2 + 1]), h = 14.5 * v, f = fr1(fi), x = (k - 15.5) * 0.78;
			if (!star && Math.abs(gz) > 1.5) { out[0] = x + Math.max(-1, Math.min(1, gx * 0.5)) * 0.2; out[1] = -7 + 14.5 * hold + 0.35; out[2] = 0; return; }      // the marker left where the bar last peaked
			if (!star && Math.abs(gy) > 1.3) { out[0] = x + gx * 0.05; out[1] = -7.4 - f * h * 0.28; out[2] = 0.4 + gz * 0.1; return; }                          // reflection below the floor
			out[0] = x + Math.max(-1, Math.min(1, gx * 0.5)) * 0.2; out[1] = -7 + Math.floor(f * h / 0.42) * 0.42; out[2] = gz * 0.06;                          // lamps, one above the other
		} },
		{ name: 'Sound ring', dist: 26, pitch: 0, smear: 1.6, flat: true, live: true, fn(i, s, fi, gx, gy, gz, t, star) {
			const a = s * TAU + Math.PI / 2;
			if (!star && Math.abs(gy) > 1.2) {      // the middle swells with the bass
				const r0 = (1.2 + 2.4 * (audio.on ? audio.bass : 0.45 + 0.2 * Math.sin(t * 2))) * Math.sqrt((((fi * 0.618) % 1) + 1) % 1), a0 = fi * GOLD; out[0] = Math.cos(a0) * r0; out[1] = Math.sin(a0) * r0; out[2] = gz * 0.2; return;
			}
			const m = s < 0.5 ? s * 2 : (1 - s) * 2, r = 4.6 + 4.8 * svf(Math.floor(m * 63), t) + gx * 0.1;
			out[0] = Math.cos(a) * r; out[1] = Math.sin(a) * r; out[2] = gz * 0.25;
		} },
		{ name: 'Vinyl', dist: 25, pitch: 0.85, smear: 1.6, fn(i, s, fi, gx, gy, gz, t, star) {
			let r = s < 0.1 ? 1.9 * Math.sqrt(s / 0.1) : 2.2 + 5.4 * ((s - 0.1) / 0.9); if (!star && s >= 0.1) r = Math.round(r * 2.6) / 2.6;      // grooves
			const a = fi * GOLD + t * 1.4;
			out[0] = Math.cos(a) * r; out[1] = gy * 0.03 + (s < 0.1 ? 0.12 : 0); out[2] = Math.sin(a) * r;
		} },
		{ name: 'Speaker', dist: 26, pitch: 0, smear: 1.6, flat: true, live: true, fn(i, s, fi, gx, gy, gz, t) {
			const r = 7 * Math.sqrt(s), a = fi * GOLD, push = audio.on ? audio.bass * 1.3 + audio.beat * 0.9 : 0.5 + 0.5 * Math.sin(t * 2.2);
			let z = 3.0 * (1 - r / 7) - push * 1.7 * (1 - r / 7.5);
			if (r < 1.7) z = 3.0 * (1 - 1.7 / 7) - Math.sqrt(Math.max(0, 1.7 * 1.7 - r * r)) * 0.8 - push * 1.7 * (1 - r / 7.5);        // dust cap
			if (r > 6.2) z -= 0.6 * Math.sin((r - 6.2) / 0.8 * Math.PI);                                                              // surround
			out[0] = Math.cos(a) * r + gx * 0.03; out[1] = Math.sin(a) * r + gy * 0.03; out[2] = z;
		} },
		{ name: 'Spectrum', dist: 27, pitch: 0, smear: 1.6, flat: true, live: true, fn(i, s, fi, gx, gy, gz, t, star) {
			const f = (((fi * 0.618) % 1) + 1) % 1;
			if (!star && Math.abs(gy) > 1.45) { const r0 = (0.6 + 1.7 * (audio.on ? audio.bass : 0.45)) * Math.sqrt(f), a0 = fi * GOLD; out[0] = Math.cos(a0) * r0; out[1] = Math.sin(a0) * r0; out[2] = gz * 0.15; return; }   // the core
			const part = s < 0.6 ? 0 : s < 0.82 ? 1 : 2, u = part === 0 ? s / 0.6 : part === 1 ? (s - 0.6) / 0.22 : (s - 0.82) / 0.18, a = u * TAU + Math.PI / 2, m = u < 0.5 ? u * 2 : (1 - u) * 2, b = m * 31;
			let r;
			if (part === 0) { const bar = Math.round(u * 96) / 96 * TAU + Math.PI / 2, len = 0.25 + 4.8 * svf(Math.floor(b * 2), t); out[0] = Math.cos(bar) * (4.6 + f * len); out[1] = Math.sin(bar) * (4.6 + f * len); out[2] = gz * 0.12; return; }   // 96 bars
			if (part === 1) r = 3.4 + 0.75 * (hv(0, b) - 0.3) * Math.sin(a * 14 + t * 3) + gx * 0.04;                                                                     // an inner ring that ripples
			else r = 4.9 + 4.8 * audio.hold64[Math.floor(b * 2)] + 0.25;                                                                                                       // dots that mark the recent peaks
			out[0] = Math.cos(a) * r; out[1] = Math.sin(a) * r; out[2] = gz * 0.12;
		} },
		{ name: 'Waterfall', dist: 28, pitch: 0.55, smear: 1.6, live: true, fn(i, s, fi) {
			const f = (((fi * 0.618) % 1) + 1) % 1, b = s * 31, r = f * 46 + audio.frac;      // band across, time flowing away from you
			out[0] = (s - 0.5) * 22; out[1] = -3.2 + 7 * hv(r, b); out[2] = -9 + r * 0.4;
		} },
		{ name: 'Tunnel', dist: 21, pitch: 0, smear: 1.6, flat: true, live: true, fn(i, s, fi, gx, gy, gz) {
			const ring = Math.floor(s * 44), a = fi * GOLD, u = ((a / Math.PI) % 2 + 2) % 2, b = Math.abs(u - 1) * 31, depth = ring + audio.frac;
			const rad = 2.6 + 0.07 * depth + 3.2 * hv(depth, b);
			out[0] = Math.cos(a) * rad; out[1] = Math.sin(a) * rad; out[2] = -7 + depth * 0.75;
		} },
		{ name: 'Sound sphere', dist: 26, pitch: 0.25, smear: 1.6, live: true, fn(i, s, fi) {
			const cy = 1 - 2 * s, rad = Math.sqrt(Math.max(0, 1 - cy * cy)), az = (((fi * GOLD) % TAU) + TAU) % TAU;
			const R = 4.3 + 3.6 * hv(az / TAU * 46, (cy * 0.5 + 0.5) * 31);       // height = pitch, around = time: the sound wraps the globe
			out[0] = Math.cos(az) * rad * R; out[1] = cy * R; out[2] = Math.sin(az) * rad * R;
		} },
		{ name: 'Waveform', dist: 27, pitch: 0, smear: 1.6, flat: true, live: true, fn(i, s, fi, gx, gy, gz, t) {
			const line = Math.min(2, Math.floor(s * 3)), u = s * 3 - line, x = (u - 0.5) * 23, b0 = [1, 11, 22][line], env = Math.sin(Math.PI * u);
			let y = 0; for (let j = 0; j < 5; j++) y += sv(b0 + j * 2, t) * Math.sin(x * (0.5 + line * 0.8 + j * 0.37) + t * (2 + j * 0.9 + line) + j * 1.7);
			out[0] = x; out[1] = (1 - line) * 5 + y * 1.25 * env + gy * 0.05; out[2] = gz * 0.15;
		} },
		{ name: 'Headphones', dist: 27, pitch: 0, smear: 1.6, flat: true, live: true, fn(i, s, fi, gx, gy, gz, t, star) {
			const f = fr1(fi);
			if (s < 0.26) { const a = Math.PI * (s / 0.26); out[0] = Math.cos(a) * 6.2 + gx * 0.14; out[1] = 1.5 + Math.sin(a) * 6 + gy * 0.14; out[2] = gz * 0.2; return; }     // the band over the head
			const u = (s - 0.26) / 0.74, side = u < 0.5 ? -1 : 1, l = lv(side, t), a = fi * GOLD;
			if (!star && Math.abs(gy) > 1.15) { const rr = 3.2 + ((t * 0.5 + f) % 1) * 5 * (0.25 + l), a2 = (f - 0.5) * 2.2; out[0] = side * (6.2 + Math.cos(a2) * rr); out[1] = 1 + Math.sin(a2) * rr; out[2] = gz * 0.1; return; }   // sound leaving each cup
			const r = 2.9 * Math.sqrt(f) * (1 + 0.3 * l);
			out[0] = side * 6.2 + Math.cos(a) * r * 0.85; out[1] = 1 + Math.sin(a) * r * 1.2; out[2] = -l * 0.9 * (1 - f) + gz * 0.05;
		} },
		{ name: 'Stereo field', dist: 27, pitch: 0, smear: 1.6, flat: true, live: true, fn(i, s, fi, gx, gy, gz, t, star) {
			if (!star && Math.abs(gz) > 1.6) { out[0] = gx * 0.03; out[1] = (fr1(fi) - 0.5) * 17; out[2] = 0; return; }       // the middle line: what sits here is in both ears
			const g = Math.min(7, Math.floor(s * 8)), lev = (sv(g * 4, t) + sv(g * 4 + 1, t) + sv(g * 4 + 2, t) + sv(g * 4 + 3, t)) / 4;
			const pan = audio.on ? audio.pan8[g] : 0.5 * Math.sin(t * 0.7 + g), rad = 0.35 + 1.9 * lev;
			out[0] = Math.max(-1, Math.min(1, pan * 1.5)) * 10 + gx * rad * 0.45; out[1] = (g - 3.5) * 2.1 + gy * rad * 0.3; out[2] = gz * 0.2;       // low sounds at the bottom, high at the top, placed left to right
		} },
		{ name: 'Drum kit', dist: 27, pitch: 0, smear: 1.6, flat: true, live: true, fn(i, s, fi, gx, gy, gz, t, star) {
			const d = s < 0.5 ? 0 : s < 0.8 ? 1 : 2, cx = d === 0 ? 0 : d === 1 ? -6.5 : 6.5, cy = d === 0 ? -3 : d === 1 ? 3.5 : 4, R0 = d === 0 ? 4.6 : d === 1 ? 2.9 : 2.3;
			const hit = audio.on ? audio.hit[d] : Math.pow(Math.max(0, Math.sin(t * (d === 0 ? 2.2 : d === 1 ? 1.1 : 4.4) + d)), 8), f = fr1(fi), a = fi * GOLD, R = R0 * (1 + 0.1 * hit);
			if (!star && Math.abs(gy) > 1.1) { out[0] = cx + Math.cos(a) * (R + 0.15); out[1] = cy + Math.sin(a) * (R + 0.15); out[2] = gz * 0.05; return; }     // the rim
			const r = R * Math.sqrt(f); out[0] = cx + Math.cos(a) * r; out[1] = cy + Math.sin(a) * r; out[2] = -hit * 2.2 * (1 - f * f);                         // the skin jumps when struck
		} },
		{ name: 'Piano', dist: 27, pitch: 0, smear: 1.6, flat: true, live: true, fn(i, s, fi, gx, gy, gz, t, star) {
			const k = Math.min(60, Math.floor(s * 61)), blk = keyBlk[k], x = keyX[k], f = fr1(fi), jx = Math.max(-1, Math.min(1, gx * 0.5));
			if (star || Math.abs(gy) < 0.5) {      // the key: white keys long, black keys short and raised; a played key is pushed in
				out[0] = x + jx * (blk ? 0.13 : 0.2); out[1] = -7.4 + (blk ? 1.15 + f * 1.45 : f * 2.5); out[2] = (blk ? -0.25 : 0) + noteNow(k, t) * 0.9; return;
			}
			// the roll: every note that was played rises from its key, so a melody draws its own trail
			const r = fr1(fi * 1.9) * 46;
			if (nh(r, k) > 0.3) { out[0] = x + jx * 0.17; out[1] = -4.5 + (r + audio.frac) * 0.27; out[2] = gz * 0.05; }
			else { out[0] = x + jx * (blk ? 0.13 : 0.2); out[1] = -7.4 + (blk ? 1.15 + f * 1.45 : f * 2.5); out[2] = 0.35; }
		} },
		{ name: 'Concert', dist: 29, pitch: 0.2, smear: 1.6, flat: true, live: true, strobe: true, dustScale: 1.9, starScale: 0.7, fn(i, s, fi, gx, gy, gz, t, star) {
			// Seen from behind the crowd, a little from above. Everything is driven by the hits themselves, so it answers at once,
			// and by how loud it is, so a hard song makes it wild.
			const f = fr1(fi), bc = audio.clockB, ph = bc - Math.floor(bc), on = audio.on;
			const en = on ? Math.min(1, audio.levelS * 1.8) : 0.45, kick = on ? audio.hit[0] : Math.pow(Math.max(0, Math.sin(t * 2.6)), 8), jet = on ? audio.jet : Math.pow(Math.max(0, Math.sin(t * 0.65)), 20);
			if (s < 0.3) {                         // the crowd: eight rows; it hops with the beat and is thrown up by every kick, arms in the air
				const n = Math.floor(s / 0.3 * 240), c = n % 30, r = Math.floor(n / 30), own = fr1(n * 7.31), p2 = (ph - r * 0.04 + 1) % 1;
				const hop = Math.max(4 * p2 * (1 - p2) * (0.15 + 0.8 * en), kick * (0.9 + 0.9 * own) * (0.5 + en));
				const x = (c - 14.5 + (r % 2) * 0.5) * 0.9 + Math.sin(bc * Math.PI + own * 6) * 0.12 * en, y = -5.2 - r * 0.62 + hop, z = -1 - r * 1.35;
				if (!star && Math.abs(gy) > 1.05) { const side = gx > 0 ? 1 : -1; out[0] = x + side * (0.22 + 0.2 * Math.sin(bc * Math.PI + own * 6)); out[1] = y + 0.5 + f * (0.4 + 1.0 * en); out[2] = z; return; }
				out[0] = x + gx * 0.2; out[1] = y + gz * 0.24; out[2] = z + gy * 0.1;
			} else if (s < 0.38) {                 // six flame jets along the stage front, shooting up after a heavy kick
				const j = Math.min(5, Math.floor((s - 0.3) / 0.08 * 6)), h = jet * (7 + 3 * fr1(j * 3.7)) * f;
				out[0] = (j - 2.5) * 4.6 + gx * (0.12 + h * 0.05); out[1] = -5.6 + h; out[2] = 2.2 + gz * (0.12 + h * 0.05);
			} else if (s < 0.6) {                  // the screen behind the stage: the sound, large
				const k = Math.min(31, Math.floor((s - 0.38) / 0.22 * 32)), v = (svf(k * 2, t) + svf(k * 2 + 1, t)) / 2;
				out[0] = (k - 15.5) * 0.82 + Math.max(-1, Math.min(1, gx * 0.5)) * 0.24; out[1] = -5 + Math.floor(f * (0.6 + 13 * v) / 0.5) * 0.5; out[2] = 9.5;
			} else if (s < 0.7) {                  // speaker stacks, left and right, each pumping with its own channel and with the kick
				const side = s < 0.65 ? -1 : 1, l = Math.min(1.4, lv(side, t) * 0.7 + kick * 0.9), a = fi * GOLD;
				if (!star && Math.abs(gy) > 1.0) { const e = f * 4, q = e % 1 * 2 - 1, w = 2.3, h = 5, ed = Math.floor(e); out[0] = side * 15.5 + (ed === 0 || ed === 2 ? q * w : ed === 1 ? w : -w); out[1] = -0.6 + (ed === 1 || ed === 3 ? q * h : ed === 0 ? h : -h); out[2] = 5; return; }
				const cone = Math.min(2, Math.floor(fr1(fi * 3.3) * 3)), r = 1.45 * Math.sqrt(f) * (1 + 0.55 * l);
				out[0] = side * 15.5 + Math.cos(a) * r; out[1] = -3.9 + cone * 3.3 + Math.sin(a) * r; out[2] = 5 - l * 1.8 * (1 - f);
			} else {                               // ten beams from the rig: they jump to a new spot on the beat, scissor when it is loud, and widen on the hits
				const b = Math.min(9, Math.floor((s - 0.7) / 0.3 * 10)), ox = (b - 4.5) * 3, n0 = Math.floor(bc), u0 = Math.min(1, (bc - n0) * 3), u = u0 * u0 * (3 - 2 * u0);
				const h0 = Math.sin(n0 * 12.9898 + b * 78.233) * 43758.5453, h1 = Math.sin((n0 + 1) * 12.9898 + b * 78.233) * 43758.5453;
				const aim = ((h0 - Math.floor(h0)) * 2 - 1) * (1 - u) + ((h1 - Math.floor(h1)) * 2 - 1) * u, pan = on ? audio.pan : 0;
				const tx = aim * 13 + Math.sin(t * 3.1 + b * 0.9) * 3.5 * en + pan * 6, tz = -5 + 4 * Math.sin(b * 1.7 + n0 * 0.6), w = 0.05 + f * (0.25 + 0.5 * (on ? audio.env8[b % 8] : 0.3) + 0.35 * kick);
				out[0] = ox + (tx - ox) * f + gx * w; out[1] = 10 - f * 17 + gy * 0.06; out[2] = 6 + (tz - 6) * f + gz * w;
			}
		} },
		{ name: 'Laser show', dist: 28, pitch: 0, smear: 1.6, flat: true, live: true, dustScale: 1.7, starScale: 0.7, fn(i, s, fi, gx, gy, gz, t) {
			const E = Math.min(2, Math.floor(s * 3)), j = Math.abs(Math.floor(fi)) % 5, f = fr1(fi * 1.3);
			const spread = 0.1 + 0.55 * (audio.on ? Math.min(1, audio.tre + audio.hit[2] * 0.7) : 0.4 + 0.3 * Math.sin(t * 0.8));
			const th = Math.PI / 2 + (j - 2) * spread + 0.55 * Math.sin(t * 1.1 + E * 2.1) + (audio.on ? audio.pan * 0.6 : 0), len = f * 17;
			out[0] = (E - 1) * 10 + Math.cos(th) * len + gx * 0.03; out[1] = -7 + Math.sin(th) * len + gy * 0.03; out[2] = Math.sin(t * 0.6 + E + j) * f * 3 + gz * 0.03;
		} },
		{ name: 'Crowd', dist: 29, pitch: 0.3, smear: 1.6, flat: true, live: true, dustScale: 1.7, starScale: 0.7, fn(i, s, fi, gx, gy, gz, t, star) {
			const n = Math.floor(s * 300), c = n % 30, r = Math.floor(n / 30), kick = audio.on ? audio.hit[0] : 0.3, ph = (n * 0.7548) % 1;
			const wave = Math.pow(Math.max(0, Math.sin(c * 0.3 - t * 2.4 + r * 0.2)), 2), x = (c - 14.5) * 0.82, y = -4.5 + r * 0.6 + wave * 1.5 + kick * 0.9 * (0.4 + ph);
			if (!star && Math.abs(gy) > 1.3) { out[0] = x + gx * 0.05; out[1] = y + 1.05; out[2] = 5 - r * 1.35; return; }      // a light held up over each head
			out[0] = x + gx * 0.14; out[1] = y + gz * 0.16; out[2] = 5 - r * 1.35 + gy * 0.08;
		} },
		{ name: 'DJ booth', dist: 26, pitch: 0.78, smear: 1.6, live: true, fn(i, s, fi, gx, gy, gz, t, star) {
			const f = fr1(fi), a = fi * GOLD;
			if (s < 0.72) {                        // two decks, turning
				const side = s < 0.36 ? -1 : 1, u = (s < 0.36 ? s : s - 0.36) / 0.36; let r = 3.4 * Math.sqrt(u); if (!star && r > 1.1) r = Math.round(r * 3) / 3;
				const a2 = a + t * 1.5; out[0] = side * 5.4 + Math.cos(a2) * r; out[1] = gy * 0.03 + (r < 1.1 ? 0.15 : 0); out[2] = Math.sin(a2) * r;
			} else if (s < 0.88) {                 // the mixer: eight meters between the decks
				const k = Math.min(7, Math.floor((s - 0.72) / 0.16 * 8)), v = (sv(k * 4, t) + sv(k * 4 + 2, t)) / 2;
				out[0] = (k - 3.5) * 0.42; out[1] = Math.floor(f * (0.3 + 3.2 * v) / 0.3) * 0.3; out[2] = gz * 0.1;
			} else { const e = f * 4, q = e % 1 * 2 - 1, ed = Math.floor(e); out[0] = ed === 0 || ed === 2 ? q * 10 : ed === 1 ? 10 : -10; out[1] = -0.4; out[2] = ed === 1 || ed === 3 ? q * 4.4 : ed === 0 ? 4.4 : -4.4; }      // the edge of the table
		} },
	];
	// ---------- your own pictures as shapes ----------
	// A picture is stored as up to 5000 points: x, y (0..255) and the colour at that point, sorted from left to right.
	{   // a pair of beamed notes, drawn by hand so it does not depend on which fonts the computer has
		const c = document.createElement('canvas'); c.width = c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#fff';
		[[92, 222], [208, 196]].forEach(([hx, hy]) => { x.beginPath(); x.ellipse(hx, hy, 42, 30, -0.35, 0, 7); x.fill(); x.fillRect(hx + 26, hy - 150, 13, 150); });
		x.beginPath(); x.moveTo(118, 72); x.lineTo(247, 46); x.lineTo(247, 84); x.lineTo(118, 110); x.closePath(); x.fill();
		const pts = sampleImage(c); if (pts) SHAPES.push(imageShape({ name: 'Note', pts, mono: true }));
	}
	// ---------- Lounge: a late bar, made for slow and sad songs ----------
	// A grand piano with its lid open, a small drum kit and a singer at a microphone under one spotlight. She holds out a
	// hand and lets light fall from it to the floor: more when there is more sound, a thin thread when it is quiet. Notes
	// that are played rise out of the piano. Nothing here jumps; the drums only breathe.
	try {
		const sil = (w, h, draw) => {          // a drawing becomes a list of the points it covers
			const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
			x.fillStyle = x.strokeStyle = '#fff'; x.lineCap = x.lineJoin = 'round'; draw(x);
			const d = x.getImageData(0, 0, w, h).data, pts = [];
			for (let yy = 0; yy < h; yy += 2) for (let xx = (yy >> 1) & 1; xx < w; xx += 2) if (d[(yy * w + xx) * 4 + 3] > 128) pts.push(xx, yy);
			return pts;
		};
		const line = (x, pts, lw) => { x.lineWidth = lw; x.beginPath(); pts.forEach((q, k) => (k ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.stroke(); };
		const WOMAN = sil(300, 300, x => {
			x.beginPath(); x.ellipse(148, 36, 21, 25, 0, 0, 7); x.fill();                                   // head
			x.beginPath(); x.moveTo(160, 14); x.bezierCurveTo(196, 30, 190, 96, 184, 126); x.lineTo(168, 122); x.bezierCurveTo(172, 90, 170, 60, 156, 44); x.closePath(); x.fill();   // long hair down her back
			x.fillRect(142, 58, 11, 16);                                                                    // neck
			x.beginPath(); x.moveTo(112, 80); x.quadraticCurveTo(148, 66, 180, 80); x.lineTo(163, 136); x.lineTo(136, 136); x.closePath(); x.fill();      // shoulders narrowing to the waist
			x.beginPath(); x.moveTo(136, 132); x.bezierCurveTo(122, 176, 112, 236, 92, 290); x.lineTo(214, 290); x.bezierCurveTo(196, 236, 180, 176, 163, 132); x.closePath(); x.fill();   // the long dress
			line(x, [[118, 86], [92, 118], [66, 146]], 12); x.beginPath(); x.ellipse(57, 152, 12, 6, -0.5, 0, 7); x.fill();      // the arm held out, hand open
			line(x, [[176, 88], [190, 132], [184, 176]], 10);                                               // the other arm at her side
		});
		const GRAND = sil(420, 300, x => {
			x.beginPath(); x.moveTo(60, 150); x.lineTo(345, 150); x.quadraticCurveTo(394, 152, 394, 169); x.quadraticCurveTo(394, 188, 345, 188); x.lineTo(60, 188); x.closePath(); x.fill();   // the body, tail rounded
			x.fillRect(30, 166, 40, 15);                                                                    // the keyboard
			[78, 215, 362].forEach(lx => { x.fillRect(lx, 188, 8, 88); x.fillRect(lx - 3, 276, 14, 7); });  // three legs
			line(x, [[108, 188], [108, 262]], 3); line(x, [[97, 265], [121, 265]], 4);                      // the pedals
			line(x, [[64, 147], [84, 58], [352, 58], [392, 147]], 5);                                       // the lid, open
			line(x, [[300, 148], [322, 60]], 3);                                                            // the stick that holds it
			line(x, [[110, 118], [330, 118]], 1.5); line(x, [[100, 96], [338, 96]], 1.5); line(x, [[92, 76], [346, 76]], 1.5);   // strings, seen in the lid
			x.fillRect(0, 212, 26, 6); line(x, [[3, 218], [3, 282]], 3); line(x, [[23, 218], [23, 282]], 3);   // the bench
		});
		if (WOMAN.length > 200 && GRAND.length > 200) SHAPES.push({ name: 'Lounge', dist: 23, pitch: 0.06, smear: 1.6, flat: true, sway: 0.4, live: true, dustScale: 1.5, starScale: 0.75, fn(i, s, fi, gx, gy, gz, t, star) {
			const f = fr1(fi), on = audio.on, FL = -6.6, a = fi * GOLD, lvl = on ? Math.min(1, audio.levelS * 1.6) : 0.4;
			if (s < 0.3) {                         // the singer
				if (!star && Math.abs(gy) > 0.75) {
					// what she lets fall: it gathers in her hand, slips off and sinks slowly to the floor, where it spreads out
					const ph = fr1(fi * 7.31), HX = -3.75, HY = -0.75;
					if (ph > 0.22 + 0.7 * lvl) { out[0] = HX + gx * 0.13; out[1] = HY + 0.14 + Math.abs(gz) * 0.07; out[2] = 0.3 + gy * 0.05; return; }
					const u = (t * 0.3 + ph * 9.7) % 1, drop = u * u, w = 0.05 + 0.3 * drop;
					if (u > 0.9) { const sp = (u - 0.9) * 10; out[0] = HX + gx * (0.3 + 1.6 * sp); out[1] = FL + 0.05; out[2] = 0.3 + gz * (0.3 + 1.2 * sp); return; }
					out[0] = HX + Math.sin(t * 0.5 + ph * 30) * 0.35 * drop + gx * w; out[1] = HY - (HY - FL) * drop / 0.81; out[2] = 0.3 + gz * w; return;
				}
				const k = Math.floor(f * (WOMAN.length >> 1)) * 2, px = WOMAN[k], py = WOMAN[k + 1], sc = 12 / 270, up = 1 - py / 300;
				out[0] = 0.4 + (px - 150) * sc + Math.sin(t * 0.42) * 0.16 * up + gx * 0.02; out[1] = FL + (290 - py) * sc; out[2] = gz * 0.1;      // she sways a little
			} else if (s < 0.56) {                 // the grand piano
				if (!star && Math.abs(gz) > 1.15) {      // the notes being played rise out of it
					const ph = fr1(fi * 3.71), act = on ? Math.min(1, (audio.env8[3] + audio.env8[4] + audio.env8[5]) * 0.6) : 0.3;
					if (ph < 0.08 + act * 0.75) { const u = (t * 0.24 + ph * 13.3) % 1; out[0] = -11.4 + fr1(fi * 5.13) * 7.6 + Math.sin(t * 0.5 + ph * 20) * 0.4 * u; out[1] = -2.9 + u * 6; out[2] = -2.4 + gy * 0.4; return; }
				}
				const k = Math.floor(f * (GRAND.length >> 1)) * 2, px = GRAND[k], py = GRAND[k + 1], body = py > 148 && py < 190;
				out[0] = -13.7 + px * 0.0262 + gx * 0.02; out[1] = FL + (284 - py) * 0.0262; out[2] = -2.5 + gz * (body ? 0.55 : 0.12);
			} else if (s < 0.75) {                 // the small kit: it only breathes with the hits
				const u = (s - 0.56) / 0.19, X0 = 8.2, Z = -3, soft = 0.45, rim = !star && Math.abs(gy) > 1.0;
				const disc = (cx, cy, rx, ry, lift, tilt) => { const r = rim ? 1 : Math.sqrt(f); out[0] = cx + Math.cos(a) * rx * r; out[1] = cy + Math.sin(a) * ry * r + lift * (1 - r * r) + Math.cos(a) * rx * r * tilt; out[2] = Z + gz * 0.05; };
				const stand = (cx, top) => { out[0] = cx + gx * 0.02; out[1] = FL + fr1(fi * 2.3) * (top - FL); out[2] = Z + gz * 0.02; };
				const k = on ? audio.hit[0] * soft : 0.1 * Math.pow(Math.max(0, Math.sin(t * 1.1)), 6), sn = on ? audio.hit[1] * soft : 0, hh = on ? audio.hit[2] * soft : 0;
				if (u < 0.36) { const r = rim ? 1 : Math.sqrt(f), R = 1.75 * (1 + 0.05 * k); out[0] = X0 + Math.cos(a) * R * r; out[1] = -4.75 + Math.sin(a) * R * r; out[2] = Z + 1 + k * 1.1 * (1 - r * r); }      // bass drum, facing you
				else if (u < 0.5) { if (!star && Math.abs(gz) > 1.2) stand(X0 - 2.9, -3.5); else disc(X0 - 2.9, -3.4, 1.0, 0.28, sn * 0.5, 0); }                       // snare
				else if (u < 0.62) { if (!star && Math.abs(gz) > 1.2) stand(X0 - 4.5, -2.3); else disc(X0 - 4.5, -2.3 + (f > 0.5 ? 0.1 + hh * 0.25 : 0), 0.9, 0.17, 0, 0); }   // hi-hat: two plates that part a little
				else if (u < 0.76) { if (!star && Math.abs(gz) > 1.2) stand(X0 + 2.9 + (f - 0.5) * 1.6, -4.2); else disc(X0 + 2.9, -4.1, 1.15, 0.32, k * 0.3, 0); }       // floor tom on its legs
				else if (u < 0.9) { if (!star && Math.abs(gz) > 1.2) stand(X0 + 2.3, -1.2); else disc(X0 + 2.3, -1.1, 1.35, 0.3, 0, 0.16 + 0.05 * Math.sin(t * 0.7) + hh * 0.08); }   // a ride cymbal, swaying
				else disc(X0 - 0.3, -2.55, 0.95, 0.3, k * 0.25, -0.08);                                                                                           // the tom on the bass drum
			} else if (s < 0.85) {                 // the stage and the microphone
				const u = (s - 0.75) / 0.1;
				if (u < 0.22) { const top = 4.0, q = fr1(fi * 2.3); if (q > 0.9) { out[0] = -1.05 + gx * 0.09; out[1] = top + 0.12 + gy * 0.09; out[2] = 0.5 + gz * 0.09; } else { out[0] = -1.75 + 0.7 * Math.max(0, q / 0.9 * 4 - 3) + gx * 0.015; out[1] = FL + q / 0.9 * (top - FL); out[2] = 0.5; } }
				else { const e = f * 3, q = (e % 1) * 2 - 1, ed = Math.floor(e), face = !star && Math.abs(gy) > 0.9 ? -fr1(fi * 4.1) * 0.8 : 0;      // the edge of a low platform
					out[0] = ed === 0 ? q * 14.5 : ed === 1 ? -14.5 : 14.5; out[1] = FL - 0.08 + (ed === 0 ? face : 0); out[2] = ed === 0 ? 3.4 : -1.6 + q * 5; }
			} else {                               // the light: a pool of it on the floor around her, and three lamps over the back of the room
				const u = (s - 0.85) / 0.15;
				if (u < 0.45) { const rr = !star && Math.abs(gy) > 0.9 ? 1 : Math.sqrt(fr1(fi * 1.7)), br = 1 + 0.04 * Math.sin(t * 0.35); out[0] = -0.6 + Math.cos(a) * 4.4 * rr * br; out[1] = FL + 0.03; out[2] = 0.5 + Math.sin(a) * 1.9 * rr * br; }
				else { const j = Math.min(2, Math.floor((u - 0.45) / 0.55 * 3)), lx = (j - 1) * 8.5 - 1, q = fr1(fi * 1.9), LZ = -4.5;
					if (q < 0.2) { out[0] = lx; out[1] = 8.1 + q / 0.2 * 3.6; out[2] = LZ; }                                                              // the cord
					else if (q < 0.42) { out[0] = lx + gx * 0.16; out[1] = 7.25 + gy * 0.14; out[2] = LZ + gz * 0.16; }                                   // the bulb
					else { const top = q > 0.8, r = top ? 0.55 : 1.55; out[0] = lx + Math.cos(a) * r; out[1] = top ? 8.05 : 7.3; out[2] = LZ + Math.sin(a) * r; } }   // the shade: a wide rim and a narrow top
			}
		} });
	} catch (e) { /* no canvas to draw on: the shape is left out */ }
	const BUILTIN = SHAPES.length;
	function imageShape(im) {
		const P = im.pts, M = Math.floor(P.length / 5), SC = 18 / 256;
		return { name: im.name, dist: im.album ? 28 : 27, pitch: 0, smear: 1.6, flat: true, img: im, fn(i, s, fi, gx, gy, gz, t, star, p) {
			if (im.album) {
				const cell = cellOf(p, s, M), k = cell * 5, x = (P[k] - 128) * SC, y = (128 - P[k + 1]) * SC, lum = (0.3 * P[k + 2] + 0.55 * P[k + 3] + 0.15 * P[k + 4]) / 255, d = p - 2 * N;
				if (d < 0) {
					// the notes themselves are not drawn on a cover. With its colours filling the room, their soft clouds
					// become a slow glow behind the picture
					if (p >= N && S.aPalette && im.pal) { out[0] = x * 3.4 + Math.sin(t * 0.21 + i) * 2; out[1] = y * 2.6 + Math.cos(t * 0.17 + i * 1.7) * 1.6; out[2] = 16 + 4 * Math.sin(t * 0.3 + i * 0.9); return; }
					out[0] = x; out[1] = y; out[2] = 0.4; return;
				}
				const ph = (d * 0.6180339) % 1, X = audio.sec, parts = S.aParts && audio.on && S.mSections;
				if (d >= M) {
					// tonight's records: the covers played before this one, kept small in a column beside it
					const hd = d - M, tile = Math.floor(hd / 576);
					if (S.aHistory && tile < albumHist.length) {
						const c = hd % 576, cx = c % 24, cy = Math.floor(c / 24);
						out[0] = 12.9 + (cx / 23 - 0.5) * 2.5; out[1] = 7.2 - tile * 3.05 + (0.5 - cy / 23) * 2.5; out[2] = 1.2 + 0.12 * Math.sin(t * 0.8 + tile * 1.3 + cx * 0.2); return;
					}
				} else if (albumProg < 1 && im.rank) {
					// drawn with the song: the strongest lines of the picture are there from the start, a sketch; every other
					// point waits far behind as a faint star and flies in when the song has come that far
					const due = Math.max(0, (im.rank[cell] - 0.1) / 0.9) * 0.7 + ph * 0.25;
					if (albumProg < due) { out[0] = x * 2.7 + Math.sin(ph * 50) * 7 + Math.sin(t * 0.2 + ph * 9) * 0.6; out[1] = y * 2.7 + Math.cos(ph * 70) * 6; out[2] = 24 + ph * 26; return; }
				}
				const col2 = Math.floor((P[k] - 3) / 250 * 31.99), r0 = Math.hypot(x, y), am = Math.min(1.2, S.musicAmt);
				const still = parts ? 1 - 0.75 * X.rest : 1;          // in a calm part the picture is whole and nearly still
				// bright parts stand towards you (much more so with depth on), and the picture breathes slowly
				// the kick throws the bright parts towards you, and a snare shakes the rows sideways for an instant
				let z = -lum * (S.aRelief ? 2.1 : 0.5) + 0.1 * still * Math.sin(r0 * 1.15 - t * 2.4) - (audio.on ? (audio.spec[col2] * 0.3 + audio.hit[0] * 0.7 * lum + audio.boom * 1.2 * lum) * am : 0), wx = x + (audio.on ? audio.snare * 0.4 * am * Math.sin(P[k + 1] * 0.9 + tNow * 31) : 0), wy = y;
				// drops: each hit lets one fall somewhere on the cover; its ring spreads and bends the picture where it passes
				const D = audio.drops;
				for (let j = 0; j < D.length; j++) {
					const age = tNow - D[j].t; if (age > 2.6) continue;
					const ddx = x - D[j].x, ddy = y - D[j].y, rr = Math.hypot(ddx, ddy) + 0.001, w = age * 5 - rr;
					if (w > -1.3 && w < 1.3) { const hgt = still * D[j].a * Math.exp(-w * w * 3) * (1 - age / 2.6) * Math.cos(w * 3.6); z -= hgt * 0.85; wx += ddx / rr * hgt * 0.24; wy += ddy / rr * hgt * 0.24; }
				}
				// a new cover washes in from one point: a tall ring runs outward and the picture behind it has already changed
				const ca = tNow - albumT;
				if (ca < 3.4) { const ax = x - albumO[0], ay = y - albumO[1], rr = Math.hypot(ax, ay) + 0.001, w = ca * 8 - rr; if (w > -1.6 && w < 3) { const hgt = Math.exp(-w * w * 0.8) * (w < 0 ? 1 : 0.6 + 0.4 * Math.cos(w * 3)); z -= 2.4 * hgt; wx += ax / rr * hgt * 0.55; wy += ay / rr * hgt * 0.55; } }
				const amp = (0.04 + (audio.on ? 0.05 * audio.levelS * am : 0.02)) * still;
				wx += amp * Math.sin(y * 1.2 + t * 1.3) + amp * 0.5 * Math.sin(y * 2.7 - t * 2.1); wy += amp * Math.sin(x * 1.1 - t * 1.1) + amp * 0.4 * Math.sin(x * 2.3 + t * 1.7);
				if (parts) {
					// the song's parts shape the picture
					if (X.build > 0.02 && ph < X.build * 0.6) {          // a build-up: more and more points lift off the surface
						const u = 1 - ph / (X.build * 0.6); z -= u * 2.6 * X.build; wy += u * 1.1 * X.build + 0.18 * u * Math.sin(tNow * 3 + ph * 40); wx += 0.22 * u * Math.sin(tNow * 2.3 + ph * 60);
					}
					const e = tNow - X.dropAt;
					if (e >= 0 && e < 3.2) {                               // a drop: the picture is thrown apart and falls back into place
						const env = e < 0.16 ? e / 0.16 : Math.exp(-(e - 0.16) * 2.1), A = X.dropPow * (0.5 + 2.7 * ph) * env;
						wx += x / (r0 + 0.3) * A * 1.25; wy += y / (r0 + 0.3) * A * 1.25; z -= A * 1.9 * (0.3 + lum);
					}
					if (X.outroU > 0) {                                    // the outro: it runs down like sand, a few grains first
						const st = ph * 0.8, f = Math.max(0, X.outroU - st) / (1 - st), fall = f * f * 24;
						wy -= fall; wx += Math.sin(ph * 90) * f * 1.3; z += f * 2;
					}
				}
				const edge = Math.max(Math.abs(x), Math.abs(y)) / 8.8;
				if (edge > 0.93) { const push = (edge - 0.93) / 0.07 * ((t * 0.13 + ph) % 1) * 1.3; wx += x / (r0 + 0.01) * push; wy += y / (r0 + 0.01) * push; z -= push * 0.5; }      // the edges fray and stream away
				if (d >= M) { const f = (t * 0.07 + ph) % 1, er = audio.on ? audio.jet * (0.4 + ph) : 0; out[0] = wx + Math.sin(t * 0.8 + ph * 40) * (0.6 * f + er * 1.5); out[1] = wy + f * 2 + er * 2.5 + Math.cos(t * 0.6 + ph * 30) * 0.4 * f; out[2] = z - 0.4 - f * 6 - er * 4; return; }      // spare dust drifts off like sparks
				out[0] = wx; out[1] = wy; out[2] = z; return;
			}
			const k = Math.min(M - 1, Math.floor(s * M)) * 5;
			out[0] = (P[k] - 128) * SC + gx * 0.022; out[1] = (128 - P[k + 1]) * SC + gy * 0.022; out[2] = star ? 0 : gz * 0.1;
		} };
	}
	// Worked out once for every cover: which points carry its lines (they are drawn first), its three strongest colours,
	// and a small copy for the column of covers played earlier.
	function albumExtras(P) {
		const M = Math.floor(P.length / 5), G = Math.round(Math.sqrt(M)), lum = new Float32Array(M), edge = new Float32Array(M), rank = new Float32Array(M);
		for (let i = 0; i < M; i++) lum[i] = (0.3 * P[i * 5 + 2] + 0.55 * P[i * 5 + 3] + 0.15 * P[i * 5 + 4]) / 255;
		for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const i = y * G + x; edge[i] = ((i * 7919) % 97) * 1e-5 + Math.hypot(lum[y * G + Math.min(G - 1, x + 1)] - lum[y * G + Math.max(0, x - 1)], lum[Math.min(G - 1, y + 1) * G + x] - lum[Math.max(0, y - 1) * G + x]); }
		Array.from({ length: M }, (_, i) => i).sort((a, b) => edge[b] - edge[a]).forEach((i, r) => { rank[i] = r / M; });
		const acc = [], sum = new Float32Array(12); for (let h = 0; h < 12; h++) acc.push([0, 0, 0]);
		for (let i = 0; i < M; i++) {
			const r = P[i * 5 + 2] / 255, g = P[i * 5 + 3] / 255, b = P[i * 5 + 4] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), dl = mx - mn; if (dl < 0.15) continue;
			const hue = mx === r ? ((g - b) / dl + 6) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4, h = Math.min(11, Math.floor(hue * 2)), w = dl * (0.25 + (mx + mn) / 2);
			acc[h][0] += r * w; acc[h][1] += g * w; acc[h][2] += b * w; sum[h] += w;
		}
		const best = Array.from({ length: 12 }, (_, h) => h).filter(h => sum[h] > M * 0.004).sort((a, b) => sum[b] - sum[a]).slice(0, 3);
		const pal = best.map(h => { const c = acc[h].map(v => v / sum[h]), mx = Math.max(c[0], c[1], c[2], 0.01), k = Math.max(1, 0.9 / mx); return c.map(v => Math.min(1, v * k)); });
		if (!pal.length) pal.push([0.8, 0.86, 0.92]);          // a cover with no colour in it: a cool white
		while (pal.length < 3) pal.push(pal[pal.length - 1]);
		const small = new Uint8Array(24 * 24 * 3), st = G / 24; let sig = 0;
		for (let c = 0; c < 576; c++) { const i = Math.min(G - 1, Math.floor((Math.floor(c / 24) + 0.5) * st)) * G + Math.min(G - 1, Math.floor((c % 24 + 0.5) * st)); for (let j = 0; j < 3; j++) { small[c * 3 + j] = P[i * 5 + 2 + j]; sig = (sig * 31 + P[i * 5 + 2 + j]) >>> 0; } }
		return { rank, pal, small, sig };
	}
	// The cover's strongest colour is also the colour of the text around the picture.
	function applyAccent() {
		const pal = S.aPalette && albumIm && nowInfo ? albumIm.pal : null, c = pal ? pal[0].map(v => v * 0.75 + 0.25) : null;
		if (c) root.style.setProperty('--abyss-accent', hex(c)); else root.style.removeProperty('--abyss-accent');
		if (opts.onPalette) opts.onPalette(pal ? pal.map(q => hex(q.map(v => v * 0.75 + 0.25))) : null);
	}
	// The line being sung. The words are fetched by the program around this one (see fetchLyrics); nothing is fetched while
	// the setting is off.
	function lyricFetch() {
		const key = nowInfo ? nowInfo.title + '|' + (nowInfo.artist || '') : '';
		if (!S.aLyrics || !key || !opts.fetchLyrics) { lyr = null; lyrKey = ''; lyricShow(''); return; }
		if (key === lyrKey) return;
		lyrKey = key; lyr = null; lyricShow('');
		opts.fetchLyrics(nowInfo.title, nowInfo.artist || '', +nowInfo.dur || audio.sec.dur || 0, text => {
			if (lyrKey !== key || !text) return;
			const lines = []; String(text).split('\n').forEach(l => { const m = /^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/.exec(l.trim()); if (m) lines.push([+m[1] * 60 + +m[2], m[3]]); });
			lyr = lines.length ? lines : null;
		});
	}
	function lyricShow(text) {
		if (text === lyrShown) return; lyrShown = text;
		if (ui.lyric) { ui.lyric.textContent = text; ui.lyric.classList.toggle('is-on', !!text); }
		if (opts.onLyric) opts.onLyric(text);
	}
	function lyricTick() {
		if (!lyr || !S.aLyrics || !clockOk()) { if (lyrShown && (!lyr || !S.aLyrics)) lyricShow(''); return; }
		const sT = songT() + 0.2; let cur = '';
		for (let j = 0; j < lyr.length && lyr[j][0] <= sT; j++) cur = sT - lyr[j][0] < 14 ? lyr[j][1] : '';      // a line stays until the next one, at most a while
		lyricShow(cur);
	}
	// which cell of a cover a particle sits in: dust is dealt out one per cell, in a scattered order
	function cellOf(p, s, M) { return p >= 2 * N ? ((p - 2 * N) * 7919) % M : Math.min(M - 1, Math.floor(s * M)); }
	function syncShapes() {
		SHAPES.length = BUILTIN;
		(S.images || []).forEach(im => { if (im && im.pts && im.pts.length >= 250) SHAPES.push(imageShape(im)); });
		if (albumIm && S.album) SHAPES.push(imageShape(albumIm));
		const want = S.shapeName ? SHAPES.findIndex(sh => sh.name === S.shapeName) : -1;
		if (want >= 0) S.shape = want;
		else if (!(S.shape >= 0 && S.shape < SHAPES.length)) S.shape = 0;          // the name is kept: if it is the album cover, it comes back when the cover does
		else if (!S.shapeName) S.shapeName = SHAPES[S.shape].name;
	}
	// Text drawn large and sampled like a picture. Used for the note glyph and for "text as a shape".
	function textPoints(text, font) {
		const c = document.createElement('canvas'); c.width = 900; c.height = 300;
		const x = c.getContext('2d'); let size = 230; const fam = font || '"Arial Black", Impact, "Segoe UI", sans-serif';
		x.font = '900 ' + size + 'px ' + fam; const w = x.measureText(text).width; if (w > 860) size = Math.floor(size * 860 / w);
		x.font = '900 ' + size + 'px ' + fam; x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; try { x.letterSpacing = '10px'; } catch (e) {} x.fillText(text, 450, 155);
		return sampleImage(c);
	}
	function addText(text) {
		text = (text || '').trim().slice(0, 24); if (!text) return;
		const pts = textPoints(text); if (!pts) return;
		S.images = (S.images || []).concat([{ name: text.slice(0, 16), pts, mono: true }]); syncShapes(); buildPanel(); set({ shape: BUILTIN + S.images.length - 1 }); recolor();
		if (opts.onSettings) opts.onSettings(Object.assign({}, S));
	}
	// What is playing: a line in the corner, and its cover as a shape.
	function clockNow() { return frozen ? tNow : performance.now() / 1000; }
	function songT() { const X = audio.sec; return X.songT0 > -1e8 ? clockNow() - X.songT0 : -1; }
	// Called about once a second with the player's position. While it plays, the clock is only corrected when it is off;
	// a jump means the listener skipped within the song, and what was remembered ahead is looked up again.
	function setPosition(pos, playing) {
		const X = audio.sec, c = clockNow(); if (!X.songKey) return;
		if (X.tickT > -50 && c - X.tickT > 5) X.clockBad = true;
		X.playing = !!playing; X.tickT = c;
		const want = c - pos; if (Math.abs(want - X.songT0) > 0.6) { if (playing && X.iN > 3 && Math.abs(want - X.songT0) > 3) X.clockBad = true; X.songT0 = want; X.memLast = -9; } else if (playing) X.songT0 += (want - X.songT0) * 0.25;      // small differences are evened out, so the clock neither drifts nor jitters
	}
	function clockOk() { const X = audio.sec; return X.songT0 > -1e8 && X.playing && clockNow() - X.tickT < 4; }
	function setNowPlaying(info) {
		nowInfo = info && info.title ? info : null; trainSong();
		{ const X = audio.sec, key = nowInfo ? nowInfo.title + '|' + (nowInfo.artist || '') : '';
			if (key !== X.songKey) {
				// the song that just ended is remembered: its quietest and fullest moments and how hard it was
				if (X.songKey && X.mx > X.mn + 0.05 && X.heard > (X.dur > 30 ? X.dur * 0.6 : 90)) {
					const old = S.songs[X.songKey], lo = old ? Math.min(old[0], X.mn) : X.mn, hi = old ? Math.max(old[1], X.mx) : X.mx, r3 = v => Math.round(v * 1000) / 1000;
					S.songs = Object.assign({}, S.songs); // where its drops were, if the clock could be trusted the whole way; otherwise what was known before is kept
					S.songs[X.songKey] = [r3(lo), r3(hi), r3(X.moodSum / Math.max(1, X.heard)), Date.now(), X.clockBad || X.tickT < -50 ? (old && old[4]) || [] : X.got.slice(0, 40)];
					const keys = Object.keys(S.songs); if (keys.length > 500) { keys.sort((a, b) => S.songs[a][3] - S.songs[b][3]); for (let j = 0; j < keys.length - 500; j++) delete S.songs[keys[j]]; }
					if (opts.onSettings) opts.onSettings(Object.assign({}, S));
				}
				X.songKey = key; X.iN = 0; X.chorus = false; X.hi = false; X.hiT = -99; X.dropEnd = -99; X.intro = !!key && !((+nowInfo.pos || 0) > 15); X.songT0 = key ? clockNow() - (+nowInfo.pos || 0) : -1e9; X.playing = true; X.tickT = -99; X.heard = 0; X.got = []; X.memLast = -9; X.clockBad = (+nowInfo.pos || 0) > 5; X.armed = false;
				{ const k = key && S.songs[key]; X.mem = k && k[4] ? k[4].slice() : []; } X.dur = key ? +nowInfo.dur || 0 : 0; } }
		if (ui.now) ui.now.textContent = nowInfo ? '♪ ' + nowInfo.title + (nowInfo.artist ? ' · ' + nowInfo.artist : '') : '';
		lyricFetch(); applyAccent();
		const src = info && (info.thumbUrl || (info.thumb ? 'data:image/jpeg;base64,' + info.thumb : ''));
		if (!src || !S.album) return;
		const img = new Image();
		img.onload = () => {
			const pts = sampleImage(img, true); if (!pts || dead) return;
			const showing = SHAPES[S.shape] && SHAPES[S.shape].img && SHAPES[S.shape].img.album;
			const ex = albumExtras(pts);
			if (albumIm && albumIm.sig !== ex.sig) { albumHist = [albumIm].concat(albumHist.filter(h => h.sig !== albumIm.sig && h.sig !== ex.sig)).slice(0, 6); }      // the one before joins the column
			albumIm = { name: 'Album', pts, album: true, rank: ex.rank, pal: ex.pal, small: ex.small, sig: ex.sig }; syncShapes(); buildPanel(); applyAccent();
			if (showing) { S.shape = SHAPES.length - 1; albumT = tNow; albumO = [(Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12]; colOld.set(col); albumFade = true; }
			setPhases(); resizeSprites(); recolor(); if (albumFade) fadeUntil = Math.max(fadeUntil, tNow + 3.6); syncUi();
		};
		img.src = src;
	}
	function sampleImage(img, full) {
		const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height; if (!w || !h) return null;
		const sc = (full ? 220 : 380) / Math.max(w, h), cw = Math.max(1, Math.round(w * sc)), chh = Math.max(1, Math.round(h * sc));
		const c = document.createElement('canvas'); c.width = cw; c.height = chh;
		const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0, cw, chh);
		const d = ctx.getImageData(0, 0, cw, chh).data, n = cw * chh;
		if (full) {                          // a whole photo becomes a grid of 96 x 96 cells
			const G = 96, c2 = document.createElement('canvas'); c2.width = c2.height = G;
			const x2 = c2.getContext('2d', { willReadFrequently: true }); x2.drawImage(img, 0, 0, G, G);
			const d2 = x2.getImageData(0, 0, G, G).data, flat = new Array(G * G * 5);
			for (let i = 0; i < G * G; i++) { const o = i * 4, f = i * 5; flat[f] = Math.round((i % G) / (G - 1) * 250 + 3); flat[f + 1] = Math.round(Math.floor(i / G) / (G - 1) * 250 + 3); flat[f + 2] = d2[o]; flat[f + 3] = d2[o + 1]; flat[f + 4] = d2[o + 2]; }
			return flat;
		}
		let clearPx = 0; for (let i = 0; i < n; i++) if (d[i * 4 + 3] < 128) clearPx++;
		const alpha = clearPx > n * 0.02, bg = [0, 0, 0];
		// without transparency the background is taken to be the colour in the corners
		[[0, 0], [cw - 1, 0], [0, chh - 1], [cw - 1, chh - 1]].forEach(([x, y]) => { const o = (y * cw + x) * 4; for (let j = 0; j < 3; j++) bg[j] += d[o + j] / 4; });
		const mask = new Uint8Array(n); let total = 0;
		for (let i = 0; i < n; i++) { const o = i * 4; if (alpha ? d[o + 3] > 110 : Math.abs(d[o] - bg[0]) + Math.abs(d[o + 1] - bg[1]) + Math.abs(d[o + 2] - bg[2]) > 90) { mask[i] = 1; total++; } }
		if (total < 60) return null;
		// the outline is what makes a letter or a logo readable, so it gets its points first
		const edge = [];
		for (let i = 0; i < n; i++) { if (!mask[i]) continue; const x = i % cw, y = (i - x) / cw; if (x === 0 || y === 0 || x === cw - 1 || y === chh - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - cw] || !mask[i + cw]) edge.push(i); }
		const rows = [], fit = 250 / Math.max(cw, chh), BUDGET = 7000;
		const add = i => { const x = i % cw, y = (i - x) / cw, o = i * 4; rows.push([Math.round((x - cw / 2) * fit + 128), Math.round((y - chh / 2) * fit + 128), d[o], d[o + 1], d[o + 2]]); };
		const eKeep = Math.min(edge.length, Math.floor(BUDGET * 0.5)), eStep = edge.length / Math.max(1, eKeep);
		for (let k = 0; k < eKeep; k++) add(edge[Math.floor(k * eStep)]);
		const lat = Math.max(1, Math.ceil(Math.sqrt(total / Math.max(1, BUDGET - eKeep))));
		for (let y = 0; y < chh; y += lat) for (let x = (y / lat) % 2 ? Math.floor(lat / 2) : 0; x < cw; x += lat) { const i = y * cw + x; if (mask[i]) add(i); }
		rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
		return [].concat(...rows);
	}
	function addImageFile(file) {
		if (!file) return;
		const url = URL.createObjectURL(file), img = new Image();
		img.onload = () => {
			const pts = sampleImage(img); URL.revokeObjectURL(url);
			if (!pts) { caption.textContent = 'Found no shape in the image'; return; }
			const name = (file.name || 'Image').replace(/\.[^.]+$/, '').slice(0, 18) || 'Image';
			S.images = (S.images || []).concat([{ name, pts }]); syncShapes(); buildPanel(); set({ shape: SHAPES.length - 1 }); recolor();
			if (opts.onSettings) opts.onSettings(Object.assign({}, S));
		};
		img.onerror = () => URL.revokeObjectURL(url);
		img.src = url;
	}
	function removeImage(idx) {
		const cur2 = SHAPES[S.shape] && SHAPES[S.shape].img;
		S.images = S.images.filter((im, k) => k !== idx); syncShapes();
		const keep = cur2 ? SHAPES.findIndex(sh => sh.img === cur2) : S.shape; S.shape = keep >= 0 ? keep : 0;
		buildPanel(); recolor(); syncUi(); if (opts.onSettings) opts.onSettings(Object.assign({}, S));
	}
	syncShapes();
	const ANIMS = ['Still', 'Breathe', 'Wave', 'Swirl', 'Swarm', 'Heartbeat', 'Nova', 'Stream'];
	function animate(t, ph) {
		let x = out[0], y = out[1], z = out[2];
		switch (S.anim) {
			case 1: { const m = 1 + 0.08 * Math.sin(t * 0.9); x *= m; y *= m; z *= m; break; }
			case 2: y += 0.8 * Math.sin(x * 0.45 + z * 0.3 + t * 1.4); break;
			case 3: { const a = 0.55 * Math.sin(t * 0.5 - Math.hypot(x, z) * 0.25), c = Math.cos(a), s2 = Math.sin(a), nx = c * x - s2 * z; z = s2 * x + c * z; x = nx; break; }
			case 4: x += 0.4 * Math.sin(t * 1.3 + ph * 40); y += 0.4 * Math.sin(t * 1.1 + ph * 70); z += 0.4 * Math.cos(t * 0.9 + ph * 55); break;
			case 5: { const b = 1 + 0.11 * Math.pow(Math.max(0, Math.sin(t * 2.4)), 12) + 0.07 * Math.pow(Math.max(0, Math.sin(t * 2.4 - 0.55)), 12); x *= b; y *= b; z *= b; break; }
			case 6: { const k = 1 + 1.1 * Math.exp(-(t % 9) * 1.1) * (0.3 + ph); x *= k; y *= k; z *= k; break; }
			case 7: x += 1.3 * Math.sin(t * 0.35 + y * 0.22); z += 0.7 * Math.cos(t * 0.27 + y * 0.18); break;
		}
		out[0] = x; out[1] = y; out[2] = z;
	}
	function step(dt, t) {
		const sh = SHAPES[S.shape] || SHAPES[0], fn = sh.fn, sm = sh.smear, anim = S.anim !== 0 && !sh.live && !(sh.img && sh.img.album), mr = S.morph;      // shapes that show the sound are not stirred by the general animations
		const arriving = tNow < arriveUntil;
		const kLive = sh.live ? 1 - Math.exp(-dt * 45) : 0, mJit = audio.on && S.mShimmer && !stillNow ? audio.hit[2] * 0.3 * Math.min(2, S.musicAmt) : 0;
		const ta = (tNow - transT0) * 6 / Math.max(1, S.transTime), tt = ta < 9 ? transType : 0;   // the journey is written for 6 s and stretched to the chosen time
		const odd = frameNo & 1;
		// Where each particle belongs is the costly part. The notes and their glow are worked out every time; the dust, which
		// only drifts, takes turns: a third of it each time (a sixth in the background), the rest keeps heading for where it
		// was last told to go. Shapes that show the sound, shape changes and arrivals are still worked out in full.
		const share = sh.live || tt || arriving || mJit || tgtAll > 0 ? 1 : awayNow ? 6 : 3, turn = frameNo % share; if (tgtAll > 0) tgtAll--;
		for (let p = 0; p < P; p++) {
			const i = slot[p * 2]; if (i < 0) continue;
			if (lite && p >= 2 * N && ((p & 1) === odd) && !tt) continue;
			const fi = order[i] + slot[p * 2 + 1] * sm, q = p * 3;
			if (share === 1 || p < 2 * N || p % share === turn) {
				fn(i, clamp01((fi + 0.5) / N), fi, jit[q], jit[q + 1], jit[q + 2], sh.live ? t : shapeT, p < N, p);
				if (anim && (p >= N || S.anim !== 4)) animate(t, sz[q + 1]);
				tgt[q] = out[0]; tgt[q + 1] = out[1]; tgt[q + 2] = out[2];
			} else { out[0] = tgt[q]; out[1] = tgt[q + 1]; out[2] = tgt[q + 2]; }
			if (arriving) {                        // a note that was just born flies in from far away, its dust trailing behind
				const ar = tNow - arriveAt[i];
				if (ar < 2.6) {
					const ph = sz[q + 1], u0 = (ar - (p < N ? 0 : 0.15 + ph * 0.6)) / 1.6, u = u0 < 0 ? 0 : u0 > 1 ? 1 : u0, e = 1 - (1 - u) * (1 - u) * (1 - u), F = 42;
					const fx = nd[i * 4] * F + out[0], fy = Math.abs(nd[i * 4 + 1]) * F * 0.7 + 8 + out[1], fz = nd[i * 4 + 2] * F + out[2];
					cur[q] = fx + (out[0] - fx) * e + jit[q] * 0.25 * (1 - e); cur[q + 1] = fy + (out[1] - fy) * e + jit[q + 1] * 0.25 * (1 - e); cur[q + 2] = fz + (out[2] - fz) * e + jit[q + 2] * 0.25 * (1 - e);
					continue;
				}
			}
			if (mJit && p >= 2 * N) { const ph2 = sz[q + 1] * 50; out[0] += Math.sin(t * 23 + ph2) * mJit; out[1] += Math.cos(t * 19 + ph2) * mJit; }
			let k = kLive || 1 - Math.exp(-dt * rate[p] * mr);
			if (tt) {
				// A shape change is one slow, eased journey from where the particle was to where it belongs now.
				// Nothing snaps: dust sets off first and the notes settle last, each on a slightly curved path,
				// while the whole cloud turns a little, like plankton carried by a current.
				const ph = sz[q + 1];
				const d = tt === 2 ? Math.max(0, Math.min(1, (from[q] + 14) / 28)) * 2.4 + ph * 0.6 : ph * 1.3 + (p < N ? 0.9 : 0);
				let u = (ta - d) / (3.6 + ph * 1.6); u = u < 0 ? 0 : u > 1 ? 1 : u;
				const e = u * u * u * (u * (u * 6 - 15) + 10), w = Math.sin(Math.PI * u);
				let x = from[q] + (out[0] - from[q]) * e, y = from[q + 1] + (out[1] - from[q + 1]) * e, z = from[q + 2] + (out[2] - from[q + 2]) * e;
				const an = w * (tt === 3 ? -0.35 : 0.45), c = Math.cos(an), s2 = Math.sin(an), nx = c * x - s2 * z; z = s2 * x + c * z; x = nx;
				const m = tt === 3 ? 1 + 0.2 * w : 1;                     // "utandning": the cloud swells a little on the way
				cur[q] = (x + w * jit[q] * 0.8) * m; cur[q + 1] = (y + w * jit[q + 1] * 0.8) * m; cur[q + 2] = (z + w * jit[q + 2] * 0.8) * m;
				continue;
			}
			cur[q] += (out[0] - cur[q]) * k; cur[q + 1] += (out[1] - cur[q + 1]) * k; cur[q + 2] += (out[2] - cur[q + 2]) * k;
		}
	}

	// ---------- projection (same maths as the vertex shader) ----------
	function project(x, y, z, o) {
		const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
		x = x * pulseK - cam.c[0]; y = y * pulseK - cam.c[1]; z = z * pulseK - cam.c[2];
		const x1 = cy * x + sy * z, z1 = -sy * x + cy * z, y2 = cp * y - sp * z1, z2 = sp * y + cp * z1 + cam.dist - camKick;
		o.z = z2; if (z2 <= 0.1) return o;
		o.x = (cam.f * x1 / (W / H) / z2 * 0.5 + 0.5) * W; o.y = (0.5 - cam.f * y2 / z2 * 0.5) * H; return o;
	}

	// ---------- colours and sizes from the settings ----------
	function hsl(h, s, l) { const f = n => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; }
	const mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
	function noteColor(i) {
		let c;
		if (S.color === 'age') c = fresh[i] > 0.5 ? mix([1, 0.72, 0.3], [1, 0.95, 0.85], (fresh[i] - 0.5) * 2) : mix([0.22, 0.4, 1], [1, 0.72, 0.3], fresh[i] * 2);
		else if (S.color === 'links') { const f = Math.sqrt(nodes[i].deg / maxDeg); c = f < 0.5 ? mix([0.2, 0.75, 0.8], [0.95, 0.35, 0.8], f * 2) : mix([0.95, 0.35, 0.8], [1, 0.95, 0.8], (f - 0.5) * 2); }
		else if (S.color === 'single') c = hsl((S.hue + (groupOf[i] % 5 - 2) * 7 + 360) % 360, 0.75, 0.56 + (groupOf[i] % 3) * 0.07);
		else c = nodes[i].color;
		const lum = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
		return [lum + (c[0] - lum) * S.sat, lum + (c[1] - lum) * S.sat, lum + (c[2] - lum) * S.sat];
	}
	let ncol = [];
	function recolor() {
		ncol = nodes.map((n, i) => noteColor(i));
		const imS = SHAPES[S.shape] && SHAPES[S.shape].img, imP = imS && S.imgColor && !imS.mono ? imS.pts : null, imM = imP ? Math.floor(imP.length / 5) : 0;
		const palNow = S.aPalette && imS && imS.album && imS.pal ? imS.pal : null;
		const sh1 = SHAPES[S.shape] || {}, near = hover >= 0 ? new Set(adj[hover]) : null, km = imS ? [0.8, S.glow * 0.15, 1.7, S.bg * 0.5] : sh1.dustScale ? [0.8, S.glow * 0.4, 1.5, S.bg * 0.6] : [1, S.glow, 1, S.bg];
		for (let p = 0; p < P; p++) {
			const i = slot[p * 2], q = p * 4; let a = baseAlpha[p] * km[kind[p]] * S.bright;
			if (i >= 0) {
				let c = ncol[i]; const w = wmix[p];
				if (imP) {                       // the particle takes the colour of the point it sits on in the picture
					const fi = order[i] + slot[p * 2 + 1] * 1.6, k = (imS.album ? cellOf(p, clamp01((fi + 0.5) / N), imM) : Math.min(imM - 1, Math.floor(clamp01((fi + 0.5) / N) * imM))) * 5;
					let r0 = imP[k + 2] / 255, g0 = imP[k + 3] / 255, b0 = imP[k + 4] / 255; const lum = 0.3 * r0 + 0.55 * g0 + 0.15 * b0;
					if (imS.album) {
						const hd = p - 2 * N - imM, tile = Math.floor(hd / 576);
						if (kind[p] === 2 && hd >= 0 && S.aHistory && tile < albumHist.length) {          // a point in one of the small covers
							const sm = albumHist[tile].small, c3 = (hd % 576) * 3; r0 = sm[c3] / 255; g0 = sm[c3 + 1] / 255; b0 = sm[c3 + 2] / 255;
							a = S.bright * (0.07 + 0.4 * Math.pow(0.3 * r0 + 0.55 * g0 + 0.15 * b0, 0.8)) * (1 - tile * 0.1);
						} else if (kind[p] === 1 && palNow) { const pc = palNow[i % 3]; r0 = pc[0]; g0 = pc[1]; b0 = pc[2]; a = 0.026 * S.bright; }      // the glow behind the picture
						else a = kind[p] === 2 ? S.bright * (0.1 + 0.62 * Math.pow(lum, 0.8)) * (hd < 0 ? 1 : 0.5) : 0;
						colT[q] = r0; colT[q + 1] = g0; colT[q + 2] = b0; colT[q + 3] = hidden[i] ? 0 : a; if (p < 2 * N) alphaBase[p] = kind[p] === 1 ? a : 0; continue;
					}
					else if (lum < 0.3) { const lift = 0.3 - lum; r0 += lift; g0 += lift; b0 += lift * 1.2; }        // very dark ink still has to glow
					c = [r0, g0, b0];
				}
				colT[q] = (c[0] * w + 1 - w) * tone[0]; colT[q + 1] = (c[1] * w + 1 - w) * tone[1]; colT[q + 2] = (c[2] * w + 1 - w) * tone[2];
				if (focusGroup >= 0 && groupOf[i] !== focusGroup) a *= 0.12;
				if (hidden[i]) a = 0; else if (matchSet && !matchSet.has(i)) a *= p < N ? 0.16 : 0.07;
				if (hover >= 0 && p < N) a = (i === hover || near.has(i)) ? 1.25 : a * 0.45;
			} else { const b = (p - (P - BG)) * 3; colT[q] = bgCol[b]; colT[q + 1] = bgCol[b + 1]; colT[q + 2] = bgCol[b + 2];
				if (palNow) { const pc = palNow[(p - (P - BG)) % 3]; colT[q] = bgCol[b] * 0.3 + pc[0] * 0.7; colT[q + 1] = bgCol[b + 1] * 0.3 + pc[1] * 0.7; colT[q + 2] = bgCol[b + 2] * 0.3 + pc[2] * 0.7; } }      // the stars behind take the cover's colours
			colT[q + 3] = a; if (p < 2 * N) alphaBase[p] = a;
		}
		for (let e = 0; e < edges.length; e++) {
			const [a, b] = edges[e], hot = hover >= 0 && (a === hover || b === hover);
			let al = (hot ? 0.75 : hover >= 0 ? 0.03 : 0.085) * S.links * (hot ? 1 : S.bright);
			if ((imS || sh1.dustScale) && !hot) al *= 0.12;            // links would scribble over a picture or a stage
			if (hidden[a] || hidden[b]) al = 0; else if (matchSet && !matchSet.has(a) && !matchSet.has(b)) al *= 0.1;
			if (focusGroup >= 0 && groupOf[a] !== focusGroup && groupOf[b] !== focusGroup) al *= 0.15;
			const ca = ncol[a], cb = ncol[b];
			lcolT.set([ca[0], ca[1], ca[2], al, cb[0], cb[1], cb[2], al], e * 8);
		}
		startFade();
		groups.forEach((g, gi) => {
			const c = [0, 0, 0]; g.ids.forEach(id => { for (let j = 0; j < 3; j++) c[j] += ncol[id][j] / g.ids.length; }); g.color = c;
			if (labels[gi]) labels[gi].style.color = hex(c.map(v => v * 0.6 + 0.4));
			if (swatches[gi]) swatches[gi].style.background = hex(c);
		});
	}
	// Colours, brightness and sizes never jump: they glide to their new values in about half a second.
	function startFade() {
		if (snapNext) { col.set(colT); lcol.set(lcolT); for (let p = 0; p < P; p++) sz[p * 3] = szT[p]; snapNext = false; uploadLook(); fadeUntil = -1; return; }
		fadeUntil = tNow + 1.5;
	}
	function uploadLook() {
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.col); gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.lcol); gl.bufferData(gl.ARRAY_BUFFER, lcol, gl.DYNAMIC_DRAW);
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.sz); gl.bufferData(gl.ARRAY_BUFFER, sz, gl.DYNAMIC_DRAW);
	}
	function fadeStep(dt, t) {
		const done = t >= fadeUntil, k = done ? 1 : 1 - Math.exp(-dt * 5.5);
		const im1 = SHAPES[S.shape] && SHAPES[S.shape].img;
		if (albumFade && im1 && im1.album && !done) {
			const Pp = im1.pts, M2 = Math.floor(Pp.length / 5), SC2 = 18 / 256, ca = t - albumT;
			for (let p2 = 2 * N; p2 < P - BG; p2++) {
				const c5 = (((p2 - 2 * N) * 7919) % M2) * 5, far = Math.hypot((Pp[c5] - 128) * SC2 - albumO[0], (128 - Pp[c5 + 1]) * SC2 - albumO[1]);
				let u = (ca - far / 8) / 0.5; u = u < 0 ? 0 : u > 1 ? 1 : u; const q4 = p2 * 4;
				col[q4] = colOld[q4] + (colT[q4] - colOld[q4]) * u; col[q4 + 1] = colOld[q4 + 1] + (colT[q4 + 1] - colOld[q4 + 1]) * u; col[q4 + 2] = colOld[q4 + 2] + (colT[q4 + 2] - colOld[q4 + 2]) * u; col[q4 + 3] = colOld[q4 + 3] + (colT[q4 + 3] - colOld[q4 + 3]) * u;
			}
		} else { albumFade = false; for (let i = 0, n = P * 4; i < n; i++) col[i] += (colT[i] - col[i]) * k; }
		for (let i = 0, n = lcol.length; i < n; i++) lcol[i] += (lcolT[i] - lcol[i]) * k;
		for (let p2 = 0; p2 < P; p2++) sz[p2 * 3] += (szT[p2] - sz[p2 * 3]) * k;
		uploadLook(); if (done) fadeUntil = -1;
	}
	// ---------- search, time travel, pulses ----------
	function updateMatch() {
		const q = query.trim().toLowerCase();
		if (!q) { matchSet = null; return; }
		matchSet = new Set();
		nodes.forEach((n, i) => { if (q[0] === '#' ? (n.tags || []).some(tg => tg.toLowerCase().startsWith(q.slice(1))) : n.name.toLowerCase().includes(q) || n.group.toLowerCase().includes(q)) matchSet.add(i); });
	}
	// Notes created after the chosen moment are hidden. Returns true if anything changed; newly shown notes flare.
	function computeHidden(quiet) {
		const cut = tMin + (tMax - tMin) * timeCut; let changed = false;
		for (let i = 0; i < N; i++) {
			const h = timeCut < 1 && (nodes[i].ctime || nodes[i].mtime) > cut ? 1 : 0;
			if (h !== hidden[i]) { changed = true; if (!h && !quiet) { arriveAt[i] = tNow; arriveUntil = tNow + 3; pulseAt[i] = tNow + 1.6; pulsing = true; } hidden[i] = h; }
		}
		if (ui.timeLabel) { let vis = 0; for (let i = 0; i < N; i++) if (!hidden[i]) vis++; const dd = new Date(cut); ui.timeLabel.textContent = dd.toISOString().slice(0, 10) + '  ·  ' + vis + ' notes'; if (ui.timeBig) ui.timeBig.textContent = dd.getDate() + ' ' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][dd.getMonth()] + ' ' + dd.getFullYear(); }
		if (ui.timeRange && document.activeElement !== ui.timeRange) ui.timeRange.value = Math.round(timeCut * 1000);
		return changed;
	}
	// A note was written to: its star flares and the flare travels outward along its links.
	function pulse(path) {
		const i0 = pathIdx.get(path); if (i0 === undefined) return;
		lightThread(i0);
		const seen = new Set([i0]); let ring = [i0];
		for (let depth = 0; depth < 4 && ring.length; depth++) {
			const next = [];
			ring.forEach(i => { pulseAt[i] = tNow + depth * 0.55; pulseAmp[i] = depth ? 0.7 : 1; pulseRate[i] = 1.4; adj[i].forEach(j => { if (!seen.has(j)) { seen.add(j); next.push(j); } }); });
			ring = next;
		}
		pulsing = true;
	}
	function runPulses(t) {
		let any = false;
		for (let i = 0; i < N; i++) {
			const age = t - pulseAt[i]; let b = 0;
			const life = 4.5 / pulseRate[i];
			if (age < 0) { if (age > -6) any = true; } else if (age < life) { b = pulseAmp[i] * Math.exp(-age * pulseRate[i]); any = true; }
			if (b > 0 || age < life + 0.2) { col[i * 4 + 3] = hidden[i] ? 0 : alphaBase[i] * (1 + 3.5 * b) + b * 0.7; col[(N + i) * 4 + 3] = hidden[i] ? 0 : alphaBase[N + i] * (1 + 8 * b) + b * 0.03; }
			sz[i * 3] = szT[i] * (1 + 1.5 * b);
		}
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.col); gl.bufferSubData(gl.ARRAY_BUFFER, 0, col.subarray(0, 2 * N * 4));
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.sz); gl.bufferSubData(gl.ARRAY_BUFFER, 0, sz.subarray(0, N * 3));
		pulsing = any;
	}

	// ---------- sound ----------
	// Listens to what the computer is playing (falls back to the microphone). Nothing is recorded or stored.
	async function startAudio() {
		stopAudio();
		if (S.audioDevice && opts.onAudioDevice) {          // a chosen output is listened to by a small helper outside the page
			audio.ext = true; audio.on = true; audio.src = S.audioDevice.replace(/\s*\(.*\)\s*$/, ''); opts.onAudioDevice(S.audioDevice); syncUi(); return;
		}
		const md = navigator.mediaDevices;
		if (!md || !md.getUserMedia) { audio.src = 'sound cannot be read here'; syncUi(); return; }
		let stream = null, src = '';
		try { stream = await md.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'desktop' } }, video: { mandatory: { chromeMediaSource: 'desktop' } } }); src = 'computer audio'; } catch (e) { stream = null; }
		if (stream && !stream.getAudioTracks().length) { stream.getTracks().forEach(tr => tr.stop()); stream = null; }
		if (!stream) { try { stream = await md.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); src = 'the microphone'; } catch (e) { stream = null; } }
		if (!stream || !S.music || dead) { if (stream) stream.getTracks().forEach(tr => tr.stop()); audio.src = stream ? '' : 'found no sound source'; syncUi(); return; }
		const AC = window.AudioContext || window.webkitAudioContext; audio.ctx = new AC(); audio.an = audio.ctx.createAnalyser(); audio.an.fftSize = 4096; audio.an.smoothingTimeConstant = 0.5;
		audio.ctx.createMediaStreamSource(stream).connect(audio.an); audio.buf = new Uint8Array(audio.an.frequencyBinCount);
		audio.stream = stream; audio.on = true; audio.src = src; syncUi();
	}
	function stopAudio() {
		if (audio.ext && opts.onAudioDevice) opts.onAudioDevice(null);
		audio.ext = false; audio.raw.fill(0);
		if (audio.stream) audio.stream.getTracks().forEach(tr => tr.stop());
		if (audio.ctx) audio.ctx.close().catch(() => {});
		audio.stereo = false; audio.pan = 0; audio.pan8.fill(0); audio.boom = 0; audio.sp = 0; audio.spv = 0; needClear = true; audio.sec.state = ''; audio.sec.build = 0; audio.sec.rest = 0; audio.sec.hype = 0; audio.sec.sw = 0; if (ui.section) ui.section.textContent = ''; audio.hasNotes = false; audio.noteOn.fill(0); audio.noteAct.fill(0); audio.period = 0.5;
		audio.on = false; audio.stream = null; audio.ctx = null; audio.an = null; audio.src = ''; audio.level = audio.bass = audio.tre = audio.beat = 0; audio.spec.fill(0); audio.fine.fill(0); audio.env8.fill(0); audio.hit.fill(0);
	}
	const pr = { x: 0, y: 0, z: 0 };
	// ---------- the parts of a song ----------
	// Three slow measures are followed: how bright the sound is (where its weight sits between bass and treble), how much
	// bass there is, and how much treble. From how they move over the last seconds the view tells apart:
	//   build-up  the brightness keeps climbing, treble grows, hits come faster (a snare roll), the bass is often gone
	//   sweep       the brightness slides quickly up or down
	//   drop        the bass and the kick come back right after a build-up or a calm part
	//   calm part    the bass has gone and no kicks come
	//   tyst        nothing is playing
	function sections(dt) {
		const R = audio.raw, X = audio.sec, cl = v => v < 0 ? 0 : v > 1 ? 1 : v;
		let sw = 0, sk = 0, b = 0, h = 0, l = 0;
		for (let k = 0; k < 64; k++) { const v = R[k], w = v * v * v; sw += w; sk += k * w; l += v; if (k < 10) b += v; else if (k >= 40) h += v; }
		const a = Math.min(1, dt * 5);
		const cenNow = sw > 1e-6 ? sk / sw / 63 : X.cen; X.cenF += (cenNow - X.cenF) * Math.min(1, dt * 18);
		X.cen += (cenNow - X.cen) * a; X.bass += (b / 10 - X.bass) * a; X.high += (h / 24 - X.high) * a; X.lvl += (l / 64 - X.lvl) * a;
		X.bassLong += (X.bass - X.bassLong) * Math.min(1, dt / (X.bass > X.bassLong ? 5 : 16));      // how much bass the song has when it is going: learned fast, forgotten slowly
		X.roll *= Math.exp(-dt / 0.8); X.hype *= Math.exp(-dt / 5);
		// Tuned on songs the listener marked by hand: level and brightness together follow what he calls lugn, vanlig and drop.
		const lv = l / 64, iNow = 0.4 * lv + 0.6 * (h / 24);
		if (X.iN === 0) {
			X.iF = X.iS = X.iLo = X.iHi = iNow; X.lvlF = X.lvlLong = lv; X.brk = -1; X.mn = 9; X.mx = -9; X.moodSum = 0;
			// A song heard before starts with its whole range known. A new one starts from what songs usually reach, so its
			// first loud bar is not taken for its peak.
			const k = S.songs && S.songs[X.songKey]; X.known = !!k;
			if (k) { X.iLo = Math.min(iNow, k[0]); X.iHi = Math.max(iNow, k[1]); }
			else { let n = 0, hs = 0; for (const key in S.songs || {}) { hs += S.songs[key][1]; n++; } X.iHi = Math.max(iNow, n ? hs / n : 0.56); }
			if (ui.now && nowInfo) ui.now.textContent = '♪ ' + nowInfo.title + (nowInfo.artist ? ' · ' + nowInfo.artist : '') + (k ? '  ·  learned' : '');
		}
		if (X.iN > 3 && X.quiet === 0 && X.playing) { if (X.iS < X.mn) X.mn = X.iS; if (X.iS > X.mx) X.mx = X.iS; X.moodSum += audio.mood * dt; X.heard += dt; }
		X.rp = (X.rp + 1) % 80; X.rb[X.rp * 2] = clockNow(); X.rb[X.rp * 2 + 1] = iNow;      // the last second and a bit, reading by reading
		const ago = n => ((X.rp - n + 160) % 80) * 2, stepNow = iNow - X.rb[ago(6) + 1];        // how much it has risen in the last tenth of a second
		X.iN += dt; X.iF += (iNow - X.iF) * Math.min(1, dt / 0.5); X.iS += (iNow - X.iS) * Math.min(1, dt / 2.5);
		X.iLo = Math.min(X.iLo, X.iS); X.iHi = Math.max(X.iHi, X.iS); X.iLo += (X.iS - X.iLo) * Math.min(1, dt / 240); X.iHi += (X.iS - X.iHi) * Math.min(1, dt / 240);      // the range forgets slowly
		const rng = Math.max(0.2, X.iHi - X.iLo), rel = (X.iS - X.iLo) / rng, relF = (X.iF - X.iLo) / rng; X.rel = rel;
		if (rel < 0.6) X.lowT = tNow;
		// a break: the sound is cut for a moment and comes back
		X.lvlF += (lv - X.lvlF) * Math.min(1, dt / 0.06);
		if (X.brk < 0) { X.lvlLong += (lv - X.lvlLong) * Math.min(1, dt / 6); if (X.lvlF < X.lvlLong * 0.55 && X.lvlLong > 0.3 && X.iN > 4) X.brk = tNow; }
		else if (X.lvlF > X.lvlLong * 0.8) { if (tNow - X.brk >= 0.08 && S.mSections && punch() > 0.3) { audio.waves.shift(); audio.waves.push(tNow); if (N) flareNodes(Math.max(4, Math.floor(N / 12)), 0.9, 2); } X.brk = -1; }
		else if (tNow - X.brk > 2.5) { X.brk = -1; X.lvlLong = X.lvlF; }      // it did not come back: the song went quiet, that is not a break
		X.hush += ((X.brk >= 0 ? 1 : 0) - X.hush) * Math.min(1, dt / (X.brk >= 0 ? 0.05 : 0.3));
		// tempo: the beat suddenly twice as slow or twice as fast
		{ const q = audio.period / X.perRef, half = q > 1.7 && q < 2.4, dbl = q < 0.6 && q > 0.42;      // it has to hold for five seconds; the beat clock stumbles now and then
			if (half || dbl) { X.tc += dt; if (X.tc > 5) { X.tempoLbl = half ? 'half time' : 'double time'; X.tempoT = tNow; X.perRef = audio.period; X.tc = 0; } }
			else { X.tc = Math.max(0, X.tc - dt * 2); if (q > 0.8 && q < 1.25) X.perRef += (audio.period - X.perRef) * Math.min(1, dt / 10); else { X.to += dt; if (X.to > 12) { X.perRef = audio.period; X.to = 0; } } } }
		X.clk += dt; if (X.clk >= 0.1) { X.clk = Math.min(0.1, X.clk - 0.1); X.hp = (X.hp + 1) % 80; X.hist[X.hp * 4] = X.cen; X.hist[X.hp * 4 + 1] = X.high; X.hist[X.hp * 4 + 2] = X.bass; X.hist[X.hp * 4 + 3] = X.cenF;
			if (X.n++ === 0) for (let j = 0; j < 80; j++) { X.hist[j * 4] = X.cen; X.hist[j * 4 + 1] = X.high; X.hist[j * 4 + 2] = X.bass; X.hist[j * 4 + 3] = X.cenF; } }      // the first reading fills the memory, so nothing looks like a change
		const at = (n, c) => X.hist[((X.hp - n + 160) % 80) * 4 + c], mean = (n0, n1, c) => { let m = 0; for (let n = n0; n < n1; n++) m += at(n, c); return m / (n1 - n0); };
		const warm = X.n > 45, slope4 = (mean(0, 10, 0) - mean(30, 40, 0)) / 3, slope2 = (mean(0, 5, 0) - mean(15, 25, 0)) / 1.75, highRise = mean(0, 10, 1) - mean(30, 40, 1);
		// a sweep is a slide, not a jump: both halves of the last 0.8 s have to move the same way
		const d1 = at(0, 3) - at(4, 3), d2 = at(4, 3) - at(8, 3), d3 = at(8, 3) - at(12, 3), slide = d1 > 0.035 && d2 > 0.035 && d3 > 0.035 ? 1 : d1 < -0.035 && d2 < -0.035 && d3 < -0.035 ? -1 : 0;      // three stretches of 0.4 s in a row
		X.quiet = X.lvl < 0.06 ? X.quiet + dt : 0;
		const bassGone = X.bassLong > 0.45 && X.bass < X.bassLong - 0.22, sinceKick = tNow - X.lastKick;
		const score = cl(slope4 / 0.035) * 0.9 + cl(highRise / 0.08) * 0.6 + (bassGone ? 0.35 : 0) + cl((X.roll - 3) / 5) * 0.8;
		const m0 = mean(0, 10, 0), m1 = mean(10, 20, 0), m2 = mean(20, 30, 0);
		const rising = (m0 > m1 + 0.008 && m1 > m2 + 0.008) || X.roll > 3.5;      // it has to keep climbing second after second; one jump is not a build-up
		{ const on = warm && rising && score > 1.0; X.bs += ((on ? 1 : 0) - X.bs) * Math.min(1, dt / (on ? 1.4 : 0.6)); }      // slow to believe it, quick to let go                              // it has to hold for a moment to count
		let st = X.state;
		if (X.quiet > 1.5) st = 'silent';
		else if (st === 'drop' && (tNow - X.stT < 3.5 || (rel > 0.65 && tNow - X.stT < 20))) st = 'drop';
		else if (st === 'lift' && tNow - X.stT < 8 && rel > 0.6) st = 'lift';
		else if (X.bs > 0.6) st = 'build';
		else if (X.iN > 2 && rel < (st === 'calm' ? 0.5 : 0.4)) st = 'calm';
		else st = '';
		// A drop this song is known to have: from a moment before it is due, the first kick or the first step up in the
		// sound sets it off, so it lands on the beat instead of after it. If nothing comes, the ordinary listening still can.
		X.armed = false;
		if (S.mSections && X.mem.length && st !== 'drop' && st !== 'silent' && clockOk()) {
			const sT = songT(); let due = -1;
			for (let j = 0; j < X.mem.length; j++) { const m = X.mem[j]; if (m > X.memLast + 2 && sT >= m - 0.12 && sT <= m + 0.6) { due = m; break; } }
			if (due >= 0) {
				X.armed = true;
				if (stepNow > 0.05 || clockNow() - X.kickC < 0.05) { const from = X.state; dropNow(Math.max(X.build, X.held, from === 'calm' || from === 'build' ? 0.5 : 0.3)); st = 'drop'; X.got.push(Math.round(sT * 100) / 100); X.memLast = due; X.armed = false; }
			} else X.jumpN = 0;
		}
		if (st !== 'drop' && st !== 'silent' && S.mSections && tNow - X.dropEnd > 10) {
			// a drop: everything steps up at once, to near the most this song has shown
			if (X.iN > 5 && X.iF - X.iS > 0.08 && relF > 0.75) { const from = X.state; dropNow(Math.max(X.build, X.held, from === 'calm' || from === 'build' ? 0.5 : 0.25)); st = 'drop'; if (clockOk()) { let best = 0, bt = clockNow(); for (let n = 0; n < 70; n++) { const d = X.rb[ago(n) + 1] - X.rb[ago(n + 6) + 1]; if (d > best) { best = d; bt = X.rb[ago(n + 4)]; } } const at = bt - X.songT0; X.got.push(Math.round(at * 100) / 100); X.memLast = at; } }
			// a lift: it climbs to the top without a jump, the way a chorus comes in
			else if (st !== 'lift' && (X.known || X.iN > 40) && X.iHi - X.iLo > 0.12 && relF > 0.92 && tNow - X.lowT < 6 && X.iF - X.iS < 0.05) { st = 'lift'; X.hype = Math.max(X.hype, 0.55 * punch()); }
		}
		if ((X.state === 'drop' || X.state === 'lift') && st !== X.state) X.dropEnd = tNow;
		// chorus and verse: the song's high plateau and its middle one
		{ const was = X.hi, want = (X.known ? X.iN > 4 : X.iN > 30) && X.iHi - X.iLo > 0.12 && rel > (was ? 0.66 : 0.82); if (want !== was && tNow - X.hiT > 6) { X.hi = want; X.hiT = tNow; } if (X.hi) { X.chorus = true; X.hype = Math.max(X.hype, 0.4 * punch()); } }      // each lasts at least six seconds, so it does not flicker
		{ const sT = songT(); if (X.intro && (sT > 20 || audio.rate > 1.2 || st === 'drop')) X.intro = false; }
		if (st !== X.state) { if (X.state === 'build' || X.state === 'calm') { X.leftT = tNow; X.leftLen = tNow - X.stT; X.held = X.build; } X.state = st; X.stT = tNow; }
		X.build += ((st === 'build' ? 1 : 0) - X.build) * Math.min(1, dt / (st === 'build' ? 6 : 1.2));       // how far the build-up has come
		X.rest += ((st === 'calm' || st === 'silent' ? 1 : X.intro && st === '' ? 0.6 : 0) - X.rest) * Math.min(1, dt / 1.5);
		X.sw += ((warm && st !== 'silent' ? slide : 0) - X.sw) * Math.min(1, dt * 4);
		X.sweepY = -9 + 18 * cl((X.cen - 0.24) / 0.36);
		{
			const sT = songT(), outro = X.dur > 30 && sT > X.dur - 15 && sT < X.dur + 5;
			X.outroU = outro ? Math.max(0, Math.min(1, (sT - (X.dur - 15)) / 15)) : 0;
			let want = st === 'silent' ? '' : X.brk >= 0 && tNow - X.brk > 0.08 ? 'break' : st === 'build' ? 'build-up ' + '▮'.repeat(Math.max(1, Math.round(X.build * 8))) : st === 'drop' ? 'drop' : st === 'lift' ? 'lift'
				: outro ? 'outro' : X.intro ? 'intro' : st === 'calm' ? 'calm part' : Math.abs(X.sw) > 0.5 ? (X.sw > 0 ? 'sweep up' : 'sweep down') : X.hi ? 'chorus' : X.chorus ? 'verse' : '';
			// (a change to half or double tempo is worked out above but not shown: on the marked songs the beat clock got it wrong)
			X.label = want; if (!S.mSections) want = '';
			if (ui.section && (frameNo & 7) === 0 && ui.section.textContent !== want) ui.section.textContent = want;
		}
	}
	// The release: the bass and the kick are back. The longer the build-up, the bigger it is.
	function punch() { return Math.min(1, Math.max(0, (Math.max(audio.mood, Math.min(1, audio.rate / 2.5)) - 0.2) / 0.35)); }
	function dropNow(strength) {
		const X = audio.sec, pw = punch(); X.state = 'drop'; X.stT = tNow; X.dropAt = tNow; X.dropPow = pw; X.hype = Math.max(X.hype, 0.15 + 0.85 * pw); X.build = 0; X.bs = 0;
		audio.boom = (0.8 + 0.9 * strength) * (0.15 + 0.85 * pw); audio.dropCool = 6;
		if (pw > 0.3) { audio.jet = 1; audio.waves.shift(); audio.waves.push(tNow); }
		if (N) flareNodes(Math.max(3, Math.floor(N / 3 * (0.15 + 0.85 * pw))), 0.5 + 0.5 * pw, 1.3);      // in a soft song a few notes glow, in a hard one a third of them flare
	}
	// A thread lights up from a note that has just lit. It is a thin line along a gently bent path to a neighbour:
	// the light runs along it, the whole thread then glows faintly, sways a little and fades out slowly.
	// A thread that is glowing is never cut short: when all are in use, a new one simply is not started.
	function lightThread(i) {
		if (!S.mThreads) return; const list = nodeEdges[i]; if (!list || !list.length) return;
		const pic = !!(SHAPES[S.shape] && SHAPES[S.shape].img), cap = pic ? 4 : TH;      // over a picture only a few at a time
		let live = 0, th = null; for (const x of thr) { if (x.on) live++; else if (!th) th = x; }
		if (!th || live >= cap || tNow - lastThread < (pic ? 0.6 : 0.15)) return;
		const e = list[Math.floor(Math.random() * list.length)], j = edges[e][0] === i ? edges[e][1] : edges[e][0]; if (hidden[i] || hidden[j]) return;
		const rnd = () => Math.random() * 2 - 1, md = audio.on ? audio.mood : 0.4;
		lastThread = tNow; th.on = true; th.a = i; th.b = j; th.t0 = tNow; th.dur = 1.7 - 0.9 * md + Math.random() * 0.5; th.life = th.dur + 2 + 1.6 * (1 - md) + Math.random();
		th.bx = rnd(); th.by = rnd() * 0.8 + 0.3; th.bz = rnd(); th.wx = rnd(); th.wy = rnd(); th.wz = rnd(); anyThread = true;
	}
	function runThreads(t) {
		let any = false; const pic = !!(SHAPES[S.shape] && SHAPES[S.shape].img), str = (pic ? 0.4 : 1) * S.bright;
		for (let n = 0; n < TH; n++) {
			const th = thr[n], base = n * TK;
			if (!th.on) continue;
			const age = t - th.t0, head = age / th.dur;
			if (age > th.life || th.a >= N || th.b >= N) { th.on = false; for (let k = 0; k < TK; k++) { tcol[(base + k) * 4 + 3] = 0; tcolP[(base + k) * 4 + 3] = 0; } continue; }
			any = true;
			const out = age > th.dur ? (age - th.dur) / (th.life - th.dur) : 0, env = Math.min(1, age * 2.5) * (1 - out * out * (3 - 2 * out));      // eases in, eases all the way out
			const A = th.a * 3, B = th.b * 3, ax = cur[A], ay = cur[A + 1], az = cur[A + 2], bx = cur[B], by = cur[B + 1], bz = cur[B + 2];
			const len = Math.hypot(bx - ax, by - ay, bz - az), bend = Math.min(3.5, len * 0.24) * (1 + 0.18 * Math.sin(t * 0.7 + n * 1.7)), sway = Math.min(0.45, len * 0.03);
			const cx = (ax + bx) / 2 + th.bx * bend, cy = (ay + by) / 2 + th.by * bend, cz = (az + bz) / 2 + th.bz * bend;
			const ca = ncol[th.a], cb = ncol[th.b];
			for (let k = 0; k < TK; k++) {
				const u = k / (TK - 1), v = 1 - u, q = (base + k) * 3, c = (base + k) * 4, w = Math.sin(u * 6 - t * 1.1 + n) * sway * Math.sin(Math.PI * u);
				tpos[q] = v * v * ax + 2 * u * v * cx + u * u * bx + th.wx * w; tpos[q + 1] = v * v * ay + 2 * u * v * cy + u * u * by + th.wy * w; tpos[q + 2] = v * v * az + 2 * u * v * cz + u * u * bz + th.wz * w;
				const behind = head - u, front = behind <= 0 ? 0 : Math.min(1, behind * 10), trail = 0.3 + 0.7 * Math.exp(-Math.max(0, behind) * 3);      // brightest just behind the light, a faint glow further back
				const r = ca[0] * v + cb[0] * u, g = ca[1] * v + cb[1] * u, b = ca[2] * v + cb[2] * u;
				tcol[c] = r; tcol[c + 1] = g; tcol[c + 2] = b; tcol[c + 3] = front * trail * env * 0.34 * str * (0.85 + 0.15 * Math.sin(t * 2.3 + k * 0.5 + n));
				// the light itself: a small soft glow at the front, only while it is on its way, and not over a picture
				tcolP[c] = r + 0.3; tcolP[c + 1] = g + 0.3; tcolP[c + 2] = b + 0.3; tcolP[c + 3] = pic || behind < 0 || behind > 0.09 || head > 1.05 ? 0 : (1 - behind / 0.09) * 0.3 * env * str;
			}
		}
		anyThread = any;
	}
	// Light a handful of notes for a moment.
	function flareNodes(count, amp, rate) {
		for (let n = 0; n < count; n++) {
			let i = Math.floor(Math.random() * N);
			if (S.mPan && audio.stereo && Math.abs(audio.pan) > 0.2) for (let tries = 0; tries < 5; tries++) { project(cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2], pr); if ((pr.x - W / 2) * audio.pan > 0) break; i = Math.floor(Math.random() * N); }
			if (i >= N || hidden[i] || (focusGroup >= 0 && groupOf[i] !== focusGroup)) continue;
			pulseAt[i] = tNow; pulseAmp[i] = amp; pulseRate[i] = rate; lightThread(i);
		}
		pulsing = true;
	}
	// Each particle listens to one of eight slices of the sound: either its own random slice, or its project's.
	function setPhases() {
		// On a cover, each cell listens to the part of the sound that matches its colour: dark with the bass, then red, yellow,
		// green, blue and violet upwards, and bright white with the treble. So the picture lights up region by region.
		const im = SHAPES[S.shape] && SHAPES[S.shape].img, alb = im && im.album ? im.pts : null, M = alb ? Math.floor(alb.length / 5) : 0;
		for (let q2 = 0; q2 < P; q2++) {
			const i = slot[q2 * 2]; let ph = phase0[q2];
			if (alb && i >= 0 && q2 >= 2 * N) {
				const k = (((q2 - 2 * N) * 7919) % M) * 5, r = alb[k + 2] / 255, g = alb[k + 3] / 255, b = alb[k + 4] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), lum = (mx + mn) / 2; let sl;
				if (mx - mn < 0.18) sl = lum < 0.35 ? 0 : lum > 0.7 ? 7 : 4;
				else { const dl = mx - mn, h = mx === r ? ((g - b) / dl + 6) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4; sl = 1 + Math.min(5, Math.floor(h)); }
				ph = (sl + phase0[q2] * 0.999) / 8;
			} else if (S.mByProject && i >= 0) ph = ((groupOf[i] % 8) + phase0[q2] * 0.999) / 8;
			sz[q2 * 3 + 1] = ph;
		}
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.sz); gl.bufferData(gl.ARRAY_BUFFER, sz, gl.DYNAMIC_DRAW);
	}
	// A key was struck: the note belonging to it flares, always the same note for the same key.
	function onNote(m, power) {
		if (S.mNotes && N) { const i = noteNode[m]; if (i >= 0 && i < N && !hidden[i]) { pulseAt[i] = tNow; pulseAmp[i] = 0.45 + 0.5 * power; pulseRate[i] = 2.4; pulsing = true; lightThread(i); } }
		audio.drops.push({ x: (m / 60 - 0.5) * 15, y: (Math.random() - 0.5) * 14, t: tNow, a: 0.3 }); if (audio.drops.length > 9) audio.drops.shift();
	}
	// A hit was heard: 0 = kick (low), 1 = snare and the like (middle), 2 = hi-hat (high).
	function onHit(kind, power) {
		const amt = Math.min(2, S.musicAmt), md = audio.mood;
		if (kind < 2) audio.rate += 1 / 5;
		{ const X = audio.sec;
			if (kind > 0) X.roll += 1;
			else {
				X.lastKick = tNow; if (power > 0.5) X.kickC = clockNow();
			} }
		if (kind === 0 && power > 0.55) audio.jet = Math.max(audio.jet, Math.min(1, power)); else if (kind === 1) audio.snare = 1;
		if (kind === 0 && power > 0.5 && md > 0.22) { audio.waves.shift(); audio.waves.push(tNow); }
		if (kind === 0) {                      // the tempo: the usual time between kicks, and the beat clock snapped to this one
			const K = audio.kicks; K.push(tNow); if (K.length > 10) K.shift();
			const gaps = []; for (let j = 1; j < K.length; j++) { const g = K[j] - K[j - 1]; if (g > 0.26 && g < 1.3) gaps.push(g); }
			if (gaps.length >= 3) { gaps.sort((a, b) => a - b); audio.period += (gaps[gaps.length >> 1] - audio.period) * 0.35; }
			audio.clockB = Math.round(audio.clockB);
		}
		if (S.mNodes && N) flareNodes(Math.max(1, Math.round((kind === 0 ? 3 + Math.floor(N / 70) : 2) * (0.35 + 0.65 * md))), [0.95, 0.6, 0.35][kind] * Math.min(1.3, 0.5 + amt * 0.5) * (0.6 + 0.4 * md), [3.2, 5, 8][kind] * (0.45 + 0.55 * md));
		if (S.mLinks && kind === 0 && power > 0.75 && N) { const hubs = []; for (let i = 0; i < N; i++) if (!hidden[i] && nodes[i].deg >= 3) hubs.push(i); if (hubs.length) { const h = hubs[Math.floor(Math.random() * hubs.length)]; pulse(nodes[h].path); pulseAmp[h] = 0.8; } }
		// a drop falls on the cover: big for a kick, small for a hi-hat
		audio.drops.push({ x: (Math.random() - 0.5) * 15, y: (Math.random() - 0.5) * 15, t: tNow, a: [1, 0.55, 0.28][kind] }); if (audio.drops.length > 9) audio.drops.shift();
	}
	// Training. While it is on, every reading is kept together with what the view thought it heard and with the marks
	// the listener makes with the keys 1-5. It starts over when the song changes within the first half minute, and
	// saves by itself when the song ends.
	const TRAIN = ['calm', 'normal', 'build-up', 'drop', 'sweep'];
	function trainShow() { if (ui.train) ui.train.textContent = train ? '● training  ·  1 calm  2 normal  3 build-up  4 drop  5 sweep  ·  now: ' + (train.label || '–') + '  ·  L saves' : ''; if (chips.train) { chips.train.classList.toggle('is-on', !!train); chips.train.textContent = train ? 'training…  l' : 'train  l'; } }
	function trainStart() { train = { t0: performance.now(), frames: [], marks: [], seen: [], label: '', last: '', title: nowInfo ? nowInfo.title : '', artist: nowInfo ? nowInfo.artist || '' : '' }; trainShow(); }
	function trainStop() {
		const tr = train; train = null; trainShow(); if (!tr || tr.frames.length < 300) return;
		const head = JSON.stringify({ title: tr.title, artist: tr.artist, date: new Date().toISOString(), seconds: +((performance.now() - tr.t0) / 1000).toFixed(1), marks: tr.marks, seen: tr.seen });
		if (opts.onTraining) opts.onTraining(tr.title || 'unknown', head + '\n' + tr.frames.join('\n'));
	}
	function trainMark(n) { if (!train) return; train.label = TRAIN[n]; train.marks.push([+((performance.now() - train.t0) / 1000).toFixed(2), TRAIN[n]]); trainShow(); }
	function trainSong() {      // the track changed
		if (!train || !nowInfo || nowInfo.title === train.title) return;
		if (performance.now() - train.t0 < 30000) trainStart(); else trainStop();
	}
	function takeSpectrum(vals) {
		if (train) {
			const tt = ((performance.now() - train.t0) / 1000).toFixed(3), X = audio.sec, st = X.state || (Math.abs(X.sw) > 0.5 ? 'sweep' : '');
			let row = tt; for (let k = 0; k < 74 && k < vals.length; k++) row += ' ' + Math.round(vals[k]);
			train.frames.push(row); if (st !== train.last) { train.last = st; train.seen.push([+tt, st]); }
			if (train.frames.length > 66 * 600) trainStop();      // ten minutes is the most it keeps
		}
		const wide = vals.length >= 64; for (let k = 0; k < 64; k++) audio.raw[k] = (vals[wide ? k : k >> 1] || 0) / 255;
		if (vals.length >= 135) { for (let m = 0; m < 61; m++) audio.noteRaw[m] = vals[74 + m] / 255; audio.hasNotes = true; }
		if (vals.length >= 74) { for (let g = 0; g < 8; g++) audio.panT8[g] = (vals[64 + g] - 128) / 127; audio.LT = vals[72] / 255; audio.RT = vals[73] / 255; audio.stereo = true; }
	}
	function readAudio(dt) {
		if (!audio.on) return;
		if (audio.queue.length) { const due = performance.now() - S.musicDelay; let last = null; while (audio.queue.length && audio.queue[0][0] <= due) last = audio.queue.shift()[1]; if (last) takeSpectrum(last); }
		const R = audio.raw;
		if (audio.ext) { if (tNow - audio.fedAt > 1) R.fill(0); }
		else {
			audio.an.getByteFrequencyData(audio.buf); const hz = audio.ctx.sampleRate / audio.an.fftSize, B = audio.buf;
			for (let k = 0; k < 64; k++) {
				const flo = 40 * Math.pow(300, k / 64) / hz, fhi = 40 * Math.pow(300, (k + 1) / 64) / hz, lo = Math.floor(flo), hi = Math.floor(fhi);
				if (hi - lo < 2) { const c = (flo + fhi) / 2, i0 = Math.floor(c), fr = c - i0; R[k] = (B[i0] * (1 - fr) + B[Math.min(B.length - 1, i0 + 1)] * fr) / 255; }
				else { let a = 0; for (let j = lo; j < hi && j < B.length; j++) a += B[j]; R[k] = a / (hi - lo) / 255; }
			}
		}
		sections(dt);
		let top = 0; for (let k = 0; k < 64; k++) if (R[k] > top) top = R[k];
		audio.peak = Math.max(audio.peak * (1 - dt * 0.04), top * 1.12, 0.15);      // the ceiling sits a little above the loudest recent sound
		const G = audio.gmax; G.fill(0); let sum = 0;
		for (let k = 0; k < 64; k++) {
			const v = R[k];
			// A band is shown against its own average over the last seconds. A bass that just keeps going therefore settles
			// in the middle, and only what stands out reaches the top.
			audio.mean[k] += (v - audio.mean[k]) * Math.min(1, dt / 5);
			const base = 0.3 * audio.mean[k], d0 = (v - base) / Math.max(0.2, audio.peak - base), show = d0 <= 0 ? 0 : Math.min(1, d0);
			audio.fine[k] += (show - audio.fine[k]) * Math.min(1, dt * (show > audio.fine[k] ? 60 : 16)); sum += audio.fine[k];
			// how much louder the band is than a moment ago: that is a hit, whatever the level was before
			const rise = v - audio.fast[k]; audio.fast[k] += (v - audio.fast[k]) * Math.min(1, dt * 9);
			const on = rise > 0 ? rise / Math.max(0.1, audio.peak * 0.45) : 0; if (on > G[k >> 3]) G[k >> 3] = on;
		}
		{   // 0 = a calm song, 1 = a hard one. Slow to change, so a quiet bar in a hard song does not switch it over.
			let fl = 0; for (let g = 0; g < 8; g++) fl += G[g]; fl /= 8;
			audio.flux += (fl - audio.flux) * Math.min(1, dt / 5); audio.rate *= Math.exp(-dt / 5);
			const want = Math.min(1, Math.max(0, (audio.flux - 0.035) / 0.2)) * 0.55 + Math.min(1, audio.rate / 3.2) * 0.45;
			audio.mood += (want - audio.mood) * Math.min(1, dt / 3);
			if (ui.audioSrc && (frameNo & 63) === 0 && S.music) ui.audioSrc.textContent = (audio.src ? 'listening to ' + audio.src : 'starting…') + '  ·  ' + (audio.mood < 0.3 ? 'calm song' : audio.mood < 0.62 ? 'medium pace' : 'hard song');
		}
		const dec = Math.exp(-dt * (13 - 10 * S.musicSmooth) * (0.4 + 0.6 * audio.mood));          // in a calm song the light lingers
		for (let g = 0; g < 8; g++) audio.env8[g] = Math.max(audio.env8[g] * dec, Math.min(1, G[g] * 1.5));
		for (let k = 0; k < 32; k++) audio.spec[k] = (audio.fine[k * 2] + audio.fine[k * 2 + 1]) / 2;
		audio.level = sum / 64; let b2 = 0; for (let k = 0; k < 10; k++) b2 += audio.fine[k]; audio.bass = b2 / 10;
		let tr = 0; for (let k = 44; k < 64; k++) tr += audio.fine[k]; audio.tre = tr / 20;
		const h = [G[0], Math.max(G[3], G[4]), Math.max(G[6], G[7])], gap = [0.2, 0.15, 0.09], need = [0.4, 0.42, 0.45];
		for (let j = 0; j < 3; j++) {
			audio.cool3[j] -= dt;
			if (h[j] > need[j] && audio.cool3[j] <= 0) { audio.hit[j] = Math.min(1, h[j]); audio.cool3[j] = gap[j]; onHit(j, h[j]); }
			audio.hit[j] *= Math.exp(-dt * 6);
		}
		audio.beat = audio.hit[0];
		audio.jet *= Math.exp(-dt * 2.0); audio.snare *= Math.exp(-dt * 3.5); audio.boom *= Math.exp(-dt * 1.1);
		// A big moment: the sound is suddenly much fuller than it has been for a while (the drop after a build-up, the chorus).
		audio.long += (audio.level - audio.long) * Math.min(1, dt / 12); audio.dropCool -= dt;
		if (S.mDrop && audio.dropCool <= 0 && audio.sec.state === '' && audio.mood > 0.4 && audio.levelS > audio.long * 1.4 + 0.06 && audio.hit[0] > 0.5) {
			audio.dropCool = 9; audio.boom = 1; audio.jet = 1; audio.waves.shift(); audio.waves.push(tNow);
			if (N) flareNodes(Math.max(8, Math.floor(N / 4)), 1, 1.5);
		}
		// Which keys are being played. A key counts when its note stands out from its neighbours, is among the loudest notes
		// right now, and is not just the overtone of a stronger note an octave or a twelfth below.
		if (audio.hasNotes) {
			const NR = audio.noteRaw; let mx = 0; for (let m = 0; m < 61; m++) if (NR[m] > mx) mx = NR[m];
			const flo = Math.max(0.3, mx - 0.17);
			for (let m = 0; m < 61; m++) {
				const v = NR[m]; let act = v > flo && v >= (m > 0 ? NR[m - 1] : 0) && v >= (m < 60 ? NR[m + 1] : 0);
				if (act && m >= 12 && NR[m - 12] > v + 0.05 && NR[m - 12] > flo) act = false;
				if (act && m >= 19 && NR[m - 19] > v + 0.05 && NR[m - 19] > flo) act = false;
				const tgt = act ? Math.min(1, 0.45 + (v - flo) / 0.17 * 0.55) : 0, was = audio.noteOn[m];
				audio.noteOn[m] += (tgt - was) * Math.min(1, dt * (tgt > was ? 30 : 5));
				if (act && !audio.noteAct[m] && tNow - audio.noteT[m] > 0.12) { audio.noteT[m] = tNow; onNote(m, tgt); }
				audio.noteAct[m] = act ? 1 : 0;
			}
		}
		// where the sound sits between left and right: per slice, and as a whole (weighted by how loud each slice is)
		{ const pk = Math.min(1, dt * 14); let w = 0, sm = 0;
			for (let g = 0; g < 8; g++) { audio.pan8[g] += ((audio.stereo ? audio.panT8[g] : 0) - audio.pan8[g]) * pk; let lg = 0; for (let k = 0; k < 8; k++) lg += audio.fine[g * 8 + k]; w += lg; sm += lg * audio.pan8[g]; }
			audio.pan += ((w > 0.05 ? sm / w : 0) - audio.pan) * pk; audio.L += (audio.LT - audio.L) * pk; audio.R += (audio.RT - audio.R) * pk; }
		if (ui.panDot) ui.panDot.style.left = (50 + Math.max(-1, Math.min(1, audio.pan * 1.6)) * 48) + '%';
		if (ui.meter) ui.meter.style.width = Math.round(audio.level * 100) + '%';
	}

	// ---------- shape and tone of the day ----------
	// what "shape and tone of the day" is doing right now, in words
	function dayPlan() {
		const d = new Date(), h = d.getHours(), per = h >= 22 || h < 5 ? 0 : h < 10 ? 1 : h < 17 ? 2 : 3;
		const pick = [['Jellyfish', 'Black hole', 'Galaxy', 'Nautilus', 'Comet'], ['Flower', 'Tree', 'Mountain', 'Ocean'], ['Clusters', 'Sphere', 'Atom', 'Solar system', 'Brain'], ['Fire', 'Saturn', 'Vortex', 'Fireworks']][per];
		const day = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
		return { per, name: pick[day % pick.length], when: ['night', 'morning', 'day', 'evening'][per], tone: ['cool tone', 'light tone', 'neutral tone', 'warm tone'][per], rgb: [[0.82, 0.9, 1.12], [1.1, 0.97, 0.9], [1, 1, 1], [1.12, 0.92, 0.84]][per] };
	}
	function describeDaily() {
		if (!ui.dailyInfo) return; const pl = dayPlan();
		ui.dailyInfo.textContent = S.daily ? pl.when + '  ·  ' + pl.name + '  ·  ' + pl.tone : ''; ui.dailyInfo.style.display = S.daily ? '' : 'none';      // one short line, and only while it is on
	}
	function applyDaily() {
		if (!S.daily) { describeDaily(); if (tone[0] !== 1 || tone[1] !== 1 || tone[2] !== 1) { tone = [1, 1, 1]; recolor(); } return; }
		const pl = dayPlan(), idx = SHAPES.findIndex(sh => sh.name === pl.name), key = new Date().toDateString() + '/' + pl.per;
		tone = pl.rgb; describeDaily();
		// Only when a new part of the day begins. A shape you pick yourself stays until then.
		if (key !== S.dailyKey) { S.dailyKey = key; if (idx >= 0 && idx !== S.shape) { set({ shape: idx }); return; } if (opts.onSettings) opts.onSettings(Object.assign({}, S)); }
		recolor();
	}

	// ---------- record a loop ----------
	function record() {
		if (rec) { rec.stop(); return; }
		if (!canvas.captureStream || !window.MediaRecorder) return;
		const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)); if (!mime) return;
		const chunks = []; rec = new MediaRecorder(canvas.captureStream(60), { mimeType: mime, videoBitsPerSecond: 16e6 });
		rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
		rec.onstop = () => {
			const blob = new Blob(chunks, { type: 'video/webm' }); rec = null; syncUi();
			if (opts.onRecording) opts.onRecording(blob);
			else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'abyss.webm'; a.click(); }
		};
		rec.start(); recEnd = tNow + S.recSeconds; syncUi();
	}

	// ---------- guided tour, flown like a ship ----------
	// The point the camera looks at is the ship. It flies a curved course to the next note, the camera hangs just behind it
	// and turns to face the way it is going, star streaks rush past, and on arrival it circles the note for a moment.
	function tourLeg(t) {
		const curI = tour.to; let options = curI >= 0 ? adj[curI].filter(j => !hidden[j] && !tourSeen.includes(j)) : [];
		if (!options.length) for (let i = 0; i < N; i++) if (!hidden[i] && nodes[i].deg > 0 && !tourSeen.includes(i)) options.push(i);
		if (!options.length) { tourSeen = []; return; }
		const j = options[Math.floor(Math.random() * options.length)];
		tourSeen.push(j); if (tourSeen.length > 40) tourSeen.shift();
		tour.to = j; tour.t0 = t; tour.from = [cam.c[0], cam.c[1], cam.c[2]]; tour.seen++;
		const far = Math.hypot(cur[j * 3] - cam.c[0], cur[j * 3 + 1] - cam.c[1], cur[j * 3 + 2] - cam.c[2]), pace = S.tourPace || 1;
		tour.fly = Math.max(6, Math.min(13, 4 + far * 0.6)) / pace; tour.stay = 4.5 / pace;      // long legs take longer, so the speed stays even
		if (ui.cockName) { ui.cockName.textContent = nodes[j].name; ui.cockName.style.color = hex(ncol[j].map(v => v * 0.6 + 0.4)); }
	}
	function tourFrame(t, dt, real) {
		if (tour.to < 0 || tour.to >= N || t - tour.t0 > tour.fly + tour.stay) tourLeg(t);
		if (tour.to < 0) return;
		const FLY = tour.fly, leg = t - tour.t0, f = tour.to * 3, tx = cur[f] * pulseK, ty = cur[f + 1] * pulseK, tz = cur[f + 2] * pulseK, old = [cam.c[0], cam.c[1], cam.c[2]];
		// Where the ship is meant to be: a long eased glide on a slight arc. The ship follows that point with some weight of
		// its own, the camera turns after the ship's actual motion, and the distance to it changes slowly. Nothing is set
		// directly, so there are no sudden starts, stops or turns.
		const u = Math.min(1, leg / FLY), e = u * u * u * (u * (u * 6 - 15) + 10);
		const dx0 = tx - tour.from[0], dy0 = ty - tour.from[1], dz0 = tz - tour.from[2], span = Math.hypot(dx0, dy0, dz0) + 0.001, arc = Math.sin(Math.PI * e) * Math.min(2.2, span * 0.12);
		const gx = tour.from[0] + dx0 * e - dz0 / span * arc, gy = tour.from[1] + dy0 * e + arc * 0.5, gz = tour.from[2] + dz0 * e + dx0 / span * arc;
		const fol = Math.min(1, dt * 1.3); cam.c[0] += (gx - cam.c[0]) * fol; cam.c[1] += (gy - cam.c[1]) * fol; cam.c[2] += (gz - cam.c[2]) * fol;
		const inv = 1 / Math.max(0.001, dt), vk = Math.min(1, dt * 1.1);
		tour.vel[0] += ((cam.c[0] - old[0]) * inv - tour.vel[0]) * vk; tour.vel[1] += ((cam.c[1] - old[1]) * inv - tour.vel[1]) * vk; tour.vel[2] += ((cam.c[2] - old[2]) * inv - tour.vel[2]) * vk;
		const sp = Math.hypot(tour.vel[0], tour.vel[1], tour.vel[2]), moving = Math.min(1, sp / 1.3); tour.speed = sp;
		if (sp > 0.12) {
			const dk = Math.min(1, dt * 1.2), d0 = tour.dir; d0[0] += (tour.vel[0] / sp - d0[0]) * dk; d0[1] += (tour.vel[1] / sp - d0[1]) * dk; d0[2] += (tour.vel[2] / sp - d0[2]) * dk;
			const dl = Math.hypot(d0[0], d0[1], d0[2]) || 1; d0[0] /= dl; d0[1] /= dl; d0[2] /= dl;
			let dyaw = Math.atan2(-d0[0], d0[2]) - cam.yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
			cam.yaw += dyaw * Math.min(1, dt * 0.8) * moving; cam.pitch += (Math.max(-1, Math.min(1, Math.asin(d0[1]) * 0.8)) - cam.pitch) * Math.min(1, dt * 0.7) * moving;
		}
		cam.yaw += real * 0.09 * (1 - moving);                                       // once there, it drifts slowly around the note
		cam.pitch += (0.2 - cam.pitch) * Math.min(1, dt * 0.25) * (1 - moving);
		cam.dist += (3.6 + 2.4 * moving - cam.dist) * Math.min(1, dt * 0.5);
		// star streaks: specks of dust around the ship that stretch with its speed and are re-seeded ahead when they fall behind
		const d = tour.dir, len = Math.min(3.2, tour.speed * 0.22), al = Math.min(0.5, tour.speed * 0.06);
		for (let i = 0; i < STREAKS; i++) {
			const q = i * 3; let rx = spos[q] - cam.c[0], ry = spos[q + 1] - cam.c[1], rz = spos[q + 2] - cam.c[2];
			const along = rx * d[0] + ry * d[1] + rz * d[2];
			if (along < -7 || along > 26 || rx * rx + ry * ry + rz * rz > 900) {
				const a = Math.random() * TAU, r = 1.2 + Math.random() * 9, fw = 8 + Math.random() * 16, ux = -d[2], uz = d[0], ul = Math.hypot(ux, uz) || 1;
				const px = ux / ul, pz = uz / ul, qx = d[1] * pz, qy = d[2] * px - d[0] * pz, qz = -d[1] * px;     // two directions across the course
				spos[q] = cam.c[0] + d[0] * fw + (px * Math.cos(a) + qx * Math.sin(a)) * r; spos[q + 1] = cam.c[1] + d[1] * fw + qy * Math.sin(a) * r; spos[q + 2] = cam.c[2] + d[2] * fw + (pz * Math.cos(a) + qz * Math.sin(a)) * r;
			}
			const l = i * 6, c = i * 8;
			slin[l] = spos[q]; slin[l + 1] = spos[q + 1]; slin[l + 2] = spos[q + 2]; slin[l + 3] = spos[q] - d[0] * len; slin[l + 4] = spos[q + 1] - d[1] * len; slin[l + 5] = spos[q + 2] - d[2] * len;
			scol[c] = 0.75; scol[c + 1] = 0.88; scol[c + 2] = 1; scol[c + 3] = al; scol[c + 4] = 0.75; scol[c + 5] = 0.88; scol[c + 6] = 1; scol[c + 7] = 0;
		}
		if (ui.cockData && (frameNo & 7) === 0) {
			const dist = Math.hypot(tx - cam.c[0], ty - cam.c[1], tz - cam.c[2]);
			ui.cockData.textContent = nodes[tour.to].group + '   ·   ' + (leg < FLY ? 'distance ' + dist.toFixed(1) + '   ·   speed ' + tour.speed.toFixed(1) : 'arrived   ·   ' + nodes[tour.to].deg + ' links') + '   ·   stop ' + tour.seen;
		}
	}

	function resizeSprites() {
		const im0 = SHAPES[S.shape] && SHAPES[S.shape].img, pic = !!im0, alb = !!(im0 && im0.album), sh0 = SHAPES[S.shape] || {}, km = [S.starSize * (pic ? 0.5 : sh0.starScale || 1), 1, S.dustSize * (pic ? 1.5 : sh0.dustScale || 1), 1];
		for (let p = 0; p < P; p++) szT[p] = alb && kind[p] === 2 ? (p - 2 * N < im0.pts.length / 5 ? 0.46 : 0.2) * S.dustSize : baseSize[p] * km[kind[p]];
		if (snapNext) { for (let p = 0; p < P; p++) sz[p * 3] = szT[p]; gl.bindBuffer(gl.ARRAY_BUFFER, buf.sz); gl.bufferData(gl.ARRAY_BUFFER, sz, gl.DYNAMIC_DRAW); } else if (fadeUntil < tNow + 1.5) fadeUntil = tNow + 1.5;
	}

	// ---------- HUD ----------
	const hex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
	let shapeEl, chips = {}, swatches = [];
	function buildHud(d) {
		clear(hud); swatches = [];
		const now = Date.now(), week = nodes.filter(n => now - n.mtime < 7 * 864e5).length;
		const top = el('abyss-top', hud);
		el('abyss-title', top, 'ABYSS');
		el('abyss-sub', top, (d.vault || 'vault') + ' · ' + new Date().toISOString().slice(0, 10));
		const stats = el('abyss-stats', hud);
		[['notes', N], ['links', edges.length], ['projects', groups.length], ['changed 7 d', week]].forEach(([k, v]) => { const s = el('abyss-stat', stats); el('abyss-num', s, String(v)); el('abyss-key', s, k); });
		const list = el('abyss-groups', hud);
		groups.forEach((g, gi) => {
			const row = el('abyss-group', list);
			swatches.push(el('abyss-sw', row)); el('abyss-gname', row, g.name); el('abyss-gcount', row, String(g.ids.length));
			row.addEventListener('click', () => { focusGroup = focusGroup === gi ? -1 : gi; list.querySelectorAll('.abyss-group').forEach((r, ri) => r.classList.toggle('is-on', ri === focusGroup)); recolor(); });
		});
		const days = new Array(30).fill(0);
		nodes.forEach(n => { const dd = Math.floor((now - n.mtime) / 864e5); if (dd >= 0 && dd < 30) days[29 - dd]++; });
		const mx = Math.max(1, ...days), act = el('abyss-act', hud);
		el('abyss-key', act, 'changed notes · 30 days');
		const bars = el('abyss-bars', act);
		days.forEach(v => { const b = el('abyss-bar', bars); b.style.height = Math.max(2, v / mx * 34) + 'px'; if (!v) b.classList.add('is-zero'); });
		// search
		const sbox = el('abyss-search', hud), sin = el('abyss-search-in', sbox, null, 'input'); ui.searchCount = el('abyss-search-n', sbox);
		sin.type = 'text'; sin.placeholder = 'search note or #tag   /'; sin.value = query; sin.spellcheck = false; ui.search = sin;
		const showCount = () => { ui.searchCount.textContent = matchSet ? matchSet.size + ' hits' : ''; };
		sin.addEventListener('input', () => { query = sin.value; updateMatch(); recolor(); showCount(); });
		sin.addEventListener('keydown', e => {
			if (e.key === 'Escape') { query = sin.value = ''; updateMatch(); recolor(); showCount(); root.focus({ preventScroll: true }); }
			else if (e.key === 'Enter' && matchSet && matchSet.size) { let best = -1; matchSet.forEach(i => { if (best < 0 || nodes[i].deg > nodes[best].deg) best = i; }); cam.follow = best; cam.free = true; recentre = false; if (cam.dist > 13) cam.dist = 13; root.focus({ preventScroll: true }); }
			e.stopPropagation();
		});
		showCount();
		// time travel
		const tl = el('abyss-time', hud), play = el('abyss-chip', tl, 'play', 'button'); ui.timeRange = el('abyss-slider', tl, null, 'input'); ui.timeLabel = el('abyss-time-label', tl);
		ui.timeRange.type = 'range'; ui.timeRange.min = 0; ui.timeRange.max = 1000; ui.timeRange.step = 1; ui.timeRange.value = Math.round(timeCut * 1000);
		ui.timeRange.addEventListener('input', () => { timePlay = false; timeCut = ui.timeRange.value / 1000; if (computeHidden()) recolor(); });
		play.addEventListener('click', () => { timeCut = 0; timePlay = true; computeHidden(true); recolor(); syncUi(); play.blur(); root.focus({ preventScroll: true }); });
		computeHidden(true);
		ui.timeBig = el('abyss-time-big', hud);
		{ const pb = el('abyss-pan', hud); el('abyss-pan-l', pb, 'V'); el('abyss-pan-r', pb, 'H'); ui.panDot = el('abyss-pan-dot', el('abyss-pan-track', pb)); }
		ui.section = el('abyss-section', hud); ui.train = el('abyss-train', hud); ui.lyric = el('abyss-lyric', hud); if (lyrShown) { ui.lyric.textContent = lyrShown; ui.lyric.classList.add('is-on'); }
		ui.now = el('abyss-now', hud); if (nowInfo) ui.now.textContent = '♪ ' + nowInfo.title + (nowInfo.artist ? ' · ' + nowInfo.artist : '');
		clear(hint);
		shapeEl = el('abyss-shape', hint);
		const row = el('abyss-chips', hint);
		const chip = (key, text, fn) => { const c = el('abyss-chip', row, text, 'button'); c.addEventListener('click', e => { fn(); e.currentTarget.blur(); root.focus({ preventScroll: true }); }); chips[key] = c; };
		chip('panel', 'customize  c', () => set({ panel: !S.panel }));
		chip('shuffle', 'shuffle  s', () => set({ shuffle: !S.shuffle }));
		chip('show', 'present  v', () => setShow(true));
		chip('tour', 'flight  f', () => set({ tour: !S.tour }));
		chip('music', 'music  m', () => set({ music: !S.music }));
		chip('timeline', 'time travel  t', () => set({ timeline: !S.timeline }));
		chip('rec', 'record  r', () => record());
		chip('still', 'still  x', () => set({ still: !S.still }));
		chip('home', 'reset camera  h', resetCam);
		chip('train', 'train  l', () => (train ? trainStop() : trainStart())); trainShow();
		ui.fps = el('abyss-fps', hint);
		el('abyss-keys', hint, 'drag pan · right-drag rotate · scroll zoom · click fly to note · click again open · h home · space next shape · a animation');
		syncUi();
	}
	function buildLabels() {
		clear(labelLayer); labels = groups.map(g => el('abyss-label', labelLayer, g.name + '  ' + g.ids.length));
		names = []; for (let i = 0; i < 26; i++) names.push({ el: el('abyss-name', labelLayer), id: -1 });
	}
	function syncUi() {
		if (shapeEl) shapeEl.textContent = (S.shape + 1) + '/' + SHAPES.length + '  ' + SHAPES[S.shape].name + '  ·  ' + ANIMS[S.anim];
		root.classList.toggle('no-stats', !S.stats); root.classList.toggle('no-list', !S.list); root.classList.toggle('no-act', !S.activity);
		root.classList.toggle('has-panel', !!S.panel); root.classList.toggle('is-show', show);
		if (chips.panel) chips.panel.classList.toggle('is-on', !!S.panel);
		if (chips.shuffle) chips.shuffle.classList.toggle('is-on', !!S.shuffle);
		if (chips.still) chips.still.classList.toggle('is-on', !!S.still);
		if (chips.tour) chips.tour.classList.toggle('is-on', !!S.tour);
		if (chips.music) chips.music.classList.toggle('is-on', !!S.music);
		if (chips.timeline) chips.timeline.classList.toggle('is-on', !!S.timeline);
		if (chips.rec) { chips.rec.classList.toggle('is-on', !!rec); chips.rec.textContent = rec ? 'recording…  r' : 'record  r'; }
		root.classList.toggle('has-time', !!S.timeline); root.classList.toggle('is-playing-time', timePlay); root.classList.toggle('has-tour', !!S.tour); root.classList.toggle('has-now', !!(S.music || S.album));
		if (ui.audioSrc) ui.audioSrc.textContent = S.music ? (audio.src ? 'listening to ' + audio.src : 'starting…') : 'off';
		controls.forEach(f => f());
	}

	// ---------- settings panel ----------
	let controls = [];
	function buildPanel() {
		clear(panel); controls = [];
		const section = name => { const s = el('abyss-sec', panel); el('abyss-sec-title', s, name); return s; };
		const choice = (parent, key, items, cls) => {
			const box = el('abyss-choice ' + (cls || ''), parent);
			const btns = items.map(([val, text]) => { const b = el('abyss-opt', box, text, 'button'); b.addEventListener('click', () => { set({ [key]: val }); b.blur(); }); return [val, b]; });
			controls.push(() => btns.forEach(([v, b]) => b.classList.toggle('is-on', S[key] === v)));
		};
		const slider = (parent, key, text, min, max, stepV, fmt) => {
			const row = el('abyss-row', parent); el('abyss-row-name', row, text); const val = el('abyss-row-val', row);
			const inp = el('abyss-slider', row, null, 'input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = stepV;
			inp.addEventListener('input', () => set({ [key]: +inp.value }, true));
			inp.addEventListener('change', () => set({ [key]: +inp.value }));
			controls.push(() => { if (document.activeElement !== inp) inp.value = S[key]; val.textContent = fmt ? fmt(S[key]) : Math.round(S[key] * 100) + ' %'; });
		};
		const toggle = (parent, key, text, hint) => {
			const b = el('abyss-toggle', parent, text, 'button'); if (hint) b.title = hint; b.addEventListener('click', () => { set({ [key]: !S[key] }); b.blur(); });
			controls.push(() => b.classList.toggle('is-on', !!S[key]));
		};
		const head = el('abyss-panel-head', panel); el('abyss-panel-title', head, 'CUSTOMIZE');
		const x = el('abyss-x', head, 'close', 'button'); x.addEventListener('click', () => set({ panel: false }));

		let s = section('Shape'); choice(s, 'shape', SHAPES.map((sh, i) => [i, sh.name]), 'is-grid');
		el('abyss-sec-title abyss-sub-title', s, 'Shape change');
		choice(s, 'trans', [['stream', 'Stream'], ['wave', 'Wave'], ['exhale', 'Exhale'], ['random', 'Random'], ['instant', 'Instant']]);
		slider(s, 'transTime', 'Change time', 2, 20, 0.5, v => v + ' s');
		s = section('Animation'); choice(s, 'anim', ANIMS.map((a, i) => [i, a]), 'is-grid');
		s = section('Your images');
		const pick = el('abyss-file', s, null, 'input'); pick.type = 'file'; pick.accept = 'image/*';
		pick.addEventListener('change', () => { addImageFile(pick.files && pick.files[0]); pick.value = ''; });
		const addB = el('abyss-toggle', s, 'Add image…', 'button'); addB.addEventListener('click', () => pick.click());
		(S.images || []).forEach((im, k) => { const row = el('abyss-img-row', s); el('abyss-img-name', row, im.name); const rm = el('abyss-x', row, 'remove', 'button'); rm.addEventListener('click', () => removeImage(k)); });
		toggle(s, 'imgColor', 'Image colours', 'Use the image\'s own colours');
		const trow = el('abyss-text-row', s), tin = el('abyss-text-in', trow, null, 'input'), tbtn = el('abyss-x', trow, 'make shape', 'button');
		tin.type = 'text'; tin.placeholder = 'type a word'; tin.maxLength = 24; tin.spellcheck = false;
		const mk = () => { addText(tin.value); tin.value = ''; };
		tbtn.addEventListener('click', mk); tin.addEventListener('keydown', e => { if (e.key === 'Enter') mk(); e.stopPropagation(); });
		s = section('Music');
		toggle(s, 'music', 'React to sound', 'React to the computer\'s sound');
		el('abyss-row-name abyss-pad', s, 'Listen to');
		const sel = el('abyss-select', s, null, 'select'); ui.audioSel = sel;
		const fill = () => { clear(sel); [['', 'Default output']].concat((audioDevices || []).map(n => [n, n.replace(' (SteelSeries Sonar Virtual Audio Device)', '')])).forEach(([v, t2]) => { const o = el('', sel, t2, 'option'); o.value = v; }); sel.value = S.audioDevice || ''; if (sel.value !== (S.audioDevice || '')) { const o = el('', sel, S.audioDevice, 'option'); o.value = S.audioDevice; sel.value = S.audioDevice; } };
		fill(); sel.addEventListener('change', () => { set({ audioDevice: sel.value }); sel.blur(); });
		if (!audioDevices && opts.listAudio) opts.listAudio(list => { audioDevices = list || []; if (ui.audioSel === sel) fill(); });
		const arow = el('abyss-audio', s); ui.audioSrc = el('abyss-audio-src', arow); ui.meter = el('abyss-meter-fill', el('abyss-meter', arow));
		el('abyss-row-name abyss-pad', s, 'Reactions');
		toggle(s, 'mGlow', 'Glow on hits', 'Glow: dust and notes light up on the hits'); toggle(s, 'mByProject', 'Projects by pitch', 'Each project listens to its own pitch range');
		toggle(s, 'mNodes', 'Notes flare', 'Notes flare on the beats'); toggle(s, 'mThreads', 'Threads', 'A thread lights from the note that flares'); toggle(s, 'mNotes', 'Pitch lights notes', 'Pitches light notes (same pitch, same note)'); toggle(s, 'mLinks', 'Link wave', 'A wave along the links on heavy hits');
		toggle(s, 'mPulse', 'Pulse', 'The shape pulses with the kick'); toggle(s, 'mShimmer', 'Shimmer', 'The dust shivers on the hi-hat'); toggle(s, 'mFlash', 'Flash', 'Flash on the kick');
		toggle(s, 'mPan', 'Stereo', 'Left and right: the side the sound is on shines brighter'); toggle(s, 'mTint', 'Colour by pitch', 'Colour follows pitch (bass red, treble blue)');
		toggle(s, 'mWave', 'Pressure wave', 'A pressure wave through the shape on every kick'); toggle(s, 'mBristle', 'Dust rises', 'The dust rises with its pitch range'); toggle(s, 'mFlow', 'Dust flow', 'The dust flows, faster when there is more sound');
		toggle(s, 'mHaze', 'Cloud pulse', 'The clouds around the notes pulse'); toggle(s, 'mTrails', 'Trails', 'Light trails behind what moves'); toggle(s, 'mDrop', 'Big moments', 'Big moments: when the song hits'); toggle(s, 'mBreath', 'Camera breathes', 'The camera breathes with the sound');
		toggle(s, 'mSections', 'Song parts', 'Follow the song\'s parts: build-up, sweep, drop, calm part');
		toggle(s, 'mSway', 'Sway', 'Sways gently to and fro instead of spinning');
		toggle(s, 'mSize', 'Stars grow', 'The stars grow on the beats'); toggle(s, 'mZoom', 'Camera kick', 'The camera leans in on the kick'); toggle(s, 'mSpin', 'Spin with sound', 'Spins faster when there is more sound');
		slider(s, 'musicAmt', 'Strength', 0, 3, 0.05); slider(s, 'musicSmooth', 'Smoothness', 0, 1, 0.05);
		slider(s, 'musicDelay', 'Picture delay', 0, 400, 10, v => v + ' ms');
		toggle(s, 'album', 'Album cover', 'The album cover becomes a shape');
		el('abyss-row-name abyss-pad', s, 'In the album view');
		toggle(s, 'aParts', 'Song parts', 'Calm parts hold the picture still, a build-up lifts points off it, a drop throws it apart, the outro runs down like sand');
		toggle(s, 'aPalette', 'Cover colours', 'The glow, the stars behind and the text take the colours of the cover');
		toggle(s, 'aDraw', 'Draw with song', 'The picture starts as a sketch and fills in as the song plays');
		toggle(s, 'aHistory', 'Recent covers', 'The covers played before this one stay in a column beside it');
		toggle(s, 'aRelief', 'Depth', 'Bright parts stand out and the camera nods slowly, so the cover is an object');
		toggle(s, 'aLyrics', 'Lyrics', 'Shows the line being sung. Sends the title and artist to lrclib.net to find the words');
		s = section('Modes');
		toggle(s, 'shuffle', 'Shuffle', 'Shuffle: change shape by itself'); toggle(s, 'shuffleAnim', 'Shuffle animations', 'Shuffle also changes animation');
		slider(s, 'shuffleEvery', 'Shuffle every', 5, 120, 1, v => v + ' s');
		const sb = el('abyss-toggle', s, 'Presentation mode', 'button'); sb.addEventListener('click', () => setShow(true));
		toggle(s, 'tour', 'Flight', 'Flight: fly from note to note'); slider(s, 'tourPace', 'Flight pace', 0.4, 2, 0.05, v => v.toFixed(2) + '×'); toggle(s, 'timeline', 'Time travel', 'Time travel: show the timeline');
		const pb = el('abyss-toggle', s, 'Test pulse', 'button'); pb.addEventListener('click', () => { if (N) pulse(nodes[Math.floor(Math.random() * N)].path); pb.blur(); });
		toggle(s, 'daily', 'Shape of the day', 'Picks a shape and a colour tone by the time of day'); ui.dailyInfo = el('abyss-note', s); describeDaily();
		slider(s, 'recSeconds', 'Record length', 3, 60, 1, v => v + ' s');
		s = section('Particles');
		slider(s, 'dust', 'Dust', 0, 3, 0.05); slider(s, 'dustSize', 'Dust size', 0.3, 3, 0.05); slider(s, 'starSize', 'Star size', 0.3, 3, 0.05);
		slider(s, 'glow', 'Glow around notes', 0, 4, 0.05); slider(s, 'links', 'Links', 0, 5, 0.05); slider(s, 'twinkle', 'Twinkle', 0, 1, 0.05);
		slider(s, 'bg', 'Background stars', 0, 3, 0.05); slider(s, 'bright', 'Brightness', 0.2, 2.5, 0.05);
		el('abyss-row-name abyss-pad', s, 'Particle rate');
		choice(s, 'fpsCap', [[30, '30'], [60, '60'], [90, '90'], [0, 'Screen\'s']]);
		toggle(s, 'saveBg', 'Idle in background', 'Idle when another window is in use');
		s = section('Colour');
		choice(s, 'color', [['project', 'Project'], ['age', 'Age'], ['links', 'Links'], ['single', 'Single colour']]);
		slider(s, 'sat', 'Saturation', 0, 1.6, 0.05); slider(s, 'hue', 'Hue (single colour)', 0, 359, 1, v => Math.round(v) + '°');
		s = section('Motion');
		choice(s, 'drag', [['pan', 'Left-drag pans'], ['rotate', 'Left-drag rotates']]);
		slider(s, 'idle', 'Rest before spin', 0, 60, 1, v => v + ' s');
		toggle(s, 'still', 'Stand still', 'Stand still: nothing moves, spins or changes shape by itself');
		slider(s, 'speed', 'Speed', 0, 2, 0.01, v => v === 0 ? 'off' : v.toFixed(2) + '×');
		slider(s, 'shapeMove', 'Shape motion', 0, 2, 0.01, v => v === 0 ? 'off' : v.toFixed(2) + '×');
		slider(s, 'spin', 'Rotation', -4, 4, 0.05, v => v === 0 ? 'off' : v.toFixed(2) + '×'); slider(s, 'morph', 'Responsiveness', 0.25, 3, 0.05, v => v.toFixed(2) + '×');
		s = section('Panels');
		toggle(s, 'stats', 'Numbers'); toggle(s, 'list', 'Project list'); toggle(s, 'activity', 'Activity'); toggle(s, 'labels', 'Project names', 'Project names at the clusters'); toggle(s, 'names', 'Note names', 'Note names when zoomed in');
		s = section('');
		const rs = el('abyss-toggle', s, 'Reset everything', 'button'); rs.addEventListener('click', () => set(Object.assign({}, ABYSS_DEFAULTS, { panel: true, images: S.images })));
	}

	// Change settings. `live` = while dragging a slider: apply cheap things now, save and rebuild on release.
	function set(patch, live) {
		const before = Object.assign({}, S); Object.assign(S, patch);
		const ch = k => S[k] !== before[k];
		if (ch('shape') && SHAPES[S.shape]) S.shapeName = SHAPES[S.shape].name;
		if (ch('shape') || ch('anim')) { lastSwitch = tNow; if (ch('shape')) { cam.free = false; cam.follow = -1; recentre = true; const ti = TRANS.indexOf(S.trans); transType = S.trans === 'random' ? 1 + Math.floor(Math.random() * 3) : ti < 0 ? 1 : ti; transT0 = tNow; from.set(cur); } if (show) flashCaption(); }
		if (ch('starSize') || ch('dustSize')) resizeSprites();
		if (ch('mByProject') || ch('shape')) setPhases();
		if (ch('music') || (ch('audioDevice') && S.music)) { if (S.music) startAudio(); else stopAudio(); }
		if (ch('album')) { if (!S.album) albumIm = null; syncShapes(); buildPanel(); if (opts.onAlbum) opts.onAlbum(S.album); }
		if (ch('daily')) { if (S.daily) S.dailyKey = ''; applyDaily(); }
		if (ch('timeline') && !S.timeline) { timePlay = false; timeCut = 1; if (computeHidden(true)) recolor(); }
		if (ch('tour')) { tourSeen = []; tour.to = -1; tour.seen = 0; tour.speed = 0; cam.follow = -1; if (S.tour) { for (let i = 0; i < STREAKS * 3; i++) spos[i] = 1e4; } else { cam.free = false; recentre = true; } }
		if (['glow', 'links', 'bg', 'bright', 'color', 'hue', 'sat', 'imgColor', 'aPalette', 'aHistory'].some(ch) || ch('shape')) { resizeSprites(); recolor(); }
		if (ch('aPalette')) applyAccent();
		if (ch('aLyrics')) lyricFetch();
		if (ch('dust') && !live) build(data);
		syncUi();
		if (!live && opts.onSettings) opts.onSettings(Object.assign({}, S));
	}

	// ---------- presentation mode ----------
	function flashCaption() { caption.textContent = SHAPES[S.shape].name; caption.classList.add('is-on'); captionUntil = tNow + 3.5; }
	function setShow(on) {
		if (show === on) return; show = on; setHover(-1); lastSwitch = tNow; cam.free = false; syncUi();
		if (on) { flashCaption(); if (root.requestFullscreen) root.requestFullscreen().catch(() => {}); }
		else if (document.fullscreenElement === root && document.exitFullscreen) document.exitFullscreen().catch(() => {});
		root.focus({ preventScroll: true });
	}
	function shuffleNow() {
		let s = S.shape; while (SHAPES.length > 1 && s === S.shape) s = Math.floor(Math.random() * SHAPES.length);
		const patch = { shape: s }; if (S.shuffleAnim) patch.anim = Math.floor(Math.random() * ANIMS.length);
		set(patch);
	}

	// ---------- frame ----------
	function resize() {
		dpr = Math.min(2, window.devicePixelRatio || 1);
		W = Math.max(1, root.clientWidth); H = Math.max(1, root.clientHeight);
		canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
		gl.viewport(0, 0, canvas.width, canvas.height); needClear = true;
	}
	function camStep(t, dt, real, v) {
		if (S.tour) tourFrame(t, dt, real);
		else if (show) {
			const k = Math.min(1, dt * 0.8);
			if (v.flat) { cam.yaw = Math.atan2(Math.sin(cam.yaw), Math.cos(cam.yaw)); cam.yaw += (0.55 * (v.sway || 1) * Math.sin(t * 0.2) - cam.yaw) * Math.min(1, dt * 1.0); } else cam.yaw += real * 0.11;
			cam.pitch += (v.pitch + 0.2 * Math.sin(t * 0.13) - cam.pitch) * k; cam.dist += (v.dist * S.far * (0.92 + 0.1 * Math.sin(t * 0.09)) - cam.dist) * k;
		} else {
			// rotation rests while you are working and comes back a while after the last input
			const want = !drag && !stillNow && t - lastInput > S.idle ? 1 : 0; spinAmt += (want - spinAmt) * Math.min(1, dt * (want ? 0.35 : 6));
			if (v.flat && !cam.free) { cam.yaw = Math.atan2(Math.sin(cam.yaw), Math.cos(cam.yaw)); cam.yaw += (0.5 * (v.sway || 1) * Math.sin(t * 0.18) * Math.min(1, Math.abs(S.spin) * 2) - cam.yaw) * Math.min(1, dt * 1.0); }
			else if (audio.on && S.mSway && S.spin !== 0) { const wv = 0.14 + 0.2 * audio.mood; swayT += real * wv * spinAmt * (1 + 1.6 * audio.sec.build); cam.yaw += real * spinAmt * 0.6 * wv * Math.cos(swayT) * Math.min(2.5, Math.abs(S.spin) * 2 + 0.6); }      // slower and smaller in a calm song
			else cam.yaw += real * 0.06 * S.spin * spinAmt + (S.mSpin && audio.on && !drag ? real * 0.3 * audio.levelS * Math.min(2, S.musicAmt) * (S.spin < 0 ? -1 : 1) : 0);
			if (!drag && !cam.free) { const k = Math.min(1, dt * 1.2); cam.pitch += (v.pitch + (S.aRelief && v.img && v.img.album ? 0.14 * Math.sin(t * 0.11) : 0) - cam.pitch) * k; cam.dist += (v.dist * S.far - cam.dist) * k; }
		}
		if (cam.follow >= 0 && cam.follow < N) { const k = Math.min(1, dt * 1.6), f = cam.follow * 3; for (let j = 0; j < 3; j++) cam.c[j] += (cur[f + j] - cam.c[j]) * k; }
		else if (!S.tour && (recentre || show)) { const k = Math.min(1, dt * 2.5); for (let j = 0; j < 3; j++) cam.c[j] += (0 - cam.c[j]) * k; if (Math.hypot(cam.c[0], cam.c[1], cam.c[2]) < 0.01) recentre = false; }
	}
	// Clears the picture, or with trails on fades it: the share kept depends on how much time this frame covers, so the
	// trails are equally long whatever the screen's pace.
	function beginPicture(real) {
		const tr = trailBase > 0 && !needClear ? Math.pow(trailBase, Math.min(3, Math.max(0.2, real * 60))) : 0; keepNow = 1 - tr;
		if (tr > 0) {
			gl.useProgram(QP.p); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.bindBuffer(gl.ARRAY_BUFFER, QP.b);
			gl.enableVertexAttribArray(QP.a); gl.vertexAttribPointer(QP.a, 2, gl.FLOAT, false, 0, 0); gl.uniform4f(QP.c, 0.008, 0.012, 0.022, keepNow); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			gl.useProgram(prog); gl.blendFunc(gl.ONE, gl.ONE);
		} else { gl.clearColor(0.008, 0.012, 0.022, 1); gl.clear(gl.COLOR_BUFFER_BIT); needClear = false; }
	}
	function drawScene(upload) {
		gl.uniform1f(U.uLine, 1);
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.lpos); if (upload) gl.bufferData(gl.ARRAY_BUFFER, lpos, gl.DYNAMIC_DRAW);
		gl.enableVertexAttribArray(A.pos); gl.vertexAttribPointer(A.pos, 3, gl.FLOAT, false, 0, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.lcol); gl.enableVertexAttribArray(A.col); gl.vertexAttribPointer(A.col, 4, gl.FLOAT, false, 0, 0);
		gl.disableVertexAttribArray(A.sz); gl.vertexAttrib3f(A.sz, 0, 0, 0);
		if (S.links > 0) gl.drawArrays(gl.LINES, 0, edges.length * 2);
		if (anyThread) {
			gl.bindBuffer(gl.ARRAY_BUFFER, buf.tpos); if (upload) gl.bufferData(gl.ARRAY_BUFFER, tpos, gl.DYNAMIC_DRAW); gl.vertexAttribPointer(A.pos, 3, gl.FLOAT, false, 0, 0);
			gl.bindBuffer(gl.ARRAY_BUFFER, buf.tcol); if (upload) gl.bufferData(gl.ARRAY_BUFFER, tcol, gl.DYNAMIC_DRAW); gl.vertexAttribPointer(A.col, 4, gl.FLOAT, false, 0, 0);
			for (let n = 0; n < TH; n++) if (thr[n].on) gl.drawArrays(gl.LINE_STRIP, n * TK, TK);
		}
		if (S.tour) {
			gl.bindBuffer(gl.ARRAY_BUFFER, buf.spos); if (upload) gl.bufferData(gl.ARRAY_BUFFER, slin, gl.DYNAMIC_DRAW); gl.vertexAttribPointer(A.pos, 3, gl.FLOAT, false, 0, 0);
			gl.bindBuffer(gl.ARRAY_BUFFER, buf.scol); if (upload) gl.bufferData(gl.ARRAY_BUFFER, scol, gl.DYNAMIC_DRAW); gl.vertexAttribPointer(A.col, 4, gl.FLOAT, false, 0, 0);
			gl.drawArrays(gl.LINES, 0, STREAKS * 2);
		}
		gl.uniform1f(U.uLine, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.pos); if (upload) gl.bufferData(gl.ARRAY_BUFFER, cur, gl.DYNAMIC_DRAW);
		gl.vertexAttribPointer(A.pos, 3, gl.FLOAT, false, 0, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.col); gl.vertexAttribPointer(A.col, 4, gl.FLOAT, false, 0, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, buf.sz); gl.enableVertexAttribArray(A.sz); gl.vertexAttribPointer(A.sz, 3, gl.FLOAT, false, 0, 0);
		gl.drawArrays(gl.POINTS, 0, P);
		if (anyThread) {
			gl.bindBuffer(gl.ARRAY_BUFFER, buf.tpos); if (upload) gl.bufferData(gl.ARRAY_BUFFER, tpos, gl.DYNAMIC_DRAW); gl.vertexAttribPointer(A.pos, 3, gl.FLOAT, false, 0, 0);
			gl.bindBuffer(gl.ARRAY_BUFFER, buf.tcol); if (upload) gl.bufferData(gl.ARRAY_BUFFER, tcolP, gl.DYNAMIC_DRAW); gl.vertexAttribPointer(A.col, 4, gl.FLOAT, false, 0, 0);
			gl.bindBuffer(gl.ARRAY_BUFFER, buf.tsz); if (upload) gl.bufferData(gl.ARRAY_BUFFER, tsz, gl.DYNAMIC_DRAW); gl.vertexAttribPointer(A.sz, 3, gl.FLOAT, false, 0, 0);
			gl.drawArrays(gl.POINTS, 0, TH * TK);
		}

	}
	function placeLabels() {
		const lab = S.shape === 0 && S.labels && !show;
		for (let gi = 0; gi < groups.length; gi++) {
			const g = groups[gi], l = labels[gi]; let on = false;
			if (lab && g.ids.length >= 2 && (focusGroup < 0 || focusGroup === gi)) {
				let x = 0, y = 0, z = 0, top = -1e9; g.ids.forEach(id => { x += cur[id * 3]; y += cur[id * 3 + 1]; z += cur[id * 3 + 2]; top = Math.max(top, cur[id * 3 + 1]); });
				const n = g.ids.length; project(x / n, top + 0.5, z / n, pr);
				if (pr.z > 1) { on = true; l.style.transform = `translate(${pr.x.toFixed(1)}px, ${pr.y.toFixed(1)}px) translate(-50%, -100%)`; }
			}
			l.style.opacity = on ? '1' : '0';
		}
	}
	// Who gets a name is chosen a few times a second; where each name sits is set every frame, so it stays on its star.
	function placeNames() {
		if (show || !S.names) return;
		for (const nm of names) { if (!nm.on || nm.id < 0 || nm.id >= N) continue; project(cur[nm.id * 3], cur[nm.id * 3 + 1], cur[nm.id * 3 + 2], pr); nm.el.style.transform = `translate(${(pr.x + 9).toFixed(1)}px, ${(pr.y - 7).toFixed(1)}px)`; }
	}
	function frame(nowMs) {
		if (dead) return;
		raf = requestAnimationFrame(frame);
		if (frozen) return;
		if (!root.isConnected || root.clientWidth === 0 || root.clientHeight === 0) { last = nowMs; lastCam = nowMs; return; }
		if (root.clientWidth !== W || root.clientHeight !== H) { resize(); needClear = true; }
		// The picture is drawn on every frame the screen shows, with the camera moved each time, so turning and flying are
		// as smooth as the screen allows. Moving the particles and listening is the heavy part, and that is done at the
		// chosen pace: in between, the same particles are drawn again from where the camera now is.
		if (document.hidden) { last = nowMs; lastCam = nowMs; return; }
		const away = S.saveBg && !show && !rec && !document.hasFocus();
		if (away) { if (nowMs - last < 48) return; }
		awayNow = away; stillNow = S.still && !show && !S.tour;
		const between = !away && S.fpsCap && nowMs - last < 1000 / S.fpsCap - 2;
		const realC = Math.min(0.25, (nowMs - lastCam) / 1000), dtC = Math.min(0.05, realC), t = (nowMs - t0) / 1000; lastCam = nowMs;
		drawMs += (realC * 1000 - drawMs) * 0.06;
		if (between) {
			if (!sceneReady || rec) return;
			camStep(t, dtC, realC, SHAPES[S.shape] || SHAPES[0]);
			beginPicture(realC);
			gl.uniform1f(U.uT, t); gl.uniform1f(U.uDist, cam.dist - camKick); gl.uniform2f(U.uRot, cam.yaw, cam.pitch); gl.uniform3f(U.uCenter, cam.c[0], cam.c[1], cam.c[2]); gl.uniform1f(U.uFlash, keepNow * flashBase);
			drawScene(false);
			placeLabels(); placeNames();
			if (hover >= 0) placeTip();
			return;
		}
		const real = Math.min(0.25, (nowMs - last) / 1000), dt = Math.min(0.05, real); last = nowMs; tNow = t;
		// If frames take too long for a couple of seconds, the dust is moved every other frame instead (the notes still move every frame).
		frameMs += (real * 1000 - frameMs) * 0.06;
		if (away) { slowT = 0; frameMs = 16; }
		{ const goal = S.fpsCap ? 1000 / S.fpsCap : 8, started = frameNo > 600 && !away;      // measured against the pace that was asked for; the first seconds after opening do not count
			if (started && frameMs > Math.max(21, goal * 1.3)) slowT = Math.min(6, slowT + real); else if (frameMs < Math.max(15, goal * 1.15)) slowT = Math.max(0, slowT - real * 0.5); }
		if (!lite && slowT > 2) lite = true; else if (lite && slowT <= 0) lite = false;
		if (ui.fps && (frameNo & 31) === 0) ui.fps.textContent = Math.round(1000 / Math.max(1, drawMs)) + ' fps' + (lite ? '  ·  saving mode' : '');
		if (root.scrollLeft || root.scrollTop) { root.scrollLeft = 0; root.scrollTop = 0; }
		if ((S.shuffle || show) && !stillNow && t - lastSwitch > S.shuffleEvery) shuffleNow();
		readAudio(dt); pushHist(dt, animT);
		camKick = audio.on ? Math.min(2, S.musicAmt) * ((S.mZoom ? 0.9 * audio.hit[0] : 0) + (S.mBreath ? 1.1 * audio.levelS + 1.8 * audio.boom : 0) + (S.mSections ? 2.2 * audio.sec.build - 1.6 * audio.sec.rest : 0)) : 0;
		if (stillNow) camKick = 0;
		root.classList.toggle('has-pan', audio.on && audio.stereo);
		if (timePlay) { timeCut = Math.min(1, timeCut + real / 45); if (timeCut >= 1) { timePlay = false; syncUi(); } if (computeHidden()) recolor(); }
		if (rec && t > recEnd) rec.stop();
		if (captionUntil && t > captionUntil) { caption.classList.remove('is-on'); captionUntil = 0; }
		const v = SHAPES[S.shape] || SHAPES[0];
		camStep(t, dtC, realC, v);
		{ const X = audio.sec; albumProg = S.aDraw && nowInfo && clockOk() && X.dur > 30 ? Math.max(0, Math.min(1, songT() / X.dur * 1.05)) : 1; }
		if ((frameNo & 7) === 0) lyricTick();
		if (!stillNow) { animT += dt * S.speed; shapeT += dt * S.speed * S.shapeMove; }         // shapes and animations run on their own, slower clocks; standing still stops both
		step(dt, animT);
		for (let e = 0; e < edges.length; e++) { const a = edges[e][0] * 3, b = edges[e][1] * 3, q = e * 6; lpos[q] = cur[a]; lpos[q + 1] = cur[a + 1]; lpos[q + 2] = cur[a + 2]; lpos[q + 3] = cur[b]; lpos[q + 4] = cur[b + 1]; lpos[q + 5] = cur[b + 2]; }

		// Trails: when it is loud, less of the old picture is removed each frame, so what moves leaves light behind it.
		// The brightness is lowered by the same share, so what stands still looks exactly as before.
		trailBase = S.mTrails && audio.on && QP.ok && !rec ? Math.min(0.8, (0.3 + 0.55 * audio.levelS + 0.25 * audio.boom + 0.2 * audio.sec.build) * Math.min(1, S.musicAmt)) : 0;
		beginPicture(realC); const keep = keepNow;
		gl.uniform1f(U.uT, t); gl.uniform1f(U.uDist, cam.dist - camKick); gl.uniform1f(U.uAspect, W / H); gl.uniform1f(U.uF, cam.f);
		gl.uniform1f(U.uPx, H * dpr * 0.5); gl.uniform2f(U.uRot, cam.yaw, cam.pitch); gl.uniform1f(U.uTw, S.twinkle);
		const mu = audio.on ? Math.min(2, S.musicAmt) : 0;
		const X = audio.sec, part = S.mSections && audio.on ? 1 : 0, bld = part * X.build, rst = part * X.rest;
		// the whole shape sits on a spring: the kick pushes it and it swings back, instead of just following the level
		// during a build-up the shape slowly draws itself together, in a calm part it loosens
		{ const tgt = stillNow ? 0 : (S.mPulse ? mu * (0.035 * audio.bass + 0.075 * audio.hit[0]) * (0.3 + 0.7 * audio.mood) : 0) - 0.13 * bld + 0.05 * rst, sdt = Math.min(0.033, dt); audio.spv += ((tgt - audio.sp) * 95 - audio.spv * 9) * sdt; audio.sp += audio.spv * sdt; }
		pulseK = 1 + audio.sp;
		// a calm part takes the force out; a drop gives all of it for a few seconds, whatever the song has been like
		const calm = audio.on ? Math.max(part * X.hype, (0.2 + 0.8 * audio.mood) * (1 - 0.65 * rst)) : 1;          // a calm song only glows and drifts; a hard one gets the full force
		const soft = (v.img ? (v.img.album ? 0.3 : 0.5) : v.live ? 0.4 : 1) * calm * (stillNow ? 0 : 1);      // pictures and sound shapes keep their form, so they get less of the pushing
		for (let k = 0; k < 4; k++) { const a = t - audio.waves[k]; audio.wa[k] = a >= 0 && a < 2.2 ? a : -1; }
		gl.uniform1fv(U.uWaveAge, audio.wa); gl.uniform1f(U.uWaveAmp, S.mWave ? mu * 0.6 * soft * (1 + 1.6 * audio.boom) : 0);
		gl.uniform1f(U.uBristle, S.mBristle ? mu * 0.55 * soft : 0);
		audio.flowT += dt * (0.25 + (audio.on ? 2.4 * audio.levelS * (0.25 + 0.75 * audio.mood) + 4 * bld : 0)); gl.uniform1f(U.uFlowT, audio.flowT); gl.uniform1f(U.uFlow, stillNow ? 0 : S.mFlow && audio.on ? mu * ((0.04 + 0.32 * audio.levelS) * soft + 0.22 * bld * (v.img ? 0.3 : 1)) : 0);
		gl.uniform1f(U.uSweepY, X.sweepY); gl.uniform1f(U.uSweepAmt, part ? mu * (Math.abs(X.sw) * 1.3 + bld * 0.9) * (v.img ? 0.5 : 1) : 0);      // the band of light climbs with the sweep
		gl.uniform1f(U.uHaze, S.mHaze ? mu * 0.7 : 0); gl.uniform1f(U.uLinkLit, S.mGlow ? mu * 1.3 * audio.hit[0] : 0);
		flashBase = (1 - 0.55 * part * X.hush) * (1 + 0.3 * bld - 0.18 * rst) * (1 + (S.mFlash ? mu * 0.45 * audio.hit[0] : 0) + (v.strobe && audio.on ? (0.55 * audio.hit[0] + 0.35 * audio.snare) * audio.mood : 0) + 0.6 * audio.boom); gl.uniform1f(U.uFlash, keep * flashBase); gl.uniform1f(U.uPulse, pulseK);
		gl.uniform1f(U.uGlow, S.mGlow ? mu * (v.img ? (v.img.album ? 0.95 : 0.45) : 1.15) : 0); gl.uniform1fv(U.uSpec, audio.env8);
		gl.uniform1fv(U.uPan8, audio.pan8); gl.uniform1f(U.uPanAmt, S.mPan && audio.stereo ? Math.min(1, mu) : 0); gl.uniform1f(U.uTint, S.mTint ? mu * 0.8 : 0); gl.uniform1f(U.uGrow, S.mSize ? mu * 0.8 : 0);
		gl.uniform3f(U.uCenter, cam.c[0], cam.c[1], cam.c[2]);
		// with no sound to listen to, a cover still gets a drop now and then
		if (v.img && v.img.album && !audio.on && t > idleDrop) { idleDrop = t + 1.6 + Math.random() * 2.5; audio.drops.push({ x: (Math.random() - 0.5) * 15, y: (Math.random() - 0.5) * 15, t, a: 0.6 }); if (audio.drops.length > 9) audio.drops.shift(); }
		if (fadeUntil >= 0) fadeStep(dt, t);
		if (pulsing) runPulses(t);
		if (anyThread) runThreads(t);
		drawScene(true); sceneReady = true;

		placeLabels();
		// note names appear on the nearest stars once you have flown in
		if ((frameNo++ & 3) === 0) {
			const close = !show && S.names && cam.dist < v.dist * 0.66, cand = [], zm = W >= 1900 ? 1.25 : 1;
			const xMin = S.panel ? 345 * zm : 10, xMax = W - (S.list ? 300 * zm : 20) - 240;
			if (close) for (let i = 0; i < N; i++) {
				if (focusGroup >= 0 && groupOf[i] !== focusGroup) continue;
				project(cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2], pr);
				if (pr.z > 0.5 && pr.x > xMin && pr.x < xMax && pr.y > 30 && pr.y < H - 90 && !(pr.x < 330 * zm && pr.y < 230 * zm && S.stats)) cand.push([pr.z - nodes[i].deg * 0.15, i, pr.x, pr.y]);
			}
			cand.sort((a, b) => a[0] - b[0]);
			// nearest first, and a name is skipped if it would sit on top of one already placed
			const placed = [];
			for (const c of cand) {
				if (placed.length >= names.length) break;
				if (c[1] !== hover && !placed.some(q => Math.abs(q[3] - c[3]) < 17 && Math.abs(q[2] - c[2]) < 250)) placed.push(c);
			}
			names.forEach((nm, k) => {
				const c = placed[k];
				if (!c) { nm.el.style.opacity = '0'; nm.on = false; return; }
				if (nm.id !== c[1]) { nm.id = c[1]; const t2 = nodes[c[1]].name; nm.el.textContent = t2.length > 36 ? t2.slice(0, 35) + '…' : t2; }
				nm.el.style.opacity = '1'; nm.on = true;
			});
		}
		placeNames();
		if (hover >= 0) placeTip();
	}
	// Back to where the shape is seen from: centred, at its own distance and angle, whatever you have dragged or flown to.
	function resetCam() { cam.follow = -1; cam.free = false; recentre = true; if (S.tour) set({ tour: false }); }
	function placeTip() { project(cur[hover * 3], cur[hover * 3 + 1], cur[hover * 3 + 2], pr); tip.style.transform = `translate(${(pr.x + 14).toFixed(1)}px, ${(pr.y - 10).toFixed(1)}px)`; }

	// ---------- interaction ----------
	function pick(mx, my) {
		let best = -1, bd = 18 * 18;
		for (let i = 0; i < N; i++) {
			if (focusGroup >= 0 && groupOf[i] !== focusGroup) continue;
			project(cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2], pr); if (pr.z <= 0.1) continue;
			const d = (pr.x - mx) ** 2 + (pr.y - my) ** 2; if (d < bd) { bd = d; best = i; }
		}
		return best;
	}
	function setHover(i) {
		if (i === hover) return; hover = i; canvas.style.cursor = show ? 'none' : i >= 0 ? 'pointer' : 'grab';
		if (i >= 0) {
			const n = nodes[i]; clear(tip);
			el('abyss-tip-name', tip, n.name); el('abyss-tip-meta', tip, n.group + ' · ' + n.deg + (n.deg === 1 ? ' link' : ' links'));
			tip.style.borderColor = hex(ncol[i]); tip.classList.add('is-on'); placeTip();
		} else tip.classList.remove('is-on');
		recolor();
	}
	const offs = [];
	const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); offs.push(() => t.removeEventListener(ev, fn, o)); };
	const xy = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
	const touch = () => { lastInput = tNow; };
	// screen-plane axes of the camera in world space, and world units per pixel at the centre
	function axes() { const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch); return { r: [cy, 0, sy], u: [sp * sy, cp, -sp * cy], sc: cam.dist / (cam.f * H * 0.5) }; }
	on(canvas, 'contextmenu', e => e.preventDefault());
	on(canvas, 'pointerdown', e => {
		root.focus({ preventScroll: true }); touch(); if (show) return;
		if (S.tour) set({ tour: false });
		const other = e.button !== 0 || e.shiftKey || e.ctrlKey;
		drag = { x: e.clientX, y: e.clientY, pan: (S.drag === 'pan') !== other }; moved = 0; canvas.setPointerCapture(e.pointerId);
	});
	on(canvas, 'pointermove', e => {
		if (show) return;
		if (drag) {
			const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved += Math.abs(dx) + Math.abs(dy);
			touch();
			if (drag.pan) { const a = axes(); cam.follow = -1; recentre = false; for (let j = 0; j < 3; j++) cam.c[j] += (-a.r[j] * dx + a.u[j] * dy) * a.sc; }
			else { cam.yaw += dx * 0.005; cam.pitch = Math.max(-1.45, Math.min(1.45, cam.pitch + dy * 0.005)); }
			cam.free = true; drag.x = e.clientX; drag.y = e.clientY; return;
		}
		const [mx, my] = xy(e); setHover(pick(mx, my));
	});
	on(canvas, 'pointerup', e => {
		if (show) { setShow(false); return; }
		const wasDrag = moved > 5; drag = null; touch();
		if (wasDrag || hover < 0) return;
		// one click flies to the note, a second click on the same note opens it
		if (cam.follow === hover || e.detail >= 2) { if (opts.onOpen) opts.onOpen(nodes[hover].path, e); }
		else { cam.follow = hover; cam.free = true; recentre = false; if (cam.dist > 13) cam.dist = 13; }
	});
	on(canvas, 'pointerleave', () => { if (!drag) setHover(-1); });
	on(canvas, 'wheel', e => {
		e.preventDefault(); if (show) return; touch(); if (S.tour) set({ tour: false });
		const nd2 = Math.max(1.5, Math.min(90, cam.dist * Math.exp(e.deltaY * 0.0012))), k = nd2 / cam.dist;
		if (cam.follow < 0) {                  // zoom towards the pointer
			const [mx, my] = xy(e), a = axes(), ox = (mx - W / 2) * a.sc * (1 - k), oy = (my - H / 2) * a.sc * (1 - k);
			for (let j = 0; j < 3; j++) cam.c[j] += a.r[j] * ox - a.u[j] * oy; recentre = false;
		}
		cam.dist = nd2; cam.free = true;
	}, { passive: false });
	root.tabIndex = 0;
	on(root, 'keydown', e => {
		if (e.target && e.target.tagName === 'INPUT') return;
		touch();
		const L = SHAPES.length, k = e.key.toLowerCase();
		if (e.code === 'Space' || e.key === 'ArrowRight') { e.preventDefault(); set({ shape: (S.shape + 1) % L }); }
		else if (e.key === 'ArrowLeft') { e.preventDefault(); set({ shape: (S.shape + L - 1) % L }); }
		else if (k === 'a') set({ anim: (S.anim + 1) % ANIMS.length });
		else if (k === 's') set({ shuffle: !S.shuffle });
		else if (k === 'c') set({ panel: !S.panel });
		else if (k === 'v') setShow(!show);
		else if (k === 'f') set({ tour: !S.tour });
		else if (k === 'm') set({ music: !S.music });
		else if (k === 't') set({ timeline: !S.timeline });
		else if (k === 'r') record();
		else if (k === 'x') set({ still: !S.still });
		else if (k === 'l') { if (train) trainStop(); else trainStart(); }
		else if (train && e.key >= '1' && e.key <= '5') trainMark(+e.key - 1);
		else if (e.key === '/') { e.preventDefault(); if (ui.search) ui.search.focus(); }
		else if (e.key === 'Escape' && show) { e.preventDefault(); e.stopPropagation(); setShow(false); }
		else if (k === 'h' || e.key === 'Home') resetCam();
		else if (e.key >= '1' && e.key <= '9') set({ shape: Math.min(L - 1, +e.key - 1) });
	});
	on(document, 'fullscreenchange', () => { if (show && document.fullscreenElement !== root) setShow(false); });

	S.tour = false;
	buildPanel(); build(data); resize();
	if (S.music) startAudio();
	if (S.daily) applyDaily();
	dailyTimer = setInterval(applyDaily, 10 * 60 * 1000);
	cam.dist = SHAPES[S.shape].dist; cam.pitch = SHAPES[S.shape].pitch;
	raf = requestAnimationFrame(frame);
	return {
		destroy() { dead = true; clearInterval(dailyTimer); stopAudio(); if (rec) { try { rec.stop(); } catch (e) {} } cancelAnimationFrame(raf); offs.forEach(f => f()); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); clear(root); root.classList.remove('abyss-root', 'is-show', 'has-panel', 'no-stats', 'no-list', 'no-act', 'has-time', 'has-now', 'has-pan'); },
		setData(d) { data = d; hover = -1; focusGroup = -1; tip.classList.remove('is-on'); build(d); },
		set, setShow, pulse, setNowPlaying, setPosition, record, addText,
		// for tests: feed one reading and advance the listening by dt seconds, without drawing
		_tick(dt, vals) { frozen = true; takeSpectrum(vals); tNow += dt; audio.fedAt = tNow; readAudio(dt); pushHist(dt, animT); return audio.sec.label; },
		_drop() { dropNow(1); audio.sec.dropPow = 1; }, _hist: () => albumHist.length,
		_cam(yaw, pitch, dist) { cam.yaw = yaw; if (pitch !== undefined) cam.pitch = pitch; if (dist) cam.dist = dist; },
		_dbg() { const X = audio.sec, r = v => Math.round(v * 100) / 100; return { on: audio.on, state: X.state, bs: r(X.bs), build: r(X.build), rest: r(X.rest), cen: r(X.cen), bass: r(X.bass), bassLong: r(X.bassLong), high: r(X.high), lvl: r(X.lvl), roll: r(X.roll), sw: r(X.sw), mood: r(audio.mood), mem: X.mem, got: X.got, songT: r(songT()), clockBad: X.clockBad, hype: r(X.hype), rate: r(audio.rate), flux: r(audio.flux), rel: r(X.rel), label: X.label, sinceKick: r(tNow - X.lastKick), frames: frameNo }; },
		feedSpectrum(vals) { audio.fedAt = tNow; if (S.musicDelay > 0) { audio.queue.push([performance.now(), vals]); if (audio.queue.length > 80) audio.queue.shift(); } else takeSpectrum(vals); },
		shapes: () => SHAPES.map(s => s.name), anims: ANIMS, addImageFile,
		_warm(n) { for (let i = 0; i < n; i++) { animT += 0.05; step(0.05, animT); } },
	};
}
if (typeof module !== 'undefined') module.exports = { createAbyss, ABYSS_DEFAULTS };
