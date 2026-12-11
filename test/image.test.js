const test = require('node:test')
const assert = require('node:assert/strict')
const { Jimp, JimpMime, rgbaToInt } = require('jimp')
const device = require('../src/device')
const { cropMosaicTileToPng64, renderMosaic } = require('../src/image')

async function jpeg(width, height, color) {
	return new Jimp({ width, height, color }).getBuffer(JimpMime.jpeg)
}

test('mosaic draws the thumbnail on top and the audio meter below', async () => {
	const source = await jpeg(160, 90, rgbaToInt(0, 0, 255, 255))
	const mosaic = await renderMosaic(source, 288, 216, 1, 0)

	const top = mosaic.getPixelColor(144, 40)
	assert.ok(((top >>> 8) & 0xff) > 200, 'video area should be blue')
	// Left meter at full level ends in red; right meter at zero is background grey.
	const meterRow = 162 + Math.max(6, Math.round(54 * 0.2)) + 2
	const leftEnd = mosaic.getPixelColor(120, meterRow)
	assert.equal(leftEnd >>> 24, 255, 'full-scale left meter should end red')
	assert.equal(mosaic.getPixelColor(200, meterRow), rgbaToInt(27, 27, 27, 255))
})

test('mosaic tiles mask only their shared edges as plastic dividers', async () => {
	const source = await jpeg(160, 90, rgbaToInt(0, 0, 255, 255))
	const mosaic = await renderMosaic(source, 288, 216, 0, 0)
	const decode = async (row, col) =>
		Jimp.read(
			Buffer.from(
				(await cropMosaicTileToPng64(mosaic, col * 72, row * 72, 72, 72, row, col, 3, 4)).split(',')[1],
				'base64',
			),
		)

	const corner = await decode(0, 0)
	const interior = await decode(1, 1)
	assert.ok(((corner.getPixelColor(0, 0) >>> 8) & 0xff) > 200, 'outer edges stay unobscured')
	assert.equal(interior.getPixelColor(0, 36), rgbaToInt(13, 13, 15, 255), 'left shared edge is masked')
	assert.equal(interior.getPixelColor(36, 0), rgbaToInt(13, 13, 15, 255), 'top shared edge is masked')
	assert.ok(((interior.getPixelColor(36, 36) >>> 8) & 0xff) > 200, 'tile centre remains live video')
})

test('tiles share one cached mosaic render and invalidate on a new frame', async () => {
	const instance = { ...device, STATE: {}, log() {} }
	instance.resetThumbnailCache()
	instance.connection = {
		getLiveBinary: async () => ({ status: 'success', response: await jpeg(160, 90, 0xff0000ff) }),
	}

	assert.equal((await instance.refreshThumbnail()).response.changed, true)
	assert.equal((await instance.refreshThumbnail()).response.changed, false)

	const tiles = await Promise.all([0, 1, 2, 3].map((col) => instance.getThumbnailTilePng64(72, 72, 0, col)))
	assert.ok(tiles.every((png) => png.startsWith('data:image/png;base64,')))
	assert.equal([...instance._thumbnailRenderCache.keys()].filter((k) => !k.includes('tile')).length, 1)

	instance.connection = {
		getLiveBinary: async () => ({ status: 'success', response: await jpeg(160, 90, 0x00ff00ff) }),
	}
	assert.equal((await instance.refreshThumbnail()).response.changed, true)
	assert.equal(instance._thumbnailRenderCache.size, 0)
})

test('an input with no signal shows the No Input card, not its last frame', async () => {
	const decode = async (png64) => Jimp.read(Buffer.from(png64.split(',')[1], 'base64'))
	// The blue test frame; the No Input card has no pure blue anywhere.
	const isBlue = (color) => color >>> 24 < 60 && ((color >>> 16) & 0xff) < 60 && ((color >>> 8) & 0xff) > 200
	const blueFrame = await jpeg(160, 90, rgbaToInt(0, 0, 255, 255))
	let fetches = 0
	const instance = { ...device, STATE: { in_channel_0_detected: true }, log() {} }
	instance.resetThumbnailCache()
	instance.connection = {
		getLiveBinary: async () => {
			fetches++
			return { status: 'success', response: blueFrame }
		},
	}

	await instance.refreshThumbnail()
	const live = await decode(await instance.getThumbnailPng64(72, 72, 0))
	assert.ok(isBlue(live.getPixelColor(36, 36)), 'live frame is shown while there is signal')

	// Signal lost: the device keeps serving the old frame, but it is no longer fetched or shown.
	instance.STATE.in_channel_0_detected = false
	const lost = await instance.refreshThumbnail()
	assert.equal(lost.response.changed, true)
	assert.equal(fetches, 1)
	assert.equal(instance._thumbnails.has(0), false)
	assert.equal((await instance.refreshThumbnail()).response.changed, false)

	const card = await decode(await instance.getThumbnailPng64(72, 72, 0))
	assert.ok(!isBlue(card.getPixelColor(36, 36)), 'No Input card replaces the blue frame')
	const tiles = await Promise.all([0, 1, 2, 3].map((col) => instance.getThumbnailTilePng64(72, 72, 1, col)))
	assert.ok(
		tiles.every((png) => png.startsWith('data:image/png;base64,')),
		'Mosaic tiles show the card too',
	)
	const tile = await decode(tiles[1])
	assert.ok(!isBlue(tile.getPixelColor(36, 36)), 'Mosaic tile is not the frozen frame')

	// Signal back: the next frame is fetched and shown, even if the file did not change.
	instance.STATE.in_channel_0_detected = true
	assert.equal((await instance.refreshThumbnail()).response.changed, true)
	assert.equal(fetches, 2)
	const back = await decode(await instance.getThumbnailPng64(72, 72, 0))
	assert.ok(isBlue(back.getPixelColor(36, 36)))
})

test('a thumbnail reply that is not an image is ignored', async () => {
	const instance = { ...device, STATE: {}, log() {} }
	instance.resetThumbnailCache()
	instance.connection = {
		getLiveBinary: async () => ({ status: 'success', response: Buffer.from('<html>busy</html>') }),
	}

	const result = await instance.refreshThumbnail()
	assert.equal(result.status, 'failed')
	assert.equal(instance._thumbnails.has(0), false)
})
