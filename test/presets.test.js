const test = require('node:test')
const assert = require('node:assert/strict')
const { baseConfig, createInstance, startMockDevice } = require('./helpers')

// A device with two of everything, an unnamed SRT output, and inputs that report their sources.
const richDevice = {
	'GET /v2/in_channels': { json: { in_channels: [{ in_channel_id: 32 }, { in_channel_id: 34 }] } },
	'GET /v2/in_channels/32': {
		json: {
			in_channel_id: 32,
			input_type: { hardware: { hw_channel: 0 } },
			video_input: { value: 'input_sdi', possible_values: ['input_sdi', 'input_tpg'] },
		},
	},
	'GET /v2/in_channels/34': {
		json: {
			in_channel_id: 34,
			input_type: { hardware: { hw_channel: 1 } },
			video_input: { value: 'input_tpg', possible_values: ['input_sdi', 'input_hdmi', 'input_auto', 'input_tpg'] },
		},
	},
	'GET /v2/encoders': {
		json: {
			vid_encoders: [{ vid_encoder_id: 30 }, { vid_encoder_id: 52 }],
			aud_encoders: [{ aud_encoder_id: 33 }, { aud_encoder_id: 53 }],
			data_encoders: [{ data_encoder_id: 56 }, { data_encoder_id: 57 }, { data_encoder_id: 58 }],
		},
	},
	'GET /v2/encoders/vid_encoders/30': { json: { name: 'H.264 30', bitrate: { value: 8000 } } },
	'GET /v2/encoders/vid_encoders/52': { json: { name: 'H.265 52', bitrate: { value: 6000 } } },
	'GET /v2/encoders/aud_encoders/33': { json: { name: 'AAC 33', bitrate: { value: 128 } } },
	'GET /v2/encoders/aud_encoders/53': { json: { name: 'AAC 53', bitrate: { value: 128 } } },
	'GET /v2/encoders/data_encoders/56': { json: { name: 'SCTE 56', in_channel_id: 32, codec: { value: 'scte35' } } },
	'GET /v2/encoders/data_encoders/57': { json: { name: 'SCTE 57', in_channel_id: 34, codec: { value: 'scte35' } } },
	'GET /v2/encoders/data_encoders/58': { json: { name: 'KLV', in_channel_id: -1, codec: { value: 'klv_sync' } } },
	'GET /v2/out_streams': {
		json: { out_streams: [{ out_stream_id: 27 }, { out_stream_id: 50 }, { out_stream_id: 51 }] },
	},
	'GET /v2/out_streams/27': { json: { name: '', enable: true, output_type: { value: 'thumbnail' } } },
	'GET /v2/out_streams/50': { json: { name: 'SRT 50', enable: true, output_type: { value: 'srt' } } },
	'GET /v2/out_streams/51': { json: { name: '', enable: false, output_type: { value: 'zixi' } } },
}

async function presetsFor(t, model = 'V2') {
	const device = await startMockDevice(richDevice)
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port, { model }))
	t.after(() => instance.closeConnection())
	await instance.applyConfig()
	return { instance, presets: instance.presets() }
}

const inCategory = (presets, category) => Object.values(presets).filter((preset) => preset.category === category)

test('every output control uses its protocol icon, including start and stop presets', async (t) => {
	const { presets } = await presetsFor(t)
	const icons = require('../src/icons')

	assert.equal(presets.toggle_output_50.style.text, 'SRT 50')
	assert.equal(presets.toggle_output_50.style.png64, icons.out_srt)
	assert.equal(presets.start_output_SRT_50_50.style.png64, icons.out_srt)
	assert.equal(presets.stop_output_SRT_50_50.style.png64, icons.out_srt)
	assert.equal(presets.toggle_output_51.style.text, 'Output 51')
	assert.equal(presets.toggle_output_51.style.png64, icons.out_zixi)
	assert.equal(presets.start_output_Output_51_51.style.png64, icons.out_zixi)
	assert.equal(presets.stop_output_Output_51_51.style.png64, icons.out_zixi)
	assert.equal(presets.toggle_output_27, undefined, 'thumbnail outputs are not user outputs')
})

test('input presets follow the sources each input reports', async (t) => {
	const { instance, presets } = await presetsFor(t)
	const names = (hw) =>
		inCategory(presets, 'Inputs')
			.filter((preset) => preset.steps[0]?.down[0]?.actionId === `SetInputSource${hw}`)
			.map((preset) => preset.steps[0].down[0].options.inputType)

	assert.deepEqual(names(0), ['input_sdi', 'input_tpg'])
	assert.deepEqual(names(1), ['input_sdi', 'input_hdmi', 'input_auto', 'input_tpg'])
	assert.deepEqual(
		instance.actionDefinitions.SetInputSource1.options[1].choices.map((choice) => choice.label),
		['SDI', 'HDMI', 'Auto', 'TPG'],
	)
})

test('every video and audio encoder gets its own presets, the first keeping legacy ids', async (t) => {
	const { presets } = await presetsFor(t)

	assert.equal(presets.video8m.steps[0].down[0].options.encoderId, '30')
	assert.equal(presets.video_52_8m.steps[0].down[0].options.encoderId, '52')
	assert.equal(presets.video_52_8m.style.text, '#52')
	assert.equal(inCategory(presets, 'Video Encoder 52 (H.265 52)').length, 7)
	assert.equal(presets.audio_53_up.steps[0].down[0].options.encoderId, '53')
	assert.equal(inCategory(presets, 'Audio Encoder 53 (AAC 53)').length, 6)
})

test('each SCTE-35 encoder gets PPO Start/End and 30/60 s splices with no pre-roll', async (t) => {
	const { presets } = await presetsFor(t)

	for (const [encoderId, inputId] of [
		['56', '32'],
		['57', '34'],
	]) {
		const set = inCategory(presets, `SCTE-35 Encoder ${encoderId} (input ${inputId})`)
		const commands = set.map((preset) => preset.steps[0].down[0].options)
		assert.deepEqual(
			commands.map((options) => [options.scte35_type, options.dur_val]),
			[
				['Provider Placement Opportunity Start', undefined],
				['Provider Placement Opportunity End', undefined],
				['Splice Insert', '30'],
				['Splice Insert', '60'],
				['Cancel', undefined],
			],
		)
		for (const options of commands) {
			assert.equal(options.scte35_encoder_id, encoderId)
			assert.equal(options.in_channel_id, inputId)
			assert.equal(options.preroll_val, '0')
		}
	}
	assert.ok(!Object.values(presets).some((preset) => preset.category.includes('58')), 'KLV encoders get no cues')
})

test('icon presets turn off feedback text so the artwork stays visible', async (t) => {
	const { instance, presets } = await presetsFor(t)
	const feedback = instance.feedbackDefinitions.InputSourceStatus
	const options = presets.set_input_0_input_sdi.feedbacks[0].options

	assert.equal(options.showText, false)
	const withText = await feedback.callback({ options: { ...options, showText: true } })
	const withoutText = await feedback.callback({ options })
	assert.ok('text' in withText)
	assert.ok(!('text' in withoutText))
	assert.equal(withoutText.bgcolor, withText.bgcolor)
})

test('refresh uses the Videon glass logo', async (t) => {
	const { presets } = await presetsFor(t)
	const icons = require('../src/icons')

	assert.equal(presets.refreshNow.style.png64, icons.refresh)
})
