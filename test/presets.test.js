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
	'GET /v2/encoders/aud_encoders/53': {
		json: { name: 'AAC 53', codec: { value: 'opus' }, bitrate: { value: 128 } },
	},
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

	assert.equal(presets.toggle_output_50.style.text, 'SRT 50\\n\u200B', 'a one-line name gets an invisible second line')
	assert.equal(presets.toggle_output_50.style.png64, icons.out_srt)
	assert.equal(presets.start_output_SRT_50_50.style.png64, icons.out_srt)
	assert.equal(presets.stop_output_SRT_50_50.style.png64, icons.out_srt)
	assert.equal(presets.toggle_output_51.style.text, 'Output\\n51', 'names wrap to at most two lines')
	assert.equal(presets.toggle_output_51.style.png64, icons.out_zixi)
	assert.equal(presets.start_output_Output_51_51.style.png64, icons.out_zixi)
	assert.equal(presets.stop_output_Output_51_51.style.png64, icons.out_zixi)
	assert.equal(presets.toggle_output_27, undefined, 'thumbnail outputs are not user outputs')
})

test('input presets follow the sources each input reports', async (t) => {
	const { instance, presets } = await presetsFor(t)
	const names = (hw) =>
		inCategory(presets, '1. Inputs')
			.filter((preset) => preset.steps?.[0]?.down[0]?.actionId === `SetInputSource${hw}`)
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
	// The ID is drawn into the icon (or, until that's done, shown as top-centred text).
	const badge = presets.video_52_8m.style
	assert.ok(badge.text === 'H.265 52' || (badge.text === '' && badge.png64 !== require('../src/icons').vbit_8))
	assert.equal(inCategory(presets, '2. Video Encoder 52 (H.265 52)').length, 9, '5 rates, ±1 Mbps, ±1 kbps')
	assert.equal(presets.video_52_up_1k.steps[0].down[0].options.stepKbps, '1')
	assert.equal(presets.video_52_down_1k.steps[0].down[0].options.direction, 'decrease')
	assert.equal(presets.audio_53_128k.steps[0].down[0].options.encoderId, '53')
	assert.equal(presets.audio_53_up, undefined, 'no ±64 kbps presets')
	assert.equal(inCategory(presets, '3. Audio Encoder 53 (AAC 53)').length, 4)
})

test('each SCTE-35 encoder gets PPO Start/End and 15/30/60/90 s splices with no pre-roll', async (t) => {
	const { presets } = await presetsFor(t)

	for (const [encoderId, inputId] of [
		['56', '32'],
		['57', '34'],
	]) {
		const set = inCategory(presets, `4. SCTE-35 Encoder ${encoderId} (input ${inputId})`)
		const commands = set.map((preset) => preset.steps[0].down[0].options)
		assert.deepEqual(
			commands.map((options) => [options.scte35_type, options.dur_val]),
			[
				['Provider Placement Opportunity Start', undefined],
				['Provider Placement Opportunity End', undefined],
				['Splice Insert', '15'],
				['Splice Insert', '30'],
				['Splice Insert', '60'],
				['Splice Insert', '90'],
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

test('IDs are drawn into the icon, centred, below the outline with a gap', async (t) => {
	const { instance } = await presetsFor(t)
	await instance.drawMissingBadges()
	const { Jimp } = require('jimp')
	const icons = require('../src/icons')
	const style = instance.presets().video_52_8m.style

	assert.equal(style.text, '', 'Companion text is not needed once the ID is drawn')
	const [drawn, plain] = await Promise.all(
		[style.png64, icons.vbit_8].map((url) => Jimp.read(Buffer.from(url.split(',')[1], 'base64'))),
	)
	const { width, height } = drawn.bitmap
	const scale = width / 72
	// Pixels the ID added: orange-ish, not in the plain icon.
	const added = []
	for (let y = 0; y < height / 3; y++) {
		for (let x = 0; x < width; x++) {
			const i = (y * width + x) * 4
			const changed = Math.abs(drawn.bitmap.data[i] - plain.bitmap.data[i]) > 40
			if (changed && drawn.bitmap.data[i] > 200 && drawn.bitmap.data[i + 2] < 90) added.push([x, y])
		}
	}
	assert.ok(added.length > 20, 'the ID is visible')
	const xs = added.map(([x]) => x)
	const ys = added.map(([, y]) => y)
	const centre = (Math.min(...xs) + Math.max(...xs)) / 2
	assert.ok(Math.abs(centre - width / 2) <= 2 * scale, `centred (centre ${centre} of ${width})`)
	// The glass outline's inner line is 3.5 px down on a 72 px key; leave clear space below it.
	assert.ok(Math.min(...ys) / scale >= 5.5, `top of ID at ${(Math.min(...ys) / scale).toFixed(1)} px`)
	assert.ok(Math.max(...ys) / scale <= 18, 'the ID stays in the top band')
})

test('before an ID is drawn, Companion shows it as top-centred text', () => {
	const { createInstance } = require('./helpers')
	const instance = createInstance(baseConfig(1, { model: 'V2' }))
	instance.STATE.vid_encoder_info = [{ vid_encoder_id: 77, name: 'H.264 77' }]
	instance.getBadgedIcon = () => null
	const style = instance.presets().video4m.style

	assert.equal(style.text, 'H.264 77')
	assert.equal(style.alignment, 'center:top')
})

test('audio encoder presets show a speaker with the encoder codec', async (t) => {
	const { instance } = await presetsFor(t)
	const icons = require('../src/icons')
	instance.getBadgedIcon = () => null
	const presets = instance.presets()

	assert.equal(presets.audio128k.style.png64, icons.abit_any_128, 'codec not reported: speaker only')
	assert.equal(presets.audio_53_128k.style.png64, icons.abit_opus_128)
})

test('the input signal key shows the selected connector and a short format', async (t) => {
	const { instance, presets } = await presetsFor(t)
	const icons = require('../src/icons')
	const signal = presets.input_signal_1
	const sourceFeedbacks = signal.feedbacks.filter((feedback) => feedback.feedbackId === 'InputSourceIs')

	assert.deepEqual(
		sourceFeedbacks.map((feedback) => feedback.options.source),
		['input_sdi', 'input_hdmi', 'input_tpg'],
	)
	assert.match(signal.style.text, /in_channel_1_format/)
	const isSource = (source) => instance.feedbackDefinitions.InputSourceIs.callback({ options: { hw: '1', source } })
	assert.equal(isSource('input_tpg'), true)
	assert.equal(isSource('input_hdmi'), false)
	assert.equal(instance.variableValues.in_channel_1_format, 'No Signal')
	assert.ok(sourceFeedbacks.every((feedback) => feedback.style.png64 && feedback.style.png64 !== icons.in_signal))
})

test('thumbnails sit with their input and SCTE-35 monitors in Monitoring', async (t) => {
	const { presets } = await presetsFor(t)

	assert.equal(presets.thumbnailMonitor.category, '1. Inputs')
	assert.equal(presets.scte35LastCommandMonitor.category, '7. Monitoring')
	assert.equal(presets.thumbnail_tile_0_0.category, '8. Mosaic: Input 0 (4 x 3)')
	const headings = Object.values(presets)
		.filter((preset) => preset.type === 'text' && preset.category === '1. Inputs')
		.map((preset) => preset.name)
	assert.deepEqual(headings, ['Input 0', 'Input 1'])
})

test('video encoder keys show the encoder name on one line', async (t) => {
	const { instance } = await presetsFor(t)
	const seen = []
	instance.getBadgedIcon = (icon, text) => {
		seen.push(text)
		return null
	}
	instance.STATE.vid_encoder_info = [
		{ vid_encoder_id: 1, name: 'H.264 1080p_main (backup)' },
		{ vid_encoder_id: 2, name: '' },
	]
	const presets = instance.presets()

	assert.equal(presets.video8m.style.text, 'H.264 1080P')
	assert.equal(presets.video_2_8m.style.text, '#2', 'no name: the ID')
	instance.STATE.aud_encoder_info = [{ aud_encoder_id: 3, name: 'AAC 128 (stereo)' }]
	assert.equal(instance.presets().audio128k.style.text, 'AAC 128 STER')
	instance.STATE.data_encoder_info = [
		{ data_encoder_id: 4, name: 'Ad cues', codec: 'scte35', in_channel_id: 0 },
		{ data_encoder_id: 5, codec: 'scte35', in_channel_id: 0 },
	]
	const scte = instance.presets()
	assert.equal(scte.scte35PpoStart.style.text, 'AD CUES')
	assert.equal(scte.scte35_5_ppo_start.style.text, '#5', 'no name: the ID')
	assert.ok(seen.every((text) => /^[0-9A-Z.\- #]+$/.test(text) || !/Video/.test(text)))
})

test('on Auto, the input shows the connector Auto picked while the Auto button stays lit', async (t) => {
	const device = await startMockDevice({
		...richDevice,
		'GET /v2/in_channels/34': {
			json: {
				in_channel_id: 34,
				input_type: { hardware: { hw_channel: 1 } },
				video_input: {
					value: 'input_auto',
					possible_values: ['input_sdi', 'input_hdmi', 'input_auto', 'input_tpg'],
					detected_format: { value: 'FORMAT_1080p60' },
				},
			},
		},
		'GET /v2/in_channels/34/status': { json: { video: { input_type: 'VIDEO_IN_SDI' } } },
	})
	t.after(device.close)
	const instance = createInstance(baseConfig(device.port, { model: 'V2' }))
	t.after(() => instance.closeConnection())
	await instance.applyConfig()
	const presets = instance.presets()
	const feedback = (id, options) => instance.feedbackDefinitions[id].callback({ options })

	assert.equal(instance.variableValues.in_channel_1_video_input, 'SDI')
	assert.equal(instance.variableValues.in_channel_1_video_input_setting, 'Auto')
	assert.equal(feedback('InputSourceIs', { hw: '1', source: 'input_sdi' }), true, 'signal key shows SDI')
	assert.equal(feedback('InputSourceIs', { hw: '1', source: 'input_hdmi' }), false)

	const sourceButton = (source) => presets[`set_input_1_${source}`].feedbacks[0].options
	const { combineRgb } = require('@companion-module/base')
	assert.equal((await feedback('InputSourceStatus', sourceButton('input_auto'))).bgcolor, combineRgb(0, 204, 0))
	assert.notEqual(
		(await feedback('InputSourceStatus', sourceButton('input_sdi'))).bgcolor,
		(await feedback('InputSourceStatus', sourceButton('input_auto'))).bgcolor,
		'the SDI button does not light just because Auto picked SDI',
	)
})
