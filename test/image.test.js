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
