const test = require('node:test')
const assert = require('node:assert/strict')
const { baseConfig, createInstance, startMockDevice } = require('./helpers')

const ok = (data) => ({ json: { data, result: 'ok' } })

test('a Supervisor device stays on Supervisor through brief outages', async (t) => {
	let down = false
	const device = await startMockDevice({
		'GET /api/v1/platform/info': () =>
			down ? { status: 503 } : ok({ platform_info: { identity: { device_type: 'LiveEdge Node' }, versions: {} } }),
		'GET /api/v1/host/instrumentation': ok({ snapshot: { readings: [] } }),
		'GET /api/v1/health': ok({ status: 'ok' }),
		'GET /api/v1/applications': ok([{ slug: 'videon-daemon' }]),
	})
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port), { timeoutMs: 1000, supervisorPort: device.port })
	t.after(() => instance.closeConnection())
	await instance.applyConfig()
	assert.equal(instance.hasSupervisor(), true)

	down = true
	await instance.refreshSystemInfo()
	await instance.refreshSystemInfo()
	assert.equal(instance.hasSupervisor(), true, 'two failures (e.g. a reboot) keep Supervisor')
	assert.equal(device.requests.filter((r) => r.key === 'GET /v2/system').length, 0, 'no legacy fallback meanwhile')

	down = false
	await instance.refreshSystemInfo()
	down = true
	await instance.refreshSystemInfo()
	await instance.refreshSystemInfo()
	assert.equal(instance.hasSupervisor(), true, 'a success resets the count')
	await instance.refreshSystemInfo()
	assert.equal(instance.hasSupervisor(), false, 'three failures in a row mean it is gone')
})

test('icon IDs found while a draw is running are drawn too', async () => {
	const instance = createInstance(baseConfig(1, { model: 'V2' }))
	instance.connectionOptions.drawBadges = true
	let published = 0
	instance.setPresetDefinitions = () => (published += 1)

	instance.publishPresets()
	// While that draw runs, an encoder is discovered and presets are published again.
	instance.STATE.vid_encoder_info = [{ vid_encoder_id: 91, name: 'H.264 91' }]
	instance.publishPresets()
	while (instance._drawingBadges) await new Promise((resolve) => setTimeout(resolve, 10))

	assert.ok(instance.getBadgedIcon('vbit_8', 'H.264 91'), 'the new encoder name was drawn')
	assert.equal(instance._badgeMisses.size, 0)
	assert.ok(published >= 3)
})

test('a refresh asked for during a running poll runs once that poll finishes', async (t) => {
	let hold = false
	const device = await startMockDevice({
		'GET /v2/out_streams': () => (hold ? { hang: true } : { json: { out_streams: [{ out_stream_id: 7 }] } }),
	})
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port), { timeoutMs: 300 })
	t.after(() => instance.closeConnection())
	await instance.applyConfig()

	const count = () => device.requests.filter((r) => r.key === 'GET /v2/in_channels').length
	const before = count()
	hold = true
	const running = instance.pollTick()
	await instance.pollTick({ rerun: true })
	hold = false
	await running
	const deadline = Date.now() + 2000
	while ((instance._pollingBusy || count() < before + 2) && Date.now() < deadline) {
		await new Promise((resolve) => setTimeout(resolve, 10))
	}
	assert.equal(count(), before + 2, 'the skipped refresh ran after the busy poll')
})

test('an input the device stops reporting is forgotten', async (t) => {
	let twoInputs = true
	const input = (id, hw) => ({
		json: { in_channel_id: id, input_type: { hardware: { hw_channel: hw } }, video_input: { value: 'input_sdi' } },
	})
	const device = await startMockDevice({
		'GET /v2/in_channels': () => ({
			json: { in_channels: twoInputs ? [{ in_channel_id: 32 }, { in_channel_id: 34 }] : [{ in_channel_id: 32 }] },
		}),
		'GET /v2/in_channels/32': input(32, 0),
		'GET /v2/in_channels/34': input(34, 1),
	})
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port, { model: 'V2' }))
	t.after(() => instance.closeConnection())
	await instance.applyConfig()
	assert.equal(instance.variableValues.in_channel_1_ID, 34)

	twoInputs = false
	await instance.pollTick()
	assert.equal(instance.STATE.in_channel_1_ID, undefined)
	assert.deepEqual(
		instance.getLiveInputs().map((entry) => entry.hw),
		[0],
	)
	assert.equal(instance.variableValues.in_channel_1_ID, undefined)
})

test('lists and objects are published as JSON text', async (t) => {
	const device = await startMockDevice()
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port))
	t.after(() => instance.closeConnection())
	await instance.applyConfig()

	const v = instance.variableValues
	assert.equal(v.in_channel_ids, '[1]')
	assert.equal(v.out_stream_ids, '[7]')
	assert.equal(typeof v.in_channel_0_info, 'string')
	for (const [id, value] of Object.entries(v)) {
		assert.ok(value === undefined || ['string', 'number', 'boolean'].includes(typeof value), id)
	}
})
