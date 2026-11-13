const { combineRgb } = require('@companion-module/base')

// Bitfocus standard preset colours (API 1.x presets guide).
const WHITE = combineRgb(255, 255, 255)
const BLACK = combineRgb(0, 0, 0)
const RED = combineRgb(255, 0, 0) // stop / error
const GREEN = combineRgb(0, 204, 0) // start / running
const YELLOW = combineRgb(255, 255, 0) // pending / wait
const BLUE = combineRgb(0, 51, 204)
const PURPLE = combineRgb(255, 0, 255) // test / needs configuring after placing
const GREY = combineRgb(51, 51, 51) // neutral monitors

const INPUT_SOURCES = [
	{ value: 'input_sdi', label: 'SDI' },
	{ value: 'input_hdmi', label: 'HDMI' },
	{ value: 'input_tpg', label: 'TPG' },
]

const LEGACY_SCTE_START = '021c435545494800008e7fcf00005265c008080000000000000000340200'
const LEGACY_SCTE_END = '0217435545494800008E7F9F08080000000000000000350200'

const PPO_DEFAULTS = {
	buildTimeSignalDescriptor: true,
	segmentation_event_id_hex: '4800008E',
	segmentation_duration_mode: 'auto',
	segmentation_duration_seconds: '60',
	delivery_not_restricted: false,
	no_regional_blackout: true,
	archive_allowed: true,
	device_restrictions: '3',
	segmentation_upid_type: '08',
	segmentation_upid_hex: '0000000000000000',
	segmentation_type_id_hex: '',
	segment_num: '2',
	segments_expected: '0',
	preroll_val: '0',
	scte35_encoder_id: 'auto',
}

function firstId(ids) {
	const id = ids?.[0]
	return id === undefined || id === null ? '' : String(id)
}

function style(text, bgcolor, color = WHITE, size = 'auto') {
	return { text, size, color, bgcolor }
}

/** A button running `actionId` on press, with optional feedbacks. */
function actionButton(category, name, buttonStyle, actionId, options = {}, feedbacks = []) {
	return {
		type: 'button',
		category,
		name,
		style: buttonStyle,
		steps: [{ down: [{ actionId, options }], up: [] }],
		feedbacks,
	}
}

/** A display-only button. */
function monitorButton(category, name, buttonStyle, feedbacks = []) {
	return { type: 'button', category, name, style: buttonStyle, steps: [], feedbacks }
}

function note(category, text) {
	return { type: 'text', category, name: category, text }
}

/** Running = green, pending = yellow, error = red; otherwise the base (stopped) style. */
function outputStatusFeedbacks(streamId) {
	return [
		{
			feedbackId: 'outStreamStatus',
			options: { status: 'Running', streamId },
			style: { bgcolor: GREEN, color: WHITE },
		},
		{
			feedbackId: 'outStreamStatus',
			options: { status: 'Pending', streamId },
			style: { bgcolor: YELLOW, color: BLACK },
		},
		{ feedbackId: 'OutputError', options: { streamId }, style: { bgcolor: RED, color: WHITE } },
	]
}

/**
 * Preset definitions, regenerated whenever discovered outputs, inputs or encoders change.
 * Preset ids are kept stable: Companion 5 "Linked" buttons follow their preset id.
 */
module.exports = function presets() {
	const self = this
	const v = (variable) => `$(${self.label}:${variable})`
	const presets = {}

	const outputs = (self.STATE?.out_streams_info || []).filter(
		(stream) => stream.output_type !== 'thumbnail' && stream.name && stream.name.trim() !== '',
	)
	const firstVideoEncoderId = firstId(self.STATE?.vid_encoder_ids)
	const firstAudioEncoderId = firstId(self.STATE?.aud_encoder_ids)
	const firstInputId = firstId(self.STATE?.in_channel_ids)
	const liveInputs = [...new Set([0, ...self.getLiveInputs().map((input) => input.hw)])]
	const isMax = self.getModelCapabilities(self.config?.model).platformSource === 'platformApi'

	// ---- Outputs -------------------------------------------------------------------------
	const OUTPUTS = 'Outputs'
	presets.outputs_note = note(
		OUTPUTS,
		'One toggle per named output: green running, yellow starting, red error. Thumbnail outputs are not listed.',
	)
	for (const stream of outputs.slice(0, 8)) {
		const streamId = String(stream.out_stream_id)
		presets[`toggle_output_${streamId}`] = actionButton(
			OUTPUTS,
			`Toggle ${stream.name}`,
			style(stream.name, GREY),
			'ToggleSpecificOutput',
			{ streamId },
			outputStatusFeedbacks(streamId),
		)
	}
	presets.enableAllOutputs = actionButton(OUTPUTS, 'Start All Outputs', style('START\\nALL', GREEN), 'SetAllOutputs', {
		enableAll: true,
	})
	presets.disableAllOutputs = actionButton(OUTPUTS, 'Stop All Outputs', style('STOP\\nALL', RED), 'SetAllOutputs', {
		enableAll: false,
	})
	presets.deviceOverallStatus = monitorButton(OUTPUTS, 'Overall Output Status', style('Outputs', GREY), [
		{ feedbackId: 'DeviceStreamStatus', options: {} },
	])

	const OUTPUT_START_STOP = 'Outputs: Start / Stop'
	for (const stream of outputs.slice(0, 8)) {
		const streamId = String(stream.out_stream_id)
		const safeName = stream.name.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '')
		presets[`start_output_${safeName}_${streamId}`] = actionButton(
			OUTPUT_START_STOP,
			`Start ${stream.name}`,
			style(`START\\n${stream.name}`, GREY),
			'StartSpecificOutput',
			{ streamId },
			[{ feedbackId: 'outStreamStatus', options: { status: 'Running', streamId }, style: { bgcolor: GREEN } }],
		)
		presets[`stop_output_${safeName}_${streamId}`] = actionButton(
			OUTPUT_START_STOP,
			`Stop ${stream.name}`,
			style(`STOP\\n${stream.name}`, GREY),
			'StopSpecificOutput',
			{ streamId },
			[{ feedbackId: 'outStreamStatus', options: { status: 'Off', streamId }, style: { bgcolor: RED } }],
		)
	}

	// ---- Inputs --------------------------------------------------------------------------
	const INPUTS = 'Inputs'
	for (const hw of [0, 1]) {
		const supported = self.getInputTypeChoices(hw)
		if (supported.length === 0) continue
		const supportedIds = new Set(supported.map((choice) => choice.id))

		presets[`input_signal_${hw}`] = monitorButton(
			INPUTS,
			`Input ${hw} Signal`,
			style(`IN ${hw}\\n${v(`in_channel_${hw}_detected_format`)}`, RED, WHITE, '14'),
			[{ feedbackId: 'InputDetected', options: { hw: String(hw) } }],
		)

		for (const source of INPUT_SOURCES) {
			if (!supportedIds.has(source.value)) continue
			const key = `set_input_${hw}_${source.value.replace(/[^a-z0-9]+/gi, '_')}`
			presets[key] = actionButton(
				INPUTS,
				`Input ${hw}: Select ${source.label}`,
				style(`IN ${hw}\\n${source.label}`, GREY),
				`SetInputSource${hw}`,
				{ enableInputChange: true, inputType: source.value },
				[
					{
						feedbackId: 'InputSourceStatus',
						options: { hw: String(hw), targetInputType: source.label, targetInputValue: source.value },
					},
				],
			)
		}

		if (supported.length > 1) {
			presets[`toggle_input_${hw}`] = actionButton(
				INPUTS,
				`Input ${hw}: Cycle Source (${supported.map((choice) => choice.label).join(' > ')})`,
				style(`IN ${hw}\\nCYCLE`, GREY),
				`ToggleInputSource${hw}`,
				{},
				[{ feedbackId: 'InputToggleStatus', options: { hw: String(hw) } }],
			)
		}
	}

	// ---- Encoders ------------------------------------------------------------------------
	if (firstVideoEncoderId) {
		const VIDEO = 'Video Encoder'
		for (const mbps of [4, 6, 8, 10, 12]) {
			presets[`video${mbps}m`] = actionButton(
				VIDEO,
				`Video Bitrate ${mbps} Mbps`,
				style(`VIDEO\\n${mbps} Mbps`, BLUE),
				'SetVideoEncoderBitrate',
				{ encoderId: firstVideoEncoderId, bitrateKbps: String(mbps * 1000) },
			)
		}
		presets.videoBumpUp = actionButton(
			VIDEO,
			'Video Bitrate +1 Mbps',
			style('VIDEO\\n+1 Mbps', GREY),
			'AdjustVideoEncoderBitrate',
			{ encoderId: firstVideoEncoderId, direction: 'increase', stepKbps: '1000' },
		)
		presets.videoBumpDown = actionButton(
			VIDEO,
			'Video Bitrate -1 Mbps',
			style('VIDEO\\n-1 Mbps', GREY),
			'AdjustVideoEncoderBitrate',
			{ encoderId: firstVideoEncoderId, direction: 'decrease', stepKbps: '1000' },
		)
	}

	if (firstAudioEncoderId) {
		const AUDIO = 'Audio Encoder'
		for (const kbps of [96, 128, 192, 256]) {
			presets[`audio${kbps}k`] = actionButton(
				AUDIO,
				`Audio Bitrate ${kbps} kbps`,
				style(`AUDIO\\n${kbps}k`, BLUE),
				'SetAudioEncoderBitrate',
				{ encoderId: firstAudioEncoderId, bitrateKbps: String(kbps) },
			)
		}
		presets.audioBumpUp = actionButton(
			AUDIO,
			'Audio Bitrate +64 kbps',
			style('AUDIO\\n+64k', GREY),
			'AdjustAudioEncoderBitrate',
			{ encoderId: firstAudioEncoderId, direction: 'increase', stepKbps: '64' },
		)
		presets.audioBumpDown = actionButton(
			AUDIO,
			'Audio Bitrate -64 kbps',
			style('AUDIO\\n-64k', GREY),
			'AdjustAudioEncoderBitrate',
			{ encoderId: firstAudioEncoderId, direction: 'decrease', stepKbps: '64' },
		)
	}

	// ---- SCTE-35 -------------------------------------------------------------------------
	const SCTE = 'SCTE-35'
	if (firstInputId) {
		presets.scte35_note = note(
			SCTE,
			'Commands go to the SCTE-35 data encoder on the selected input (or the only one on the device).',
		)
		presets.scte35SpliceInsert30 = actionButton(
			SCTE,
			'Splice Insert 30 s',
			style('SPLICE\\n30s', RED),
			'SCTE35Splice',
			{
				...PPO_DEFAULTS,
				scte35_type: 'Splice Insert',
				dur_val: '30',
				in_channel_id: firstInputId,
			},
		)
		presets.scte35PpoStart = actionButton(
			SCTE,
			'Provider Placement Opportunity Start',
			style('PPO\\nSTART', GREEN),
			'SCTE35Splice',
			{ ...PPO_DEFAULTS, scte35_type: 'Provider Placement Opportunity Start', in_channel_id: firstInputId },
			[{ feedbackId: 'ScteLastDecodeType', options: { decodeType: '34' }, style: { bgcolor: YELLOW, color: BLACK } }],
		)
		presets.scte35PpoEnd = actionButton(
			SCTE,
			'Provider Placement Opportunity End',
			style('PPO\\nEND', RED),
			'SCTE35Splice',
			{ ...PPO_DEFAULTS, scte35_type: 'Provider Placement Opportunity End', in_channel_id: firstInputId },
		)
		presets.scte35Cancel = actionButton(SCTE, 'Cancel Splice', style('SCTE\\nCANCEL', GREY), 'SCTE35Splice', {
			...PPO_DEFAULTS,
			scte35_type: 'Cancel',
			in_channel_id: firstInputId,
		})
	}
	presets.scte35LastCommandMonitor = monitorButton(
		SCTE,
		'Last SCTE-35 Command',
		style(`${v('scte35_last_command')}\\n${v('scte35_last_command_detail')}`, GREY, WHITE, '7'),
	)
	presets.scte35DecodedMonitor = monitorButton(
		SCTE,
		'Last Segmentation Type',
		style(`${v('scte35_segmentation_type_id')}\\n${v('scte35_segmentation_event_id_hex')}`, GREY, WHITE, '7'),
	)
	presets.decodeScte35Start = actionButton(
		SCTE,
		'Test: Decode PPO Start Descriptor',
		style('DECODE\\nPPO START', PURPLE),
		'DecodeScte35Descriptor',
		{ descriptorHex: LEGACY_SCTE_START },
	)
	presets.decodeScte35End = actionButton(
		SCTE,
		'Test: Decode PPO End Descriptor',
		style('DECODE\\nPPO END', PURPLE),
		'DecodeScte35Descriptor',
		{ descriptorHex: LEGACY_SCTE_END },
	)

	// ---- Monitoring ----------------------------------------------------------------------
	const MONITORING = 'Monitoring'
	presets.ipMonitor = monitorButton(
		MONITORING,
		'Device Name and IP',
		style(`${v('device_name')}\\n${v('device_ip')}`, GREY, WHITE, '7'),
	)
	presets.healthMonitor = monitorButton(MONITORING, 'Temperature', style(`TEMP\\n${v('healthInfoSomTemp')} °C`, GREY))
	if (isMax) {
		presets.powerMonitor = monitorButton(MONITORING, 'Power Draw', style(`POWER\\n${v('healthInfo12vW')} W`, GREY))
	}
	presets.anyOutputRunning = monitorButton(MONITORING, 'On Air (any output running)', style('ON AIR', GREY), [
		{ feedbackId: 'AnyOutputRunning', options: {}, style: { bgcolor: RED, color: WHITE } },
	])
	for (const hw of liveInputs) {
		const audioVar = hw === 0 ? 'audio_level_summary' : `in_channel_${hw}_audio_level_summary`
		presets[hw === 0 ? 'audioLevelMonitor' : `audioLevelMonitor_in${hw}`] = monitorButton(
			MONITORING,
			`Audio Levels Input ${hw}`,
			style(`AUDIO IN ${hw}\\n${v(audioVar)}`, GREY, WHITE, '7'),
			[
				{
					feedbackId: 'AudioLevelAboveThreshold',
					options: { hw: String(hw), channel: '1', window: '200ms', threshold: '-40' },
					style: { bgcolor: GREEN, color: WHITE },
				},
			],
		)
	}

	// ---- Thumbnails and Mosaic -----------------------------------------------------------
	const THUMBNAILS = 'Thumbnails'
	presets.thumbnails_note = note(
		THUMBNAILS,
		'Live input pictures. Mosaic sets split one input across a 4 x 3 block of buttons with audio meters underneath.',
	)
	for (const hw of liveInputs) {
		presets[hw === 0 ? 'thumbnailMonitor' : `thumbnailMonitor_in${hw}`] = monitorButton(
			THUMBNAILS,
			`Thumbnail Input ${hw}`,
			style(`IN ${hw}`, BLACK),
			[{ feedbackId: 'LiveThumbnailImage', options: { hw: String(hw) } }],
		)

		const mosaic = `Mosaic: Input ${hw} (4 x 3)`
		for (let row = 0; row < 3; row++) {
			for (let col = 0; col < 4; col++) {
				const tile = row * 4 + col + 1
				presets[`thumbnail_${hw === 0 ? '' : `in${hw}_`}tile_${row}_${col}`] = monitorButton(
					mosaic,
					`Input ${hw} Tile ${tile} (row ${row + 1}, column ${col + 1})`,
					style('', BLACK),
					[{ feedbackId: 'LiveThumbnailTileImage', options: { hw: String(hw), row: String(row), col: String(col) } }],
				)
			}
		}
	}

	// ---- Device --------------------------------------------------------------------------
	const DEVICE = 'Device'
	presets.refreshNow = actionButton(DEVICE, 'Refresh Now', style('REFRESH', GREY), 'PollNow')
	presets.deviceReset = {
		type: 'button',
		category: DEVICE,
		name: 'Reboot Device (hold 2 seconds)',
		style: style('REBOOT\\n(hold)', RED),
		// Reboot interrupts every output, so it only fires after a 2 second hold.
		steps: [
			{
				down: [],
				up: [],
				2000: { options: { runWhileHeld: true }, actions: [{ actionId: 'ResetDevice', options: {} }] },
			},
		],
		feedbacks: [],
	}

	return presets
}
