/**
 * Exercise every action, feedback, variable and preset against a real device.
 *
 *   node testing/live-check.js <host> [model]        # dry run (default): nothing is written
 *
 * Reads go to the device. Writes (PUT/POST/DELETE and the reboot CGI) are
 * captured instead of sent, and each captured PUT is compared with the device's
 * current document so the exact change can be reviewed.
 */
const { createInstance, baseConfig } = require('../test/helpers')

const host = process.argv[2]
const model = process.argv[3] || 'V2'
if (!host) {
	console.error('usage: node testing/live-check.js <host> [V0|V1|V2]')
	process.exit(2)
}

const context = { parseVariablesInString: async (text) => text }
const rows = []
const record = (area, name, ok, detail = '') => rows.push({ area, name, ok, detail })
/** Something this particular device has nothing to test against (e.g. no SCTE encoder). */
const skip = (area, name, detail) => rows.push({ area, name, ok: true, skipped: true, detail })

/** Paths whose values differ between two JSON documents. */
function diff(before, after, path = '') {
	if (JSON.stringify(before) === JSON.stringify(after)) return []
	if (typeof before !== 'object' || typeof after !== 'object' || !before || !after) {
		return [`${path || '(root)'}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`]
	}
	const keys = new Set([...Object.keys(before), ...Object.keys(after)])
	return [...keys].flatMap((key) => diff(before[key], after[key], path ? `${path}.${key}` : key))
}

/** Wrap the live connection so reads are real and writes are only recorded. */
function dryRun(instance) {
	const real = instance.connection
	const writes = []
	const capture = (method) => async (path, body) => {
		writes.push({ method, path, body })
		return { status: 'success', response: null }
	}
	instance.connection = new Proxy(real, {
		get(target, prop) {
			if (prop === 'put') return capture('PUT')
			if (prop === 'post') return capture('POST')
			if (prop === 'delete') return capture('DELETE')
			if (prop === 'getCgi') return capture('GET cgi')
			if (prop === 'postSupervisor') return capture('POST supervisor')
			const value = target[prop]
			return typeof value === 'function' ? value.bind(target) : value
		},
	})
	return { real, writes }
}

async function main() {
	const instance = createInstance({ ...baseConfig(2020, { model, health_every_n: 1 }), host }, { timeoutMs: 5000 })
	await instance.applyConfig()
	record('connect', `connect (${model})`, instance.status === 'ok', instance.statuses.at(-1)?.message || '')
	if (instance.status !== 'ok') return finish(instance)

	// --- polling, health, live files -------------------------------------------------
	const ticks = instance.statuses.length
	await instance.pollTick()
	record(
		'polling',
		'poll tick',
		instance.statuses.slice(ticks).every((s) => s.status === 'ok'),
	)
	const audio = await instance.refreshAudioLevels()
	record('live', 'audio levels', audio.status === 'success', instance.STATE.audio_level_summary)
	const thumb = await instance.refreshThumbnail()
	record('live', 'thumbnails', thumb.status === 'success', JSON.stringify(thumb.response))
	instance.checkVariables()

	// --- variables -------------------------------------------------------------------
	const hasInput1 = instance.STATE.in_channel_1_ID !== undefined
	let VARIABLE_IDS = []
	instance.setVariableDefinitions = (definitions) => {
		VARIABLE_IDS = definitions.map((definition) => definition.variableId)
	}
	instance.updateVariableDefinitions()
	// SCTE variables only fill in after an SCTE action; some platform fields only exist on Max.
	const expectedEmpty = new Set(
		VARIABLE_IDS.filter((id) => id.startsWith('scte35_')).concat([
			...(model === 'V0' ? ['healthInfo12vW', 'serial_number', 'ip_info'] : []),
			// Supervisor-only variables (newer firmware); health_warnings is empty when all is well.
			...(instance.hasSupervisor()
				? ['health_warnings']
				: [
						'device_type',
						'firmware_version',
						'system_version',
						'health_status',
						'health_warnings',
						'cpu_temperature',
						'cpu_percent',
					]),
		]),
	)
	for (const id of VARIABLE_IDS) {
		const value = instance.variableValues[id]
		const empty = value === undefined || value === '' || (Array.isArray(value) && value.length === 0)
		if (expectedEmpty.has(id)) continue
		if (empty && id.startsWith('in_channel_1_') && !hasInput1) {
			skip('variable', id, 'device has no input 1')
			continue
		}
		if (empty && id.startsWith('data_encoder_') && instance.STATE.data_encoder_ids.length === 0) {
			skip('variable', id, 'device has no data encoders')
			continue
		}
		record('variable', id, !empty, empty ? 'no value' : String(JSON.stringify(value)).slice(0, 60))
	}

	// --- feedbacks -------------------------------------------------------------------
	instance.updateFeedbacks()
	const fb = instance.feedbackDefinitions
	const streamId = String(
		instance.STATE.out_streams_info.find((s) => s.output_type !== 'thumbnail')?.out_stream_id ?? '',
	)
	const feedbackCases = [
		['InputDetected', { hw: '0' }],
		['InputDetected', { hw: '1' }],
		['InputToggleStatus', { hw: '0' }],
		['InputToggleStatus', { hw: '1' }],
		['InputSourceStatus', { hw: '0', targetInputType: 'SDI', targetInputValue: 'input_sdi' }],
		['InputSourceStatus', { hw: '1', targetInputType: 'TPG', targetInputValue: 'input_tpg' }],
		['outStreamStatus', { status: 'Running', streamId }],
		['OutputError', { streamId }],
		['AnyOutputRunning', {}],
		['AudioLevelAboveThreshold', { hw: '0', channel: '1', window: '200ms', threshold: '-60' }],
		['AudioLevelAboveThreshold', { hw: '1', channel: '2', window: '5s', threshold: '-60' }],
		['LiveThumbnailImage', { hw: '0' }, { width: 72, height: 72 }],
		['LiveThumbnailImage', { hw: '1' }, { width: 72, height: 72 }],
		['LiveThumbnailTileImage', { hw: '0', row: '1', col: '2' }, { width: 72, height: 72 }],
		['LiveThumbnailTileImage', { hw: '1', row: '2', col: '3' }, { width: 72, height: 72 }],
		['ScteLastDecodeType', { decodeType: '34' }],
		['DeviceStreamStatus', {}],
	]
	for (const [id, options, image] of feedbackCases) {
		if (options.hw === '1' && !hasInput1 && /Thumbnail|Audio/.test(id)) {
			skip('feedback', `${id} ${JSON.stringify(options)}`, 'device has no input 1')
			continue
		}
		try {
			const result = await fb[id].callback({ options, image }, context)
			const text =
				typeof result === 'object'
					? result.png64
						? `image ${result.png64.length} chars`
						: JSON.stringify(result.text ?? result)
					: String(result)
			const waiting = typeof result === 'object' && /Waiting|Unsupported/.test(result.text || '')
			record('feedback', `${id} ${JSON.stringify(options)}`, !waiting, text)
		} catch (error) {
			record('feedback', `${id} ${JSON.stringify(options)}`, false, error.message)
		}
	}

	// --- presets ---------------------------------------------------------------------
	const presets = instance.presets()
	const problems = []
	for (const [key, preset] of Object.entries(presets)) {
		for (const step of preset.steps || []) {
			for (const action of step.down || []) {
				if (!instance.actionDefinitions[action.actionId]) problems.push(`${key}: unknown action ${action.actionId}`)
			}
		}
		for (const feedback of preset.feedbacks || []) {
			if (!fb[feedback.feedbackId]) problems.push(`${key}: unknown feedback ${feedback.feedbackId}`)
		}
	}
	record(
		'presets',
		`${Object.keys(presets).length} presets reference real actions/feedbacks`,
		problems.length === 0,
		problems.join('; '),
	)

	// --- actions (dry run) -----------------------------------------------------------
	const { real, writes } = dryRun(instance)
	const vid = String(instance.STATE.vid_encoder_ids[0] ?? '')
	const aud = String(instance.STATE.aud_encoder_ids[0] ?? '')
	const inputId = String(instance.STATE.in_channel_ids[0] ?? '')
	const ppo = {
		buildTimeSignalDescriptor: true,
		segmentation_event_id_hex: '4800008E',
		segmentation_duration_mode: 'auto',
		segmentation_duration_seconds: '60',
		delivery_not_restricted: false,
		archive_allowed: true,
		device_restrictions: '3',
		segmentation_upid_type: '08',
		segmentation_upid_hex: '0000000000000000',
		segmentation_type_id_hex: '',
		segment_num: '2',
		segments_expected: '0',
		preroll_val: '0',
		dur_val: '30',
		in_channel_id: inputId,
	}
	const actionCases = [
		['PollNow', {}],
		['ResetDevice', {}],
		['RestartApplication', { slug: 'videon-daemon' }],
		['ResetSettings', { confirm: true }],
		['FactoryReset', { confirm: true }],
		['PowerOff', { confirm: true }],
		['DecodeScte35Descriptor', { descriptorHex: '021c435545494800008e7fcf00005265c008080000000000000000340200' }],
		['StartStream', { streamId, enableStream: false }],
		['StartSpecificOutput', { streamId }],
		['StopSpecificOutput', { streamId }],
		['SetAllOutputs', { enableAll: false }],
		['ToggleAllOutputs', {}],
		['AdjustVideoEncoderBitrate', { encoderId: vid, direction: 'decrease', stepKbps: '1000' }],
		['SetVideoEncoderBitrate', { encoderId: vid, bitrateKbps: '8000' }],
		['SetVideoEncoderMode', { encoderId: vid, mode: 'variable' }],
		['SetVideoEncoderLatency', { encoderId: vid, latency: 'NORMAL' }],
		['SetVideoEncoderKeyframeInterval', { encoderId: vid, unit: 'seconds', intervalValue: '2' }],
		['SetVideoEncoderKeyframeInterval', { encoderId: vid, unit: 'frames', intervalValue: '60' }],
		['AdjustAudioEncoderBitrate', { encoderId: aud, direction: 'increase', stepKbps: '64' }],
		['SetAudioEncoderBitrate', { encoderId: aud, bitrateKbps: '192' }],
		['SetAudioEncoderMode', { encoderId: aud, mode: 'variable' }],
		['SCTE35Splice', { ...ppo, scte35_type: 'Splice Insert' }],
		['SCTE35Splice', { ...ppo, scte35_type: 'Provider Placement Opportunity Start' }],
		['SCTE35Splice', { ...ppo, scte35_type: 'Provider Placement Opportunity End' }],
		['SCTE35Splice', { ...ppo, scte35_type: 'Cancel' }],
		['SetInputSource0', { enableInputChange: true, inputType: 'input_tpg' }],
		['ToggleInputSource0', {}],
		['SetInputSource1', { enableInputChange: true, inputType: 'input_sdi' }],
		['ToggleInputSource1', {}],
	]

	for (const [id, options] of actionCases) {
		const action = instance.actionDefinitions[id]
		if (!action && id.endsWith('1') && !hasInput1) {
			skip('action', id, 'device has no input 1')
			continue
		}
		if (!action) {
			record('action', id, false, 'not defined for this model')
			continue
		}
		const logStart = instance.logs.length
		writes.length = 0
		await action.callback({ options }, context)
		const errors = instance.logs
			.slice(logStart)
			.filter((l) => l.level === 'error')
			.map((l) => l.message)

		const described = []
		for (const write of writes) {
			if (write.method === 'PUT') {
				const current = await real.get(write.path)
				described.push(`PUT ${write.path} ${diff(current.response, write.body).join(', ') || '(no change)'}`)
			} else {
				described.push(`${write.method} ${write.path}${write.body ? ' ' + JSON.stringify(write.body) : ''}`)
			}
		}
		const detail = [...errors.map((e) => `ERROR ${e}`), ...described].join(' | ') || 'no device writes'
		if (errors.length === 1 && /needs Videon Supervisor firmware/.test(errors[0])) {
			skip('action', id, 'device has no Videon Supervisor (older firmware)')
			continue
		}
		if (errors.length === 1 && /has no SCTE-35 data encoder/.test(errors[0])) {
			skip('action', `${id} ${options.scte35_type}`, `${errors[0]} (descriptor built and validated; send not testable)`)
			continue
		}
		record('action', `${id} ${JSON.stringify(options).slice(0, 70)}`, errors.length === 0, detail)
	}

	instance.connection = real
	finish(instance)
}

function finish(instance) {
	instance.closeConnection()
	const width = Math.max(...rows.map((r) => r.name.length), 10)
	let currentArea
	for (const row of rows) {
		if (row.area !== currentArea) {
			currentArea = row.area
			console.log(`\n== ${row.area}`)
		}
		console.log(`${row.skipped ? 'SKIP' : row.ok ? 'PASS' : 'FAIL'}  ${row.name.padEnd(width)}  ${row.detail}`)
	}
	const failed = rows.filter((r) => !r.ok).length
	const skipped = rows.filter((r) => r.skipped).length
	console.log(
		`\n${rows.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped (dry run: no writes were sent)`,
	)
	process.exitCode = failed ? 1 : 0
}

main().catch((error) => {
	console.error(error)
	process.exit(1)
})
