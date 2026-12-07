const http = require('http')
const { InstanceStatus } = require('@companion-module/base')

const variables = require('../src/variables')
const polling = require('../src/polling')
const actions = require('../src/actions')
const presets = require('../src/presets')
const feedbacks = require('../src/feedbacks')
const device = require('../src/device')
const lifecycle = require('../src/lifecycle')

/**
 * Start a mock LiveEdge on 127.0.0.1. `routes` maps "METHOD /path" to a handler
 * `(req, body) => ({ status, json, text, buffer, hang })`.
 */
async function startMockDevice(routes = {}) {
	const requests = []
	const server = http.createServer((req, res) => {
		let body = ''
		req.on('data', (chunk) => (body += chunk))
		req.on('end', () => {
			const key = `${req.method} ${req.url}`
			requests.push({ key, body })
			const handler = routes[key] ?? defaultRoutes[key]
			const reply = typeof handler === 'function' ? handler(req, body) : handler
			if (!reply) {
				res.writeHead(404).end()
				return
			}
			if (reply.hang) return
			res.writeHead(reply.status ?? 200, reply.headers)
			if (reply.json !== undefined) res.end(JSON.stringify(reply.json))
			else res.end(reply.buffer ?? reply.text ?? '')
		})
	})
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
	return {
		port: server.address().port,
		requests,
		close: () =>
			new Promise((resolve) => {
				server.closeAllConnections?.()
				server.close(resolve)
			}),
	}
}

const defaultRoutes = {
	'GET /v2/in_channels': { json: { in_channels: [{ in_channel_id: 1 }] } },
	'GET /v2/in_channels/1': {
		json: {
			in_channel_id: 1,
			input_type: { hardware: { hw_channel: 0 } },
			video_input: { value: 'input_sdi', detected_format: { value: 'FORMAT_1080p30' } },
		},
	},
	'GET /v2/encoders': { json: { vid_encoders: [{ vid_encoder_id: 0 }], aud_encoders: [], data_encoders: [] } },
	'GET /v2/encoders/vid_encoders/0': { json: { name: 'Main', bitrate: { value: 5000 } } },
	'GET /v2/out_streams': { json: { out_streams: [{ out_stream_id: 7 }] } },
	'GET /v2/out_streams/7': { json: { name: 'YouTube', enable: true, status: { message: 'Running' } } },
	'GET /v2/system': { json: { device_name: 'node-1', mac_address: 'aa:bb' } },
}

/** A Companion instance stand-in built from the same mixins as index.js. */
function createInstance(config, options = { timeoutMs: 300 }) {
	// Drawing icon IDs is CPU-heavy; tests that check it call drawMissingBadges() themselves.
	const connectionOptions = { drawBadges: false, ...options }
	const instance = {
		...variables,
		...polling,
		...actions,
		...feedbacks,
		...device,
		...lifecycle,
		connection: null,
		connectionOptions,
		_pollingBusy: false,
		_thumbnailBusy: false,
		statuses: [],
		logs: [],
		variableValues: {},
		actionDefinitions: {},
		log(level, message) {
			this.logs.push({ level, message })
		},
		updateStatus(status, message) {
			this.statuses.push({ status, message })
		},
		get status() {
			return this.statuses.at(-1)?.status
		},
		setVariableDefinitions() {},
		setVariableValues(values) {
			Object.assign(this.variableValues, values)
		},
		setActionDefinitions(definitions) {
			this.actionDefinitions = definitions
		},
		setFeedbackDefinitions(definitions) {
			this.feedbackDefinitions = definitions
		},
		setPresetDefinitions() {},
		checkFeedbacks() {},
	}
	instance.presets = presets.bind(instance)
	instance.config = config
	instance.resetState()
	return instance
}

function baseConfig(port, overrides = {}) {
	return {
		host: '127.0.0.1',
		port,
		model: 'V0',
		enable_polling: false,
		enable_thumbnail_polling: false,
		polling_rate: 10000,
		health_every_n: 10,
		...overrides,
	}
}

async function waitFor(predicate, timeoutMs = 3000) {
	const start = Date.now()
	while (!predicate()) {
		if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out')
		await new Promise((resolve) => setTimeout(resolve, 10))
	}
}

module.exports = { InstanceStatus, baseConfig, createInstance, startMockDevice, waitFor }
