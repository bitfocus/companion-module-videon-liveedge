const test = require('node:test')
const assert = require('node:assert/strict')
const Max = require('../src/Max')
const { InstanceStatus, baseConfig, createInstance, startMockDevice, waitFor } = require('./helpers')

const logger = { log() {}, updateStatus() {} }

test('client parses JSON, 204, text and HTTP errors into the common result shape', async (t) => {
	const device = await startMockDevice({
		'GET /v2/json': { json: { a: 1 } },
		'GET /v2/empty': { status: 204 },
		'GET /v2/text': { text: 'hello' },
		'GET /v2/broken': { status: 500 },
	})
	t.after(device.close)
	const client = new Max(logger, { host: '127.0.0.1', port: device.port })

	assert.deepEqual(await client.get('/json'), { status: 'success', response: { a: 1 } })
	assert.deepEqual(await client.get('/empty'), { status: 'success', response: null })
	assert.deepEqual(await client.get('/text'), { status: 'success', response: 'hello' })
	const broken = await client.get('/broken')
	assert.equal(broken.status, 'failed')
	assert.match(broken.response, /500/)
})

test('client times out against a host that never answers', async (t) => {
	const device = await startMockDevice({ 'GET /v2/slow': { hang: true } })
	t.after(device.close)
	const client = new Max(logger, { host: '127.0.0.1', port: device.port }, { timeoutMs: 100 })

	const started = Date.now()
	const result = await client.get('/slow')
	assert.deepEqual(result, { status: 'failed', response: 'Request timed out' })
	assert.ok(Date.now() - started < 1000)
})

test('destroy aborts in-flight requests immediately', async (t) => {
	const device = await startMockDevice({ 'GET /v2/slow': { hang: true } })
	t.after(device.close)
	const client = new Max(logger, { host: '127.0.0.1', port: device.port }, { timeoutMs: 10000 })

	const pending = client.get('/slow')
	setTimeout(() => client.destroy(), 20)
	assert.equal((await pending).status, 'failed')
	assert.equal((await client.get('/anything')).response, 'Connection closed')
})

test('client authenticates once and retries on 401', async (t) => {
	let loggedIn = false
	let logins = 0
	const device = await startMockDevice({
		'POST /v2/authenticator/login': () => {
			logins += 1
			loggedIn = true
			return { json: { login: 'success' }, headers: { 'Set-Cookie': 'session=abc' } }
		},
		'GET /v2/secure': (req) =>
			loggedIn && req.headers.cookie === 'session=abc' ? { json: { ok: true } } : { status: 401 },
	})
	t.after(device.close)
	const client = new Max(logger, {
		host: '127.0.0.1',
		port: device.port,
		auth_required: true,
		auth_password: 'pw',
	})

	const results = await Promise.all([client.get('/secure'), client.get('/secure')])
	assert.deepEqual(
		results.map((r) => r.response),
		[{ ok: true }, { ok: true }],
	)
	assert.equal(logins, 1)
})

test('connects, publishes variables and generates choices from discovery', async (t) => {
	const device = await startMockDevice()
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port))
	t.after(() => instance.closeConnection())

	await instance.applyConfig()
	assert.equal(instance.status, InstanceStatus.Ok)
	assert.equal(instance.variableValues.device_ip, '127.0.0.1')
	assert.equal(instance.variableValues.module_version, require('../package.json').version)
	assert.equal(instance.variableValues.in_channel_0_detected_format, 'FORMAT_1080p30')
	assert.equal(instance.variableValues.device_name, 'node-1')
	assert.deepEqual(instance.actionDefinitions.StartSpecificOutput.options[0].choices, [
		{ id: '7', label: 'YouTube (7)' },
	])
	// Video encoder id 0 must still produce a usable choice.
	assert.equal(instance.actionDefinitions.SetVideoEncoderBitrate.options[0].default, '0')
})

test('IP can be changed while the original host is unreachable', async (t) => {
	const dead = await startMockDevice({ 'GET /v2/in_channels': { hang: true } })
	const alive = await startMockDevice()
	t.after(dead.close)
	t.after(alive.close)

	const instance = createInstance(baseConfig(dead.port), { timeoutMs: 5000 })
	t.after(() => instance.closeConnection())

	// The first connection hangs; applyConfig must not wait for it.
	const firstAttempt = instance.applyConfig()
	assert.equal(instance.status, InstanceStatus.Connecting)

	const started = Date.now()
	await instance.applyConfig(baseConfig(alive.port))
	assert.ok(Date.now() - started < 1000, 'new config should apply without waiting for the dead host')
	assert.equal(instance.status, InstanceStatus.Ok)
	assert.match(instance.connection.baseUrl, new RegExp(`:${alive.port}/`))

	// The superseded attempt finishes without overriding the new connection's status.
	await firstAttempt
	assert.equal(instance.status, InstanceStatus.Ok)
})

test('failed startup schedules a reconnect and recovers when the device appears', async (t) => {
	let online = false
	const device = await startMockDevice({
		'GET /v2/out_streams': () => (online ? { json: { out_streams: [] } } : { status: 503 }),
	})
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port))
	t.after(() => instance.closeConnection())

	await instance.applyConfig()
	assert.equal(instance.status, InstanceStatus.ConnectionFailure)
	assert.ok(instance._reconnectTimer, 'a reconnect should be scheduled')

	online = true
	await waitFor(() => instance.status === InstanceStatus.Ok, 5000)
})

test('reconfiguring clears the previous device state and timers', async (t) => {
	const device = await startMockDevice()
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port, { enable_polling: true, polling_rate: 50 }))
	t.after(() => instance.closeConnection())

	await instance.applyConfig()
	assert.ok(instance.pollingInterval)
	assert.equal(instance.STATE.out_stream_ids.length, 1)

	instance.applyConfig({ ...instance.config, host: '' })
	assert.equal(instance.status, InstanceStatus.BadConfig)
	assert.equal(instance.pollingInterval, undefined)
	assert.deepEqual(instance.STATE.out_stream_ids, [])
	assert.equal(instance.connection, null)
})

test('polling is single-flight and Poll Now works with polling disabled', async (t) => {
	const device = await startMockDevice()
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port))
	t.after(() => instance.closeConnection())
	await instance.applyConfig()

	const before = device.requests.filter((r) => r.key === 'GET /v2/out_streams').length
	await Promise.all([instance.pollTick(), instance.pollTick(), instance.pollTick()])
	const after = device.requests.filter((r) => r.key === 'GET /v2/out_streams').length
	assert.equal(after - before, 1)

	await instance.actionDefinitions.PollNow.callback({ options: {} })
	assert.ok(device.requests.filter((r) => r.key === 'GET /v2/out_streams').length > after)
})

test('three consecutive poll failures raise ConnectionFailure, success recovers', async (t) => {
	let failing = false
	const device = await startMockDevice({
		'GET /v2/in_channels': () => (failing ? { status: 500 } : { json: { in_channels: [] } }),
	})
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port))
	t.after(() => instance.closeConnection())
	await instance.applyConfig()

	failing = true
	await instance.pollTick()
	assert.equal(instance.status, InstanceStatus.Warning)
	await instance.pollTick()
	await instance.pollTick()
	assert.equal(instance.status, InstanceStatus.ConnectionFailure)

	failing = false
	await instance.pollTick()
	assert.equal(instance.status, InstanceStatus.Ok)
})

test('warns when a multi-input device is configured as a Node', async (t) => {
	const device = await startMockDevice({
		'GET /v2/in_channels': { json: { in_channels: [{ in_channel_id: 1 }, { in_channel_id: 2 }] } },
	})
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port, { model: 'V0' }))
	t.after(() => instance.closeConnection())

	await instance.applyConfig()
	assert.ok(instance.logs.some((l) => l.level === 'warn' && /Model is set to Node/.test(l.message)))
})
