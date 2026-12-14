/**
 * Generates the preset button icons.
 *
 *   node scripts/build-icons.mjs [preview.png]
 *
 * Every icon is defined below as SVG, rendered to a 216 x 216 PNG and written to
 * src/icons.js as data URLs, so the module needs no image files at runtime.
 * Pass a path to also write a contact sheet for reviewing the set.
 *
 * Style: Videon's palette and its geometric, rounded line work, with the orange
 * triangle as the recurring accent. The Videon logo itself is not reproduced;
 * supplied protocol marks are embedded as their own unmodified artwork.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import { Jimp } from 'jimp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ICON_SIZE = 216

// Brand marks stay as supplied; the generator only places them on the shared glass tile.
// The SRT mark is cropped to its letters: the "Secure Reliable Transport" tagline is
// unreadable at key size and collided with the output name Companion writes below it.
const SRT_LETTERS = { x: 12, y: 11, w: 146, h: 38 } // opaque letters span x 13-156, y 12-47 of the 170 x 120 asset
const srtLetters = await Jimp.read(join(ROOT, 'assets', 'icons', 'mark-srt.png'))
srtLetters.crop(SRT_LETTERS)
const RASTER_MARKS = {
	srt: (await srtLetters.getBuffer('image/png')).toString('base64'),
	zixi: readFileSync(join(ROOT, 'assets', 'icons', 'mark-zixi.png')).toString('base64'),
	videon: readFileSync(join(ROOT, 'assets', 'icons', 'mark-videon.png')).toString('base64'),
}

// Videon palette (videonlabs.com)
export const C = {
	charcoal: '#24222A',
	orange: '#FF6900',
	violet: '#9E00FF',
	purple: '#321C57',
	slate: '#635F70',
	grey: '#919094',
	light: '#F2F1F5',
}

const SANS = "'Avenir Next', 'Helvetica Neue', Arial, sans-serif"
const COND = "'Avenir Next Condensed', 'DIN Condensed', 'Helvetica Neue', Arial, sans-serif"

// ---- drawing helpers ---------------------------------------------------------------
const svg = (body) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72">` +
	`<defs>` +
	`<linearGradient id="hot" gradientUnits="userSpaceOnUse" x1="8" y1="0" x2="64" y2="0">` +
	`<stop offset="0" stop-color="${C.orange}"/><stop offset="1" stop-color="${C.violet}"/></linearGradient>` +
	`<linearGradient id="glass" gradientUnits="userSpaceOnUse" x1="7" y1="2" x2="65" y2="70">` +
	`<stop offset="0" stop-color="#817C88" stop-opacity="0.68"/>` +
	`<stop offset="0.38" stop-color="#474450" stop-opacity="0.58"/>` +
	`<stop offset="1" stop-color="#24222A" stop-opacity="0.68"/></linearGradient>` +
	`<linearGradient id="sheen" gradientUnits="userSpaceOnUse" x1="12" y1="4" x2="49" y2="35">` +
	`<stop offset="0" stop-color="#FFFFFF" stop-opacity="0.32"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>` +
	`</defs>` +
	`<rect x="2" y="2" width="68" height="68" rx="15" fill="url(#glass)" stroke="#FFFFFF" stroke-opacity="0.42"/>` +
	`<path d="M8 17 Q13 6 25 6 H56 Q64 6 67 15 Q46 11 24 18 T8 30 Z" fill="url(#sheen)"/>` +
	`<rect x="3.5" y="3.5" width="65" height="65" rx="13.5" fill="none" stroke="#FFFFFF" stroke-opacity="0.18"/>` +
	`${body}</svg>`

const mark = (name, x, y, width, height) =>
	`<image x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet" href="data:image/png;base64,${RASTER_MARKS[name]}"/>`

/** Videon-style rounded play triangle pointing right, centred on (cx, cy). */
const tri = (cx, cy, s, fill = C.orange) => {
	const h = s * 0.9
	return `<path d="M${cx - h / 2} ${cy - s / 2} L${cx + h / 2} ${cy} L${cx - h / 2} ${cy + s / 2} Z" fill="${fill}" stroke="${fill}" stroke-width="${s / 6}" stroke-linejoin="round"/>`
}
/** The same triangle pointing down (cue marker). */
const triDown = (cx, cy, s, fill = C.orange) => {
	const h = s * 0.9
	return `<path d="M${cx - s / 2} ${cy - h / 2} L${cx + s / 2} ${cy - h / 2} L${cx} ${cy + h / 2} Z" fill="${fill}" stroke="${fill}" stroke-width="${s / 6}" stroke-linejoin="round"/>`
}
const line = (x1, y1, x2, y2, color = C.light, w = 3) =>
	`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`
const ring = (cx, cy, r, color = C.light, w = 3) =>
	`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${w}"/>`
const text = (
	t,
	x,
	y,
	size,
	{ fill = C.light, family = COND, weight = 700, anchor = 'middle', spacing = 0.5, italic = false } = {},
) =>
	`<text x="${x}" y="${y}" font-family="${family}" font-weight="${weight}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" letter-spacing="${spacing}"${italic ? ' font-style="italic"' : ''}>${t}</text>`
/** The baked label along the bottom of "full" icons. */
const label = (t, fill = C.light) => text(t, 36, 64, t.length > 8 ? 12 : 14, { fill, spacing: 0.8 })

// ---- glyphs (top area, y 6..44) ----------------------------------------------------
const glyph = {
	// SCTE-35 mark: a programme timeline with a cue marker dropping onto it.
	scte: (marker = C.orange, gap = false) =>
		(gap
			? line(10, 34, 30, 34, C.grey, 5) + line(42, 34, 62, 34, C.grey, 5) + line(36, 27, 36, 41, marker, 2.5)
			: line(10, 34, 62, 34, C.grey, 5) + line(36, 30, 36, 38, C.charcoal, 3)) +
		triDown(36, 19, 13, marker) +
		text('SCTE·35', 36, 49, 9, { fill: C.light, spacing: 1.6, weight: 800 }),
	videoFrame: () =>
		`<rect x="16" y="17" width="34" height="24" rx="6" fill="none" stroke="${C.light}" stroke-width="3"/>` +
		tri(34, 29, 11),
	// Loudspeaker: box and cone on the left, two sound waves (the inner one orange).
	speaker: (cx = 36) =>
		`<path d="M${cx - 16} 19 H${cx - 9} L${cx + 1} 10 V38 L${cx - 9} 29 H${cx - 16} Z" fill="${C.light}" stroke="${C.light}" stroke-width="2" stroke-linejoin="round"/>` +
		`<path d="M${cx + 7} 18 A9 9 0 0 1 ${cx + 7} 30" fill="none" stroke="${C.orange}" stroke-width="3.5" stroke-linecap="round"/>` +
		`<path d="M${cx + 12} 12 A16 16 0 0 1 ${cx + 12} 36" fill="none" stroke="${C.light}" stroke-width="3.5" stroke-linecap="round"/>`,
	bnc: () =>
		ring(36, 25, 14) +
		ring(36, 25, 6, C.orange, 3) +
		line(36, 7, 36, 11, C.light, 4) +
		line(36, 39, 36, 43, C.light, 4),
	hdmi: () =>
		`<path d="M14 14 H58 V27 L52 36 H20 L14 27 Z" fill="none" stroke="${C.light}" stroke-width="3" stroke-linejoin="round"/>` +
		line(22, 22, 50, 22, C.orange, 3),
	colourBars: () =>
		['#C0C0C0', '#C0C000', '#00C0C0', '#00C000', '#C000C0', '#C00000', '#0000C0']
			.map((c, i) => `<rect x="${13 + i * 6.8}" y="10" width="6" height="28" rx="1.5" fill="${c}"/>`)
			.join(''),
	auto: () =>
		ring(36, 25, 15, C.light, 3) + text('A', 36, 32, 20, { fill: C.orange, family: SANS, weight: 800, spacing: 0 }),
	cycle: () =>
		`<path d="M22 25 A14 14 0 0 1 48 18" fill="none" stroke="${C.light}" stroke-width="3.5" stroke-linecap="round"/>` +
		tri(50, 18, 9) +
		`<path d="M50 25 A14 14 0 0 1 24 32" fill="none" stroke="${C.light}" stroke-width="3.5" stroke-linecap="round"/>` +
		`<g transform="rotate(180 22 32)">${tri(22, 32, 9)}</g>`,
	// Small HDMI (left) and SDI (right) connectors on one circle, joined by two equal arcs that
	// run clockwise; each arrowhead points along the arc where it ends.
	swapConnectors: () => {
		const cx = 36
		const cy = 25
		const r = 19
		const at = (art, scale, x, y) =>
			`<g transform="translate(${x - 36 * scale} ${y - 25 * scale}) scale(${scale})">${art}</g>`
		const point = (deg) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)]
		const arrow = (from, to) => {
			const [x1, y1] = point(from)
			const [x2, y2] = point(to)
			const rad = (to * Math.PI) / 180
			const [dx, dy] = [-Math.sin(rad), Math.cos(rad)] // clockwise tangent at the end
			const [nx, ny] = [-dy, dx]
			const head = 8
			const half = 4.5
			const tip = [x2 + dx * head, y2 + dy * head]
			return (
				`<path d="M${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}" fill="none" stroke="${C.light}" stroke-width="3" stroke-linecap="round"/>` +
				`<path d="M${tip[0].toFixed(2)} ${tip[1].toFixed(2)} L${(x2 + nx * half).toFixed(2)} ${(y2 + ny * half).toFixed(2)} L${(x2 - nx * half).toFixed(2)} ${(y2 - ny * half).toFixed(2)} Z" fill="${C.light}" stroke="${C.light}" stroke-width="1" stroke-linejoin="round"/>`
			)
		}
		return (
			arrow(214, 308) + // over the top, HDMI -> SDI
			arrow(34, 128) + // under the bottom, SDI -> HDMI
			at(glyph.hdmi(), 0.34, cx - r, cy) +
			at(glyph.bnc(), 0.42, cx + r, cy)
		)
	},
	wave: () =>
		`<path d="M8 25 C 15 8, 22 8, 29 25 S 43 42, 50 25 S 60 14, 64 20" fill="none" stroke="${C.light}" stroke-width="3.5" stroke-linecap="round"/>` +
		`<circle cx="64" cy="20" r="4" fill="${C.orange}"/>`,
	thermometer: () =>
		`<rect x="31" y="6" width="10" height="26" rx="5" fill="none" stroke="${C.light}" stroke-width="3"/>` +
		`<circle cx="36" cy="35" r="7" fill="${C.orange}"/>` +
		line(36, 16, 36, 33, C.orange, 4),
	bolt: () =>
		`<path d="M40 5 L24 27 H35 L31 44 L48 20 H37 Z" fill="${C.orange}" stroke="${C.orange}" stroke-width="2" stroke-linejoin="round"/>`,
	device: () =>
		`<rect x="12" y="12" width="48" height="24" rx="5" fill="none" stroke="${C.light}" stroke-width="3"/>` +
		tri(24, 24, 9) +
		line(36, 24, 52, 24, C.grey, 3),
	onAir: () =>
		`<circle cx="36" cy="25" r="5" fill="${C.orange}"/>` +
		`<path d="M25 14 A15 15 0 0 0 25 36 M47 14 A15 15 0 0 1 47 36" fill="none" stroke="${C.light}" stroke-width="3" stroke-linecap="round"/>` +
		`<path d="M18 8 A24 24 0 0 0 18 42 M54 8 A24 24 0 0 1 54 42" fill="none" stroke="${C.grey}" stroke-width="3" stroke-linecap="round"/>`,
	layers: () =>
		`<path d="M36 8 L60 19 L36 30 L12 19 Z" fill="none" stroke="${C.light}" stroke-width="3" stroke-linejoin="round"/>` +
		`<path d="M12 27 L36 38 L60 27" fill="none" stroke="${C.orange}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
	broadcast: () =>
		line(36, 20, 36, 42, C.light, 3.5) +
		`<path d="M28 42 L36 20 L44 42" fill="none" stroke="${C.light}" stroke-width="3" stroke-linejoin="round"/>` +
		`<path d="M26 12 A13 13 0 0 0 26 28 M46 12 A13 13 0 0 1 46 28" fill="none" stroke="${C.orange}" stroke-width="3" stroke-linecap="round"/>`,
	play: () => ring(36, 24, 17, C.light, 3) + tri(38, 24, 15),
	stop: () => ring(36, 24, 17, C.light, 3) + `<rect x="28" y="16" width="16" height="16" rx="3" fill="${C.orange}"/>`,
	refresh: () =>
		`<path d="M50 24 A14 14 0 1 1 44 12" fill="none" stroke="${C.light}" stroke-width="3.5" stroke-linecap="round"/>` +
		tri(47, 11, 10),
	power: () =>
		`<path d="M26 14 A15 15 0 1 0 46 14" fill="none" stroke="${C.orange}" stroke-width="4" stroke-linecap="round"/>` +
		line(36, 10, 36, 25, C.light, 4),
	chip: () =>
		`<rect x="22" y="9" width="28" height="28" rx="5" fill="none" stroke="${C.light}" stroke-width="3"/>` +
		`<rect x="30" y="17" width="12" height="12" rx="2" fill="${C.orange}"/>` +
		[16, 23, 30].map((y) => line(15, y, 20, y, C.grey, 2.5) + line(52, y, 57, y, C.grey, 2.5)).join(''),
	heartbeat: () =>
		`<path d="M8 25 H22 L27 13 L34 37 L40 19 L44 25 H64" fill="none" stroke="${C.light}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>` +
		`<circle cx="64" cy="25" r="4" fill="${C.orange}"/>`,
	restart: () =>
		`<path d="M51 29 A15 15 0 1 1 45 17" fill="none" stroke="${C.light}" stroke-width="3.5" stroke-linecap="round"/>` +
		tri(48, 16, 9) +
		tri(37, 29, 11),
	reset: () =>
		[18, 36, 54]
			.map(
				(x, i) => line(x, 13, x, 38, C.grey, 3) + `<circle cx="${x}" cy="${[30, 19, 26][i]}" r="5" fill="${C.light}"/>`,
			)
			.join('') +
		`<path d="M30 42 H52" fill="none" stroke="${C.orange}" stroke-width="3" stroke-linecap="round"/>` +
		`<g transform="rotate(180 28 42)">${tri(28, 42, 8)}</g>`,
	arrow: (up) =>
		up
			? `<path d="M24 30 L36 18 L48 30" fill="none" stroke="${C.orange}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
			: `<path d="M24 18 L36 30 L48 18" fill="none" stroke="${C.orange}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
}

// ---- protocol wordmarks ---------------------------------------------------------------
const protocol = {
	// letters only (146 x 38), a quarter text line below the protocol-tag centre line,
	// above the two-line output name
	srt: () => mark('srt', 8, 20.5, 56, 56 * (38 / 146)),
	zixi: () => mark('zixi', 7, 11, 58, 22),
	tag: (t) =>
		`<rect x="5" y="10" width="62" height="28" rx="8" fill="none" stroke="${C.light}" stroke-width="2.5"/>` +
		tri(14, 24, 8) +
		text(t, 41, 30.5, t.length > 3 ? 15 : 17, { family: COND, weight: 800, spacing: 0.8 }),
}

// ---- the icon set -----------------------------------------------------------------
// "top" icons keep the bottom ~26 px free for Companion text; "full" icons carry a label.
/**
 * A labelled ("full") icon: the artwork is shrunk and lowered so the top-right corner
 * stays clear for the encoder / input number Companion draws there.
 */

/**
 * SCTE-35 readout monitors: a small cue marker on a timeline just under the drawn label,
 * leaving the lower 60% of the key for the readout Companion writes from variables.
 */
const scteReadout = (marker) =>
	line(16, 31.5, 33, 31.5, C.grey, 3.5) +
	line(39, 31.5, 56, 31.5, C.grey, 3.5) +
	line(36, 27.5, 36, 34.5, marker, 2.5) +
	triDown(36, 24, 8, marker)

const full = (art, labelText, labelFill) =>
	`<g transform="translate(5.8 11) scale(0.84)">${art}</g>` + label(labelText, labelFill)

/**
 * Monitor artwork kept small in the upper middle, so the drawn ID sits above it and
 * Companion's readout text has the lower part of the key.
 */
const compact = (art, scale = 0.5, y = 17) =>
	`<g transform="translate(${36 - 36 * scale} ${y}) scale(${scale})">${art}</g>`

/** Speaker with the codec name beside it, for the audio encoder presets. */
const audioCodec = (codec) =>
	codec
		? glyph.speaker(19) + text(codec, 54, 29.5, codec.length > 3 ? 11 : 13, { family: COND, weight: 800, spacing: 0.4 })
		: glyph.speaker(36)

const cancelMark = line(10, 10, 20, 20, C.orange, 3.5) + line(20, 10, 10, 20, C.orange, 3.5)

const ICONS = {
	// outputs: Companion writes the output name underneath
	out_srt: protocol.srt(),
	out_zixi: protocol.zixi(),
	out_rtmp: protocol.tag('RTMP'),
	out_rtsp: protocol.tag('RTSP'),
	out_whip: protocol.tag('WHIP'),
	out_http: protocol.tag('HTTP'),
	out_udp: protocol.tag('UDP'),
	out_rec: protocol.tag('REC'),
	out_generic: glyph.broadcast(),
	out_start: glyph.play(),
	out_stop: glyph.stop(),
	// bulk outputs
	all_start: full(tri(30, 24, 18) + tri(44, 24, 18, C.light), 'START ALL'),
	all_stop: full(`<rect x="22" y="12" width="28" height="24" rx="5" fill="${C.orange}"/>`, 'STOP ALL'),
	// inputs: Companion writes "IN n" top right
	src_sdi: full(glyph.bnc(), 'SDI'),
	src_hdmi: full(glyph.hdmi(), 'HDMI'),
	src_tpg: full(glyph.colourBars(), 'TPG'),
	src_auto: full(glyph.auto(), 'AUTO'),
	src_cycle: glyph.swapConnectors(),
	input_signal: glyph.wave(),
	// input signal monitor: the connector in use (set by feedback), small, under the drawn "IN n"
	in_signal: compact(glyph.wave()),
	in_sdi: compact(glyph.bnc()),
	in_hdmi: compact(glyph.hdmi()),
	in_tpg: compact(glyph.colourBars()),
	// encoders: Companion writes "#id" top right
	...Object.fromEntries([4, 6, 8, 10, 12].map((m) => [`vbit_${m}`, full(glyph.videoFrame(), `${m} Mbps`)])),
	vbit_up: full(glyph.videoFrame(), '+1 Mbps', C.orange),
	vbit_down: full(glyph.videoFrame(), '−1 Mbps', C.orange),
	vbit_up_1k: full(glyph.videoFrame(), '+1 kbps', C.orange),
	vbit_down_1k: full(glyph.videoFrame(), '−1 kbps', C.orange),
	// audio encoders: speaker and codec (AAC / OPUS, or none when unknown), bitrate below
	...Object.fromEntries(
		[
			['aac', 'AAC'],
			['opus', 'OPUS'],
			['any', ''],
		].flatMap(([id, codec]) =>
			[96, 128, 192, 256].map((k) => [`abit_${id}_${k}`, full(audioCodec(codec), `${k} kbps`)]),
		),
	),
	// SCTE-35: Companion writes the SCTE-35 encoder "#id" top right
	scte_ppo_start: full(glyph.scte(C.orange), 'PPO START'),
	scte_ppo_end: full(glyph.scte(C.violet), 'PPO END'),
	...Object.fromEntries(
		[15, 30, 60, 90].map((sec) => [`scte_splice_${sec}`, full(glyph.scte(C.orange, true), `SPLICE ${sec}s`)]),
	),
	scte_cancel: full(glyph.scte(C.grey) + cancelMark, 'CANCEL'),
	scte_decode: full(glyph.scte(C.violet), 'DECODE'),
	scte_last_cue: scteReadout(C.orange),
	scte_last_segment: scteReadout(C.violet),
	// monitoring: Companion writes the reading underneath
	mon_temp: glyph.thermometer(),
	mon_power: glyph.bolt(),
	mon_device: compact(glyph.device(), 0.6, 3),
	mon_audio: compact(glyph.speaker(36), 0.6, 4),
	mon_on_air: glyph.onAir(),
	mon_outputs: full(glyph.layers(), 'OUTPUTS'),
	// device
	refresh:
		`<circle cx="36" cy="28" r="19" fill="#E6E8EC" fill-opacity="0.82"/>` +
		mark('videon', 19, 11, 34, 34) +
		label('REFRESH'),
	reboot: full(glyph.power(), 'REBOOT'),
	restart_encoder: full(glyph.restart(), 'RESTART'),
	reset_settings: full(glyph.reset(), 'RESET'),
	mon_cpu: compact(glyph.chip(), 0.55, 2),
	mon_health: compact(glyph.heartbeat(), 0.6, 3),
}

function render(body) {
	const png = new Resvg(svg(body), {
		font: { loadSystemFonts: true },
		fitTo: { mode: 'width', value: ICON_SIZE },
	})
		.render()
		.asPng()
	return Buffer.from(png)
}

const rendered = Object.fromEntries(Object.entries(ICONS).map(([name, body]) => [name, render(body)]))

// 16:9 card used in place of the live thumbnail (and across the Mosaic) while an input
// has no signal. The module letterboxes it like a real thumbnail.
const NO_INPUT_CARD =
	`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">` +
	`<rect width="320" height="180" fill="#121116"/>` +
	`<rect x="6" y="6" width="308" height="168" rx="10" fill="none" stroke="${C.slate}" stroke-width="2"/>` +
	`<rect x="122" y="30" width="76" height="52" rx="7" fill="none" stroke="${C.light}" stroke-width="5"/>` +
	line(160, 82, 160, 94, C.light, 5) +
	line(142, 96, 178, 96, C.light, 5) +
	line(118, 100, 202, 24, '#121116', 13) +
	line(118, 100, 202, 24, C.orange, 6) +
	text('NO INPUT', 160, 146, 34, { fill: C.light, weight: 800, spacing: 2 }) +
	`</svg>`
rendered.no_input_card = Buffer.from(
	new Resvg(NO_INPUT_CARD, { font: { loadSystemFonts: true }, fitTo: { mode: 'width', value: 640 } }).render().asPng(),
)

const lines = Object.entries(rendered).map(
	([name, png]) => `\t${name}: 'data:image/png;base64,${png.toString('base64')}',`,
)
writeFileSync(
	join(ROOT, 'src', 'icons.js'),
	`// Generated by scripts/build-icons.mjs. Do not edit: change the script and re-run it.\n` +
		`module.exports = {\n${lines.join('\n')}\n}\n`,
)
const bytes = Object.values(rendered).reduce((sum, png) => sum + png.length, 0)
console.log(`Wrote ${lines.length} icons to src/icons.js (${Math.round(bytes / 1024)} KB of PNG)`)

// ---- ID glyphs --------------------------------------------------------------------
// Encoder and input IDs are only known at runtime, so the module draws them into the
// icons itself from these pre-rendered glyphs (orange, top-centred, under the outline).
const SCALE = ICON_SIZE / 72
const BADGE_FONT = 10 * SCALE
const GLYPH_BOX = { width: Math.ceil(BADGE_FONT * 1.2), height: Math.ceil(BADGE_FONT * 1.3) }
const GLYPH_CHARS = '#0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZs-.'

async function renderGlyph(char) {
	const svgGlyph =
		`<svg xmlns="http://www.w3.org/2000/svg" width="${GLYPH_BOX.width}" height="${GLYPH_BOX.height}">` +
		`<text x="${GLYPH_BOX.width * 0.1}" y="${BADGE_FONT}" font-family="${SANS}" font-weight="700" font-size="${BADGE_FONT}" fill="${C.orange}">${char}</text></svg>`
	const png = new Resvg(svgGlyph, { font: { loadSystemFonts: true } }).render().asPng()
	const image = await Jimp.read(Buffer.from(png))
	const { width, height, data } = image.bitmap
	let minX = width
	let maxX = -1
	let minY = height
	let maxY = -1
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (data[(y * width + x) * 4 + 3] > 16) {
				minX = Math.min(minX, x)
				maxX = Math.max(maxX, x)
				minY = Math.min(minY, y)
				maxY = Math.max(maxY, y)
			}
		}
	}
	// Crop horizontally only, so every glyph shares the same baseline.
	image.crop({ x: minX, y: 0, w: maxX - minX + 1, h: height })
	return {
		width: maxX - minX + 1,
		top: minY,
		bottom: maxY,
		png: (await image.getBuffer('image/png')).toString('base64'),
	}
}

const glyphs = {}
for (const char of GLYPH_CHARS) glyphs[char] = await renderGlyph(char)
const capTop = Math.min(...[...'0123456789#HIN'].map((char) => glyphs[char].top))
const capBottom = Math.max(...[...'0123456789#HIN'].map((char) => glyphs[char].bottom))
const glyphLines = Object.entries(glyphs).map(
	([char, glyph]) => `		${JSON.stringify(char)}: { width: ${glyph.width}, png: '${glyph.png}' },`,
)
writeFileSync(
	join(ROOT, 'src', 'badge-glyphs.js'),
	`// Generated by scripts/build-icons.mjs. Do not edit: change the script and re-run it.\n` +
		`module.exports = {\n` +
		`\ticonSize: ${ICON_SIZE},\n` +
		`\tcapTop: ${capTop},\n` +
		`\tcapHeight: ${capBottom - capTop + 1},\n` +
		`\tspace: ${Math.round(BADGE_FONT * 0.3)},\n` +
		`\ttracking: ${Math.round(SCALE)},\n` +
		`\tglyphs: {\n${glyphLines.join('\n')}\n\t},\n}\n`,
)
console.log(`Wrote ${GLYPH_CHARS.length} ID glyphs to src/badge-glyphs.js`)

// ---- optional contact sheet ------------------------------------------------------
const previewPath = process.argv[2]
if (previewPath) {
	const names = Object.keys(rendered)
	const cols = 8
	const cell = 100
	const rows = Math.ceil(names.length / cols)
	const tiles = names
		.map((name, i) => {
			const x = (i % cols) * cell + 14
			const y = Math.floor(i / cols) * cell + 10
			return (
				`<rect x="${x}" y="${y}" width="72" height="72" rx="8" fill="${C.charcoal}"/>` +
				`<image x="${x}" y="${y}" width="72" height="72" href="data:image/png;base64,${rendered[name].toString('base64')}"/>` +
				`<text x="${x + 36}" y="${y + 86}" font-family="Menlo, monospace" font-size="8.5" fill="#bbbbbb" text-anchor="middle">${name}</text>`
			)
		})
		.join('')
	const sheet =
		`<svg xmlns="http://www.w3.org/2000/svg" width="${cols * cell}" height="${rows * cell}">` +
		`<rect width="100%" height="100%" fill="#0f0e12"/>${tiles}</svg>`
	const png = new Resvg(sheet, { font: { loadSystemFonts: true }, fitTo: { mode: 'zoom', value: 2 } }).render().asPng()
	writeFileSync(previewPath, png)
	console.log(`Wrote preview ${previewPath}`)
}
