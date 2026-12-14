const test = require('node:test')
const assert = require('node:assert/strict')
const { Jimp, JimpMime } = require('jimp')
const { baseConfig, createInstance } = require('./helpers')

/** A connection stand-in serving /live files from `files` and recording every path. */
function fakeLiveConnection(files) {
	const requested = []
	const serve = async (path) => {
		requested.push(path)
		return path in files ? { status: 'success', response: files[path] } : { status: 'failed', response: '404' }
	}
	return { requested, getLive: serve, getLiveBinary: serve }
}

const levels = (db) => ({
	audio_levels: [
		{ channel_num: 1, max_hold_db_200ms: db, max_hold_db_5s: db },
		{ channel_num: 2, max_hold_db_200ms: db, max_hold_db_5s: db },
	],
})

async function jpeg(color) {
	return new Jimp({ width: 160, height: 90, color }).getBuffer(JimpMime.jpeg)
}

function maxInstance() {
	const instance = createInstance(baseConfig(1, { model: 'V2' }))
	instance.STATE.in_channel_0_ID = 32
	instance.STATE.in_channel_1_ID = 48
	return instance
}

test('Node uses the plain live file names', async () => {
	const instance = createInstance(baseConfig(1, { model: 'V0' }))
	instance.connection = fakeLiveConnection({ '/audio_levels.json': levels(-20) })

	await instance.refreshAudioLevels()
	assert.deepEqual(instance.connection.requested, ['/audio_levels.json'])
	assert.equal(instance.STATE.audio_level_ch1_db_200ms, '-20.0')
})

test('Max fetches audio levels per input by in_channel_id', async () => {
	const instance = maxInstance()
	instance.connection = fakeLiveConnection({
		'/audio_levels32.json': levels(-10),
		'/audio_levels48.json': levels(-30),
	})

	const result = await instance.refreshAudioLevels()
	assert.equal(result.status, 'success')
	assert.deepEqual(instance.connection.requested.sort(), ['/audio_levels32.json', '/audio_levels48.json'])
	// Input 0 keeps feeding the original variables, and both inputs get prefixed ones.
	assert.equal(instance.STATE.audio_level_ch1_db_200ms, '-10.0')
	assert.equal(instance.STATE.in_channel_0_audio_level_ch1_db_200ms, '-10.0')
	assert.equal(instance.STATE.in_channel_1_audio_level_ch1_db_200ms, '-30.0')
	assert.equal(instance.STATE.in_channel_1_audio_level_summary, 'CH1: -30.0 dB | CH2: -30.0 dB')
})

test('every audio level value the module stores is a published variable', async () => {
	const instance = maxInstance()
	let definitions = []
	instance.setVariableDefinitions = (list) => (definitions = list)
	instance.updateVariableDefinitions()
	const published = new Set(definitions.map((definition) => definition.variableId))
	instance.connection = fakeLiveConnection({
		'/audio_levels32.json': levels(-10),
		'/audio_levels48.json': levels(-30),
	})

	await instance.refreshAudioLevels()
	const stored = Object.keys(instance.STATE).filter((key) => key.includes('audio_level'))
	assert.ok(stored.includes('in_channel_1_audio_levels'))
	assert.deepEqual(
		stored.filter((key) => !published.has(key)),
		[],
	)
})

test('Max thumbnails are fetched and rendered per input', async () => {
	const instance = maxInstance()
	const red = await jpeg(0xff0000ff)
	const blue = await jpeg(0x0000ffff)
	instance.connection = fakeLiveConnection({ '/CurrentThumb32.jpg': red, '/CurrentThumb48.jpg': blue })

	const result = await instance.refreshThumbnail()
	assert.deepEqual(result, { status: 'success', response: { changed: true, inputs: 2 } })
	assert.deepEqual(instance.connection.requested.sort(), ['/CurrentThumb32.jpg', '/CurrentThumb48.jpg'])

	const input0 = await instance.getThumbnailPng64(72, 72, '0')
	const input1 = await instance.getThumbnailPng64(72, 72, '1')
	assert.ok(input0 && input1)
	assert.notEqual(input0, input1)
	assert.ok(await instance.getThumbnailTilePng64(72, 72, 0, 0, 3, 4, '1'))

	assert.equal((await instance.refreshThumbnail()).response.changed, false)
})

test('Max skips inputs that have not been discovered yet', async () => {
	const instance = createInstance(baseConfig(1, { model: 'V1' }))
	instance.STATE.in_channel_0_ID = 32
	instance.connection = fakeLiveConnection({ '/CurrentThumb32.jpg': await jpeg(0xff0000ff) })

	await instance.refreshThumbnail()
	assert.deepEqual(instance.connection.requested, ['/CurrentThumb32.jpg'])
	assert.equal(await instance.getThumbnailPng64(72, 72, '1'), null)
})

test('audio threshold feedback and presets follow the selected input', async () => {
	const instance = maxInstance()
	instance.STATE.in_channel_1_audio_level_ch1_db_200ms = '-20.0'
	instance.updateFeedbacks()
	const feedback = instance.feedbackDefinitions.AudioLevelAboveThreshold
	const context = { parseVariablesInString: async (text) => text }

	const options = { channel: '1', window: '200ms', threshold: '-40' }
	assert.equal(await feedback.callback({ options: { ...options, hw: '0' } }, context), false)
	assert.equal(await feedback.callback({ options: { ...options, hw: '1' } }, context), true)
	// Saved feedbacks from 2.1.0 have no `hw` option and must keep reading input 0.
	assert.equal(await feedback.callback({ options }, context), false)

	const presets = instance.presets()
	assert.ok(presets.thumbnail_tile_0_0, 'input 0 keeps the original preset ids')
	assert.equal(presets.thumbnail_in1_tile_0_0.feedbacks[0].options.hw, '1')
	assert.ok(presets.audioLevelMonitor_in1)
})

test('a Max connection left on the Node model still finds per-input thumbnails', async () => {
	const instance = createInstance(baseConfig(1, { model: 'V0' }))
	instance.STATE.in_channel_ids = [32, 48]
	instance.STATE.in_channel_0_ID = 32
	instance.STATE.in_channel_1_ID = 48
	instance.connection = fakeLiveConnection({
		'/CurrentThumb32.jpg': await jpeg(0xff0000ff),
		'/CurrentThumb48.jpg': await jpeg(0x0000ffff),
	})

	const result = await instance.refreshThumbnail()
	assert.equal(result.response.inputs, 2)
	assert.deepEqual(instance.connection.requested.sort(), ['/CurrentThumb32.jpg', '/CurrentThumb48.jpg'])
})

test('falls back to the other name on 404 and remembers the one that worked', async () => {
	// Node model, one discovered input, but the device only serves the per-input name.
	const instance = createInstance(baseConfig(1, { model: 'V0' }))
	instance.STATE.in_channel_ids = [32]
	instance.STATE.in_channel_0_ID = 32
	instance.connection = fakeLiveConnection({ '/CurrentThumb32.jpg': await jpeg(0xff0000ff) })

	assert.equal((await instance.refreshThumbnail()).status, 'success')
	assert.deepEqual(instance.connection.requested, ['/CurrentThumb.jpg', '/CurrentThumb32.jpg'])

	instance.connection.requested.length = 0
	await instance.refreshThumbnail()
	assert.deepEqual(instance.connection.requested, ['/CurrentThumb32.jpg'])

	// And the reverse: Max model on a device that only has the plain file.
	const node = createInstance(baseConfig(1, { model: 'V2' }))
	node.STATE.in_channel_0_ID = 23
	node.connection = fakeLiveConnection({ '/audio_levels.json': levels(-12) })
	assert.equal((await node.refreshAudioLevels()).status, 'success')
	assert.deepEqual(node.connection.requested, ['/audio_levels23.json', '/audio_levels.json'])
	assert.equal(node.STATE.audio_level_ch1_db_200ms, '-12.0')
})

test('does not try other names when the device is unreachable', async () => {
	const instance = maxInstance()
	const requested = []
	instance.connection = {
		getLiveBinary: async (path) => {
			requested.push(path)
			return { status: 'failed', response: 'Request timed out' }
		},
	}

	assert.equal((await instance.refreshThumbnail()).status, 'failed')
	assert.deepEqual(requested.sort(), ['/CurrentThumb32.jpg', '/CurrentThumb48.jpg'])
})

test('thumbnail feedbacks still return an image when Companion sends no button size', async () => {
	// Companion 5.x only sends feedback.image to buttons with the deprecated Image Buffers override.
	const instance = maxInstance()
	instance.connection = fakeLiveConnection({
		'/CurrentThumb32.jpg': await jpeg(0xff0000ff),
		'/CurrentThumb48.jpg': await jpeg(0x0000ffff),
	})
	await instance.refreshThumbnail()
	instance.updateFeedbacks()
	const { LiveThumbnailImage, LiveThumbnailTileImage } = instance.feedbackDefinitions

	const whole = await LiveThumbnailImage.callback({ options: { hw: '0' } })
	assert.match(whole.png64, /^data:image\/png;base64,/)

	const tile = await LiveThumbnailTileImage.callback({ options: { hw: '1', row: '1', col: '2' } })
	assert.match(tile.png64, /^data:image\/png;base64,/)

	// With a size, the image is rendered at that size.
	const sized = await LiveThumbnailImage.callback({ options: { hw: '0' }, image: { width: 72, height: 58 } })
	const { Jimp } = require('jimp')
	const decoded = await Jimp.read(Buffer.from(sized.png64.split(',')[1], 'base64'))
	assert.deepEqual([decoded.bitmap.width, decoded.bitmap.height], [72, 58])
	const unsized = await Jimp.read(Buffer.from(whole.png64.split(',')[1], 'base64'))
	assert.deepEqual([unsized.bitmap.width, unsized.bitmap.height], [144, 144])
})
