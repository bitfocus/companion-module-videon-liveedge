const test = require('node:test')
const assert = require('node:assert/strict')
const { baseConfig, createInstance, startMockDevice } = require('./helpers')

const ok = (data) => ({ json: { data, result: 'ok' } })

/** Supervisor routes as a Node (Trogdor) on firmware 13 serves them. */
function supervisorRoutes(deviceType = 'LiveEdge Node') {
	return {
		'GET /api/v1/platform/info': ok({
			platform_info: {
				identity: {
					device_name: 'SCE Channel 1 4717-1896',
					serial_number: '4717-1896',
					mac_address: '00:25:4C:31:B7:CF',
					device_type: deviceType,
				},
				versions: { daemon_version: '13.0.1', system_version: '168', system_version_label: '168' },
				network: { interfaces: [{ name: 'eth0', ipv4_address: '10.220.200.174' }] },
			},
		}),
		'GET /api/v1/host/instrumentation': ok({
			snapshot: {
				readings: [
					{ id: 'cpu.total.temperature', kind: 'temperature', label: 'CPU package (hottest)', value: 61.94 },
					{ id: 'cpu.total.utilization', kind: 'utilization', label: 'CPU utilization', value: 54.43 },
					{ id: 'thermal.zone.thermal_zone25', kind: 'temperature', label: 'eMMC', value: 57 },
				],
			},
		}),
		'GET /api/v1/health': ok({ status: 'degraded', warnings: ['ntp_unsynchronized'] }),
		'GET /api/v1/applications': ok([{ slug: 'videon-daemon' }, { slug: 'videon-cloud' }]),
		'GET /v1/health': { json: { som_temp_c: 34.1, '12v_w': 16.544 } },
		'POST /api/v1/host/reboot': ok({}),
		'POST /api/v1/host/reset-settings': ok({}),
		'POST /api/v1/host/factoryreset': ok({}),
		'POST /api/v1/host/poweroff': ok({}),
		'POST /api/v1/applications/videon-daemon/restart': { status: 202, json: { data: { job_id: 'j1' }, result: 'ok' } },
	}
}

async function connect(t, routes, config = {}) {
	const device = await startMockDevice(routes)
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port, config), { timeoutMs: 1000, supervisorPort: device.port })
	t.after(() => instance.closeConnection())
	await instance.applyConfig()
	return { device, instance }
}

const context = { parseVariablesInString: async (text) => text }
const posts = (device, path) => device.requests.filter((r) => r.key === `POST ${path}`)

test('Node on Supervisor firmware: identity, versions, CPU temperature and health', async (t) => {
	const { instance } = await connect(t, supervisorRoutes())
	const v = instance.variableValues

	assert.equal(instance.hasSupervisor(), true)
	assert.equal(v.device_name, 'SCE Channel 1 4717-1896')
	assert.equal(v.serial_number, '4717-1896')
	assert.equal(v.mac_address, '00:25:4C:31:B7:CF')
	assert.equal(v.device_type, 'LiveEdge Node')
	assert.equal(v.firmware_version, '13.0.1')
	assert.equal(v.cpu_temperature, '61.9')
	assert.equal(v.cpu_percent, '54.4')
	assert.equal(v.healthInfoSomTemp, '61.9', 'a Node reports its CPU package temperature')
	assert.equal(v.health_status, 'Degraded')
	assert.equal(v.health_warnings, 'ntp_unsynchronized')
})

test('Max on Supervisor firmware: SoC temperature and power from hardware health', async (t) => {
	const { instance } = await connect(t, supervisorRoutes('LiveEdge Max V2'), { model: 'V2' })

	assert.equal(instance.variableValues.healthInfoSomTemp, '34.1')
	assert.equal(instance.variableValues.healthInfo12vW, '16.5')
})

test('a Max set to the Node model is called out by its real device type', async (t) => {
	const { instance } = await connect(t, supervisorRoutes('LiveEdge Max V2'), { model: 'V0' })
	assert.ok(instance.logs.some((l) => l.level === 'warn' && /LiveEdge Max V2 but Model is set to Node/.test(l.message)))
})

test('reboot and application restart go through Supervisor', async (t) => {
	const { device, instance } = await connect(t, supervisorRoutes())
	const actions = instance.actionDefinitions

	await actions.ResetDevice.callback({ options: {} }, context)
	assert.equal(posts(device, '/api/v1/host/reboot').length, 1)
	assert.equal(device.requests.filter((r) => r.key === 'GET /cgi-bin/reboot.cgi').length, 0)

	await actions.RestartApplication.callback({ options: { slug: 'videon-daemon' } }, context)
	assert.equal(posts(device, '/api/v1/applications/videon-daemon/restart').length, 1)
	assert.deepEqual(
		actions.RestartApplication.options[0].choices.map((choice) => choice.id),
		['videon-daemon', 'videon-cloud'],
	)
})

test('reset, factory reset and power off need the confirmation box', async (t) => {
	const { device, instance } = await connect(t, supervisorRoutes())
	const actions = instance.actionDefinitions

	for (const [id, path] of [
		['ResetSettings', '/api/v1/host/reset-settings'],
		['FactoryReset', '/api/v1/host/factoryreset'],
		['PowerOff', '/api/v1/host/poweroff'],
	]) {
		await actions[id].callback({ options: { confirm: false } }, context)
		assert.equal(posts(device, path).length, 0, `${id} must not run unconfirmed`)
		await actions[id].callback({ options: { confirm: true } }, context)
		assert.equal(posts(device, path).length, 1, `${id} runs when confirmed`)
	}
})

test('the access token is sent to Supervisor only', async (t) => {
	let supervisorAuth
	let legacyAuth
	const routes = supervisorRoutes()
	const platformInfo = routes['GET /api/v1/platform/info']
	routes['GET /api/v1/platform/info'] = (req) => {
		supervisorAuth = req.headers.authorization
		return platformInfo
	}
	routes['GET /v2/out_streams'] = (req) => {
		legacyAuth = req.headers.authorization
		return { json: { out_streams: [] } }
	}
	await connect(t, routes, { supervisor_token: 'vsat_123' })

	assert.equal(supervisorAuth, 'Bearer vsat_123')
	assert.equal(legacyAuth, undefined)
})

test('older firmware without Supervisor keeps the legacy endpoints and explains the new actions', async (t) => {
	const { device, instance } = await connect(t, {})

	assert.equal(instance.hasSupervisor(), false)
	assert.equal(instance.variableValues.device_name, 'node-1', 'legacy /v2/system still used')
	await instance.actionDefinitions.ResetSettings.callback({ options: { confirm: true } }, context)
	assert.equal(posts(device, '/api/v1/host/reset-settings').length, 0)
	assert.ok(instance.logs.some((l) => l.level === 'error' && /needs Videon Supervisor/.test(l.message)))
})

test('a reboot request the device never answers still counts as a reboot', async (t) => {
	const routes = supervisorRoutes()
	routes['POST /api/v1/host/reboot'] = { hang: true }
	const { instance } = await connect(t, routes)

	await instance.actionDefinitions.ResetDevice.callback({ options: {} }, context)
	assert.equal(instance.status, 'connecting')
	assert.ok(!instance.logs.some((l) => l.level === 'error'))
	assert.ok(instance.logs.some((l) => /stopped answering as it restarts/.test(l.message)))
})
