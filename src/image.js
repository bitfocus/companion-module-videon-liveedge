const { Jimp, JimpMime, ResizeStrategy, rgbaToInt } = require('jimp')

const BLACK = rgbaToInt(0, 0, 0, 255)
const METER_BACKGROUND = rgbaToInt(27, 27, 27, 255)
const METER_GREEN = rgbaToInt(32, 211, 74, 255)
const METER_YELLOW = rgbaToInt(255, 204, 0, 255)
const METER_RED = rgbaToInt(255, 59, 48, 255)
const METER_FRAME = rgbaToInt(55, 55, 55, 255)
const METER_SEGMENTS = 18
const MOSAIC_MULLION = rgbaToInt(13, 13, 15, 255)
const MOSAIC_MULLION_HIGHLIGHT = rgbaToInt(67, 67, 71, 255)

function clamp(value, min, max) {
	return Math.min(max, Math.max(min, value))
}

/** Map a dB value onto 0..1 for the meter. Non-numeric input reads as silence. */
function normalizeMeterLevel(dbValue, minDb = -60, maxDb = 0) {
	if (dbValue === '' || dbValue === null || dbValue === undefined) return 0
	const numeric = Number(dbValue)
	if (!Number.isFinite(numeric)) return 0
	return (clamp(numeric, minDb, maxDb) - minDb) / (maxDb - minDb)
}

function createImage(width, height, color = BLACK) {
	return new Jimp({ width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)), color })
}

/** Fill a rectangle by writing the bitmap directly (setPixelColor per pixel is slow). */
function fillRect(image, x, y, width, height, color) {
	const { bitmap } = image
	const startX = Math.max(0, Math.round(x))
	const startY = Math.max(0, Math.round(y))
	const endX = Math.min(bitmap.width, Math.round(x + width))
	const endY = Math.min(bitmap.height, Math.round(y + height))
	if (endX <= startX || endY <= startY) return

	const r = (color >>> 24) & 0xff
	const g = (color >>> 16) & 0xff
	const b = (color >>> 8) & 0xff
	const a = color & 0xff
	const data = bitmap.data

	for (let py = startY; py < endY; py++) {
		let idx = (py * bitmap.width + startX) * 4
		for (let px = startX; px < endX; px++, idx += 4) {
			data[idx] = r
			data[idx + 1] = g
			data[idx + 2] = b
			data[idx + 3] = a
		}
	}
}

function drawAudioMeter(image, x, y, width, height, level) {
	const segmentGap = Math.max(1, Math.round(width * 0.01))
	const segmentWidth = Math.max(2, Math.floor((width - (METER_SEGMENTS - 1) * segmentGap) / METER_SEGMENTS))
	const activeSegments = Math.round(level * METER_SEGMENTS)

	fillRect(image, x - 4, y - 4, width + 8, height + 8, METER_FRAME)
	fillRect(image, x, y, width, height, METER_BACKGROUND)

	for (let i = 0; i < METER_SEGMENTS; i++) {
		let fill = METER_BACKGROUND
		if (i < activeSegments) {
			if (i >= METER_SEGMENTS - 3) fill = METER_RED
			else if (i >= METER_SEGMENTS - 7) fill = METER_YELLOW
			else fill = METER_GREEN
		}

		fillRect(image, x + i * (segmentWidth + segmentGap), y, segmentWidth, height, fill)
	}
}

function drawAudioOverlay(image, y, height, leftLevel, rightLevel) {
	const overlayWidth = image.bitmap.width
	const outerPaddingX = Math.max(16, Math.round(overlayWidth * 0.045))
	const meterGap = Math.max(18, Math.round(overlayWidth * 0.05))
	const channelWidth = Math.floor((overlayWidth - outerPaddingX * 2 - meterGap) / 2)
	const meterHeight = Math.max(8, Math.round(height * 0.28))
	const meterTop = y + Math.max(6, Math.round(height * 0.2))

	drawAudioMeter(image, outerPaddingX, meterTop, channelWidth, meterHeight, leftLevel)
	drawAudioMeter(image, outerPaddingX + channelWidth + meterGap, meterTop, channelWidth, meterHeight, rightLevel)
}

async function toPng64(image) {
	const buffer = await image.getBuffer(JimpMime.png)
	return `data:image/png;base64,${buffer.toString('base64')}`
}

/** Letterbox the source JPEG into a width x height PNG. */
async function renderContained(sourceBuffer, width, height) {
	const image = await Jimp.read(sourceBuffer)
	image.background = BLACK
	image.contain({ w: width, h: height, mode: ResizeStrategy.BILINEAR })
	return toPng64(image)
}

/**
 * Render the full mosaic: the thumbnail fitted to the top, with a two-channel
 * audio meter in the unused band below it. Returns null for an empty image.
 */
async function renderMosaic(sourceBuffer, mosaicWidth, mosaicHeight, leftLevel, rightLevel) {
	const sourceImage = await Jimp.read(sourceBuffer)
	const { width: sourceWidth, height: sourceHeight } = sourceImage.bitmap
	if (!sourceWidth || !sourceHeight) return null

	const sourceAspect = sourceWidth / sourceHeight
	let fittedWidth = mosaicWidth
	let fittedHeight = Math.round(fittedWidth / sourceAspect)
	if (fittedHeight > mosaicHeight) {
		fittedHeight = mosaicHeight
		fittedWidth = Math.round(fittedHeight * sourceAspect)
	}

	sourceImage.resize({ w: fittedWidth, h: fittedHeight, mode: ResizeStrategy.BILINEAR })

	const mosaic = createImage(mosaicWidth, mosaicHeight)
	mosaic.composite(sourceImage, Math.floor((mosaicWidth - fittedWidth) / 2), 0)
	drawAudioOverlay(mosaic, fittedHeight, Math.max(1, mosaicHeight - fittedHeight), leftLevel, rightLevel)
	return mosaic
}

function cropToPng64(mosaic, x, y, w, h) {
	return toPng64(mosaic.clone().crop({ x, y, w, h }))
}

/** Add the visible plastic divider on edges shared with adjacent mosaic buttons. */
function maskMosaicInteriorEdges(image, row, col, totalRows, totalCols) {
	const { width, height } = image.bitmap
	const thickness = Math.max(1, Math.min(8, Math.round(Math.min(width, height) * 0.03)))

	if (col > 0) {
		fillRect(image, 0, 0, thickness, height, MOSAIC_MULLION)
		fillRect(image, thickness - 1, 0, 1, height, MOSAIC_MULLION_HIGHLIGHT)
	}
	if (col < totalCols - 1) {
		fillRect(image, width - thickness, 0, thickness, height, MOSAIC_MULLION)
		fillRect(image, width - thickness, 0, 1, height, MOSAIC_MULLION_HIGHLIGHT)
	}
	if (row > 0) {
		fillRect(image, 0, 0, width, thickness, MOSAIC_MULLION)
		fillRect(image, 0, thickness - 1, width, 1, MOSAIC_MULLION_HIGHLIGHT)
	}
	if (row < totalRows - 1) {
		fillRect(image, 0, height - thickness, width, thickness, MOSAIC_MULLION)
		fillRect(image, 0, height - thickness, width, 1, MOSAIC_MULLION_HIGHLIGHT)
	}
}

async function cropMosaicTileToPng64(mosaic, x, y, w, h, row, col, totalRows, totalCols) {
	const tile = mosaic.clone().crop({ x, y, w, h })
	maskMosaicInteriorEdges(tile, row, col, totalRows, totalCols)
	return toPng64(tile)
}

const BADGE_GLYPHS = require('./badge-glyphs')

/** Where the ID's capital letters start, in 72 px button units: under the icon's glass outline. */
const BADGE_CAP_TOP = 6.5
/** Widest a label may be, in 72 px units: inside the glass outline with a little margin. */
const BADGE_MAX_WIDTH = 52
const decodedGlyphs = new Map()

async function glyphImage(char) {
	if (!decodedGlyphs.has(char)) {
		const glyph = BADGE_GLYPHS.glyphs[char]
		decodedGlyphs.set(char, glyph ? Jimp.read(Buffer.from(glyph.png, 'base64')) : Promise.resolve(null))
	}
	return decodedGlyphs.get(char)
}

const decodedIcons = new Map()

/** Decode each base icon once; several IDs are drawn onto the same icon. */
function decodedIcon(iconDataUrl) {
	if (!decodedIcons.has(iconDataUrl)) {
		decodedIcons.set(iconDataUrl, Jimp.read(Buffer.from(iconDataUrl.split(',')[1], 'base64')))
	}
	return decodedIcons.get(iconDataUrl)
}

/**
 * Draw `text` (an encoder or input ID) centred along the top of an icon data URL.
 * Returns the new data URL, or null when the text uses a character without a glyph.
 */
async function drawBadge(iconDataUrl, text) {
	const chars = [...String(text)]
	if (chars.length === 0 || chars.some((char) => char !== ' ' && !BADGE_GLYPHS.glyphs[char])) return null

	const icon = (await decodedIcon(iconDataUrl)).clone()
	const scale = icon.bitmap.width / 72
	const { tracking, space, capTop } = BADGE_GLYPHS
	const pieces = await Promise.all(chars.map((char) => (char === ' ' ? null : glyphImage(char))))
	const widths = pieces.map((piece) => (piece ? piece.bitmap.width : space))
	const total = widths.reduce((sum, width) => sum + width, 0) + tracking * (chars.length - 1)

	// Lay the glyphs out on a strip, then shrink the strip if it would run past the outline.
	const strip = new Jimp({ width: Math.max(1, total), height: pieces.find(Boolean)?.bitmap.height || 1, color: 0 })
	let x = 0
	pieces.forEach((piece, index) => {
		if (piece) strip.composite(piece, x, 0)
		x += widths[index] + tracking
	})
	const maxWidth = Math.round(BADGE_MAX_WIDTH * scale)
	const fit = Math.min(1, maxWidth / total)
	if (fit < 1) strip.resize({ w: Math.round(total * fit), h: Math.round(strip.bitmap.height * fit) })

	const left = Math.round((icon.bitmap.width - strip.bitmap.width) / 2)
	const top = Math.round(BADGE_CAP_TOP * scale - capTop * fit)
	icon.composite(strip, left, top)
	return toPng64(icon)
}

module.exports = {
	drawBadge,
	cropMosaicTileToPng64,
	cropToPng64,
	normalizeMeterLevel,
	renderContained,
	renderMosaic,
}
