const test = require('node:test')
const assert = require('node:assert/strict')
const { baseConfig, createInstance, startMockDevice } = require('./helpers')

const context = {
	parseVariablesInString: async (text) => text.replace('$(liveedge:rate)', '9000'),
}

async function connectedInstance(t, routes) {
	const device = await startMockDevice(routes)
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port))
	t.after(() => instance.closeConnection())
	await instance.applyConfig()
	return { device, instance }
}

const puts = (device, key) => device.requests.filter((r) => r.key === key).map((r) => JSON.parse(r.body))

test('set video bitrate does GET-mutate-PUT of the full document and resolves variables', async (t) => {
	const { device, instance } = await connectedInstance(t)

	await instance.actionDefinitions.SetVideoEncoderBitrate.callback(
		{ options: { encoderId: '0', bitrateKbps: '$(liveedge:rate)' } },
		context,
	)

	assert.deepEqual(puts(device, 'PUT /v2/encoders/vid_encoders/0'), [{ name: 'Main', bitrate: { value: 9000 } }])
})

test('encoder field update fails without PUT when the field is missing', async (t) => {
	const { device, instance } = await connectedInstance(t)

	await instance.actionDefinitions.SetVideoEncoderLatency.callback(
		{ options: { encoderId: '0', latency: 'LOW' } },
		context,
	)

	assert.equal(puts(device, 'PUT /v2/encoders/vid_encoders/0').length, 0)
	assert.ok(instance.logs.some((l) => l.level === 'error' && /latency_mode/.test(l.message)))
})

test('toggle all outputs skips thumbnail outputs', async (t) => {
	const { device, instance } = await connectedInstance(t, {
		'GET /v2/out_streams': { json: { out_streams: [{ out_stream_id: 7 }, { out_stream_id: 8 }] } },
		'GET /v2/out_streams/8': { json: { name: 'Thumb', enable: true, output_type: { value: 'thumbnail' } } },
	})

	await instance.actionDefinitions.ToggleAllOutputs.callback({ options: {} }, context)

	assert.deepEqual(puts(device, 'PUT /v2/out_streams/7'), [
		{ name: 'YouTube', enable: false, status: { message: 'Running' } },
	])
	assert.equal(puts(device, 'PUT /v2/out_streams/8').length, 0)
})

test('SCTE35 PPO Start sends the built descriptor and updates variables', async (t) => {
	const { device, instance } = await connectedInstance(t, {
		'GET /v2/encoders/data_encoders': { json: { data_encoders: [{ data_encoder_id: 3, codec: 'scte35' }] } },
		'GET /v2/encoders/data_encoders/3': { json: { data_encoder_id: 3, in_channel_id: 1 } },
		'POST /v2/encoders/data_encoders/3/splice_commands': { status: 204 },
	})

	await instance.actionDefinitions.SCTE35Splice.callback(
		{
			options: {
				scte35_type: 'Provider Placement Opportunity Start',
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
				in_channel_id: '1',
			},
		},
		context,
	)

	const [sent] = puts(device, 'POST /v2/encoders/data_encoders/3/splice_commands')
	assert.equal(sent.splice_command.value, 'time_signal')
	assert.match(sent.splice_command.time_signal.segmentation_descriptor, /^02[0-9A-F]+$/)
	assert.equal(instance.variableValues.scte35_last_command, 'Provider Placement Opportunity Start')
	assert.equal(instance.variableValues.scte35_duration_seconds, '60')
})

test('SCTE35 rejects a malformed raw descriptor before contacting the device', async (t) => {
	const { device, instance } = await connectedInstance(t)

	await instance.actionDefinitions.SCTE35Splice.callback(
		{
			options: {
				scte35_type: 'Provider Placement Opportunity End',
				buildTimeSignalDescriptor: false,
				time_signal_end_entry: '0217ABC',
				in_channel_id: '1',
			},
		},
		context,
	)

	assert.equal(device.requests.filter((r) => r.key.includes('data_encoders')).length, 0)
	assert.ok(instance.logs.some((l) => l.level === 'error' && /Invalid SCTE35/.test(l.message)))
})

test('audio threshold feedback treats missing levels as no signal', async () => {
	const instance = createInstance(baseConfig(1))
	instance.updateFeedbacks()
	const feedback = instance.feedbackDefinitions.AudioLevelAboveThreshold

	const options = { channel: '1', window: '200ms', threshold: '-40' }
	assert.equal(await feedback.callback({ options }, context), false)

	instance.STATE.audio_level_ch1_db_200ms = '-20.0'
	assert.equal(await feedback.callback({ options }, context), true)
})

test('starting an output that is already enabled does not re-send its config', async (t) => {
	const { device, instance } = await connectedInstance(t)

	await instance.actionDefinitions.StartSpecificOutput.callback({ options: { streamId: '7' } }, context)

	assert.equal(puts(device, 'PUT /v2/out_streams/7').length, 0)
	assert.ok(!instance.logs.some((l) => l.level === 'error'))
})

// Shaped like a real Node: the list reports codec as text, the detail as an object.
const scteRoutes = {
	'GET /v2/encoders': {
		json: { vid_encoders: [], aud_encoders: [], data_encoders: [{ data_encoder_id: 27 }, { data_encoder_id: 49 }] },
	},
	'GET /v2/encoders/data_encoders': {
		json: {
			data_encoders: [
				{ data_encoder_id: 27, codec: 'klv_sync' },
				{ data_encoder_id: 49, codec: 'scte35' },
			],
		},
	},
	'GET /v2/encoders/data_encoders/27': {
		json: { name: 'KLV 27', data_encoder_id: 27, in_channel_id: -1, codec: { value: 'klv_sync' } },
	},
	'GET /v2/encoders/data_encoders/49': {
		json: { name: 'SCTE-35 49', data_encoder_id: 49, in_channel_id: 1, codec: { value: 'scte35', scte35: {} } },
	},
	'POST /v2/encoders/data_encoders/49/splice_commands': { status: 204 },
}

const spliceInsert = { scte35_type: 'Splice Insert', dur_val: '30', preroll_val: '0' }
const spliceSent = (device) =>
	device.requests.filter((r) => r.key === 'POST /v2/encoders/data_encoders/49/splice_commands')

test('SCTE35 action offers input and encoder selectors listing the SCTE-35 encoders', async (t) => {
	const { instance } = await connectedInstance(t, scteRoutes)
	const options = instance.actionDefinitions.SCTE35Splice.options
	const byId = (id) => options.find((option) => option.id === id)

	assert.deepEqual(byId('in_channel_id').choices, [{ id: '1', label: 'Input 1' }])
	assert.deepEqual(
		byId('scte35_encoder_id').choices.map((choice) => choice.id),
		['auto', '49'],
	)
	assert.match(byId('scte35_encoder_id').choices[1].label, /SCTE-35 49 \(49\) - input 1/)
})

test('SCTE35 finds the encoder when the detail reports codec as an object', async (t) => {
	const { device, instance } = await connectedInstance(t, scteRoutes)

	await instance.actionDefinitions.SCTE35Splice.callback(
		{ options: { ...spliceInsert, in_channel_id: '1', scte35_encoder_id: 'auto' } },
		context,
	)
	assert.equal(spliceSent(device).length, 1)
	assert.equal(instance.variableValues.scte35_last_command, 'Splice Insert')
})

test('SCTE35 with no input selected uses the only SCTE-35 encoder', async (t) => {
	const { device, instance } = await connectedInstance(t, scteRoutes)

	await instance.actionDefinitions.SCTE35Splice.callback({ options: spliceInsert }, context)
	assert.equal(spliceSent(device).length, 1)
})

test('SCTE35 honours an explicitly selected encoder and explains a bad choice', async (t) => {
	const { device, instance } = await connectedInstance(t, scteRoutes)

	await instance.actionDefinitions.SCTE35Splice.callback(
		{ options: { ...spliceInsert, in_channel_id: '999', scte35_encoder_id: '49' } },
		context,
	)
	assert.equal(spliceSent(device).length, 1)

	await instance.actionDefinitions.SCTE35Splice.callback(
		{ options: { ...spliceInsert, in_channel_id: '999', scte35_encoder_id: 'auto' } },
		context,
	)
	assert.ok(
		instance.logs.some(
			(l) => l.level === 'error' && /No SCTE-35 encoder on input 999 \(available: 49 on input 1\)/.test(l.message),
		),
	)
})

test('SCTE35 on a device without SCTE-35 encoders says so', async (t) => {
	const { instance } = await connectedInstance(t, {
		'GET /v2/encoders/data_encoders': { json: { data_encoders: [] } },
	})

	await instance.actionDefinitions.SCTE35Splice.callback({ options: { ...spliceInsert, in_channel_id: '1' } }, context)
	assert.ok(instance.logs.some((l) => l.level === 'error' && /has no SCTE-35 data encoder/.test(l.message)))
})

test('every option a preset sets exists on its action', async (t) => {
	const { instance } = await connectedInstance(t, scteRoutes)
	const missing = []

	for (const [key, preset] of Object.entries(instance.presets())) {
		for (const step of preset.steps || []) {
			for (const action of step.down || []) {
				const definition = instance.actionDefinitions[action.actionId]
				const known = new Set((definition?.options || []).map((option) => option.id))
				for (const optionId of Object.keys(action.options || {})) {
					if (!known.has(optionId)) missing.push(`${key}: ${action.actionId}.${optionId}`)
				}
			}
		}
	}

	assert.deepEqual(missing, [])
})

test('Output: Toggle flips one output, and an explicit target is never skipped', async (t) => {
	const { device, instance } = await connectedInstance(t, {
		'GET /v2/out_streams': { json: { out_streams: [{ out_stream_id: 7 }, { out_stream_id: 9 }] } },
		'GET /v2/out_streams/9': { json: { name: 'Backup sKiP', enable: false, status: { message: 'Off' } } },
	})

	await instance.actionDefinitions.ToggleSpecificOutput.callback({ options: { streamId: '7' } }, context)
	assert.deepEqual(puts(device, 'PUT /v2/out_streams/7'), [
		{ name: 'YouTube', enable: false, status: { message: 'Running' } },
	])

	// "sKiP" only excludes an output from the all-outputs actions.
	await instance.actionDefinitions.StartSpecificOutput.callback({ options: { streamId: '9' } }, context)
	assert.equal(puts(device, 'PUT /v2/out_streams/9').length, 1)
	await instance.actionDefinitions.SetAllOutputs.callback({ options: { enableAll: false } }, context)
	assert.equal(puts(device, 'PUT /v2/out_streams/9').length, 1)
})

test('presets are grouped, use known actions, and reboot needs a hold', async (t) => {
	const { instance } = await connectedInstance(t)
	const presets = instance.presets()
	const categories = [...new Set(Object.values(presets).map((preset) => preset.category))]

	// Companion lists groups alphabetically; the number prefixes make that the intended order.
	assert.deepEqual(categories, [...categories].sort())
	assert.deepEqual(categories, [
		'1. Inputs',
		'2. Video Encoder 0 (Main)',
		'5. Outputs',
		'5. Outputs: Start / Stop',
		'6. Device',
		'7. Monitoring',
		'8. Mosaic: Input 0 (4 x 3)',
	])
	assert.equal(presets.toggle_output_7.steps[0].down[0].actionId, 'ToggleSpecificOutput')
	assert.equal(presets.toggle_output_7.feedbacks.length, 3)

	const reboot = presets.deviceReset.steps[0]
	assert.deepEqual(reboot.down, [])
	assert.equal(reboot[2000].actions[0].actionId, 'ResetDevice')
	assert.equal(reboot[2000].options.runWhileHeld, true)

	for (const preset of Object.values(presets)) {
		for (const feedback of preset.feedbacks || []) {
			assert.ok(instance.feedbackDefinitions[feedback.feedbackId], `${preset.name}: ${feedback.feedbackId}`)
		}
	}
})

test('SCTE-35 monitors start at "No cue yet" and show short readouts after a cue', async (t) => {
	const { instance } = await connectedInstance(t)
	const v = instance.variableValues
	assert.equal(v.scte35_cue_short, 'No cue yet')
	assert.equal(v.scte35_segment_short, 'No cue yet')

	await instance.actionDefinitions.DecodeScte35Descriptor.callback(
		{ options: { descriptorHex: '021c435545494800008e7fcf00005265c008080000000000000000340200' } },
		context,
	)
	assert.equal(v.scte35_cue_short, 'PPO Start')
	assert.equal(v.scte35_segment_short, '34 PPO Start')
	assert.equal(v.scte35_last_command, 'Provider Placement Opportunity Start', 'long form is unchanged')

	const presets = instance.presets()
	assert.match(presets.scte35LastCommandMonitor.style.text, /scte35_cue_short/)
	assert.match(presets.scte35DecodedMonitor.style.text, /scte35_segment_short/)
})

test('Cancel clears the open segment so SEGMENT and the type feedback stop showing it', async (t) => {
	const { instance } = await connectedInstance(t, {
		...scteRoutes,
		'DELETE /v2/encoders/data_encoders/49/splice_commands': { status: 204 },
	})
	const v = instance.variableValues

	await instance.actionDefinitions.DecodeScte35Descriptor.callback(
		{ options: { descriptorHex: '021c435545494800008e7fcf00005265c008080000000000000000340200' } },
		context,
	)
	assert.equal(v.scte35_segment_short, '34 PPO Start')

	await instance.actionDefinitions.SCTE35Splice.callback(
		{ options: { scte35_type: 'Cancel', scte35_encoder_id: '49' } },
		context,
	)
	assert.equal(v.scte35_cue_short, 'Cancel')
	assert.equal(v.scte35_segment_short, 'Cancelled')
	assert.equal(v.scte35_segmentation_event_id_hex, '')
	const typeFeedback = instance.feedbackDefinitions.ScteLastDecodeType
	assert.equal(typeFeedback.callback({ options: { decodeType: '34' } }), false)
})

test('fields that take variables have no digits-only pattern', async (t) => {
	const { instance } = await connectedInstance(t, scteRoutes)
	const all = [...Object.values(instance.actionDefinitions), ...Object.values(instance.feedbackDefinitions)]
	for (const definition of all) {
		for (const option of definition.options || []) {
			if (option.useVariables) assert.equal(option.regex, undefined, `${definition.name}: ${option.id}`)
		}
	}
})
