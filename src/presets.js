const { combineRgb } = require('@companion-module/base')
const ICONS = require('./icons')

// Videon palette, plus Bitfocus standard status colours (API 1.x presets guide).
const WHITE = combineRgb(255, 255, 255)
const BLACK = combineRgb(0, 0, 0)
const CHARCOAL = combineRgb(36, 34, 42) // Videon background
const ORANGE = combineRgb(255, 105, 0) // Videon accent: encoder and input numbers
const RED = combineRgb(255, 0, 0) // stop / error
const GREEN = combineRgb(0, 204, 0) // running
const YELLOW = combineRgb(255, 255, 0) // pending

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
}

const SOURCE_ICONS = { input_sdi: 'src_sdi', input_hdmi: 'src_hdmi', input_tpg: 'src_tpg', input_auto: 'src_auto' }

const OUTPUT_ICONS = {
	srt: 'out_srt',
	zixi: 'out_zixi',
	rtmp: 'out_rtmp',
	rtsp: 'out_rtsp',
	whip: 'out_whip',
	http_push: 'out_http',
	unicast: 'out_udp',
	multicast: 'out_udp',
	socket: 'out_udp',
	file_record: 'out_rec',
}

/** Button style with an icon. `text` sits at `alignment`, over the icon's free space. */
function iconStyle(
	icon,
	text = '',
	{ alignment = 'center:bottom', size = '14', color = WHITE, bgcolor = CHARCOAL } = {},
) {
	return {
		text,
		size,
		color,
		bgcolor,
		alignment,
		png64: ICONS[icon],
		pngalignment: 'center:center',
		show_topbar: false,
	}
}

/** Icon with a small orange number in the top-right corner (encoder, input). */
/** Text size of the small orange ID labels (encoder / input number, HOLD), when Companion draws them. */
const BADGE_SIZE = 10

/**
 * Icon with a small orange ID centred at the top. The module draws the ID into the icon,
 * just under its outline; until that image is ready Companion draws it as top-centred text.
 */
function makeBadgeStyle(self, icon, badge, readout) {
	const drawn = self.getBadgedIcon?.(icon, badge)
	// `readout` is bottom text (e.g. variables) that Companion writes under the artwork.
	if (drawn) return { ...iconStyle(icon, readout?.text ?? '', { size: readout?.size ?? '14' }), png64: drawn }
	if (readout) return iconStyle(icon, readout.text, { size: readout.size ?? '14' })
	return iconStyle(icon, badge, { alignment: 'center:top', color: ORANGE, size: BADGE_SIZE })
}

function textStyle(text, bgcolor = CHARCOAL, size = 'auto') {
	return { text, size, color: WHITE, bgcolor }
}

/** A button running `actionId` on press, with optional feedbacks. */
function actionButton(category, name, style, actionId, options = {}, feedbacks = []) {
	return {
		type: 'button',
		category,
		name,
		style,
		steps: [{ down: [{ actionId, options }], up: [] }],
		feedbacks,
	}
}

/** A button that only runs `actionId` after being held for `holdMs`. */
function holdButton(category, name, style, holdMs, actionId, options = {}) {
	return {
		type: 'button',
		category,
		name,
		style,
		steps: [{ down: [], up: [], [holdMs]: { options: { runWhileHeld: true }, actions: [{ actionId, options }] } }],
		feedbacks: [],
	}
}

/** A display-only button. */
function monitorButton(category, name, style, feedbacks = []) {
	return { type: 'button', category, name, style, steps: [], feedbacks }
}

function note(category, text) {
	return { type: 'text', category, name: category, text }
}

/** Running = green, pending = yellow, error = red; otherwise the base (stopped) style. */
function outputStatusFeedbacks(streamId) {
	return [
		{ feedbackId: 'outStreamStatus', options: { status: 'Running', streamId }, style: { bgcolor: GREEN } },
		{ feedbackId: 'outStreamStatus', options: { status: 'Pending', streamId }, style: { bgcolor: YELLOW } },
		{ feedbackId: 'OutputError', options: { streamId }, style: { bgcolor: RED } },
	]
}

/** First listed resource keeps the pre-2.3 preset id so Companion 5 "Linked" buttons stay linked. */
function presetId(index, legacyId, newId) {
	return index === 0 ? legacyId : newId
}

/**
 * Preset definitions, built from what the device reports and regenerated whenever its
 * outputs, inputs or encoders change.
 */
module.exports = function presets() {
	const self = this
	const v = (variable) => `$(${self.label}:${variable})`
	const badgeStyle = (icon, badge, readout) => makeBadgeStyle(self, icon, badge, readout)
	const presets = {}
	const state = self.STATE || {}

	const outputs = (state.out_streams_info || [])
		.filter((stream) => stream.output_type !== 'thumbnail')
		.map((stream) => ({
			...stream,
			id: String(stream.out_stream_id),
			label: stream.name && stream.name.trim() !== '' ? stream.name.trim() : `Output ${stream.out_stream_id}`,
		}))
	const inputs = self.getInputHardwareChannels()
	const liveInputs = [...new Set([0, ...self.getLiveInputs().map((input) => input.hw)])]
	const videoEncoders = state.vid_encoder_info || []
	const audioEncoders = state.aud_encoder_info || []
	const scteEncoders = (state.data_encoder_info || []).filter((encoder) => encoder.codec === 'scte35')
	const isMax = self.getModelCapabilities(self.config?.model).platformSource === 'platformApi'

	// ---- Outputs -------------------------------------------------------------------------
	const OUTPUTS = 'Outputs'
	presets.outputs_note = note(
		OUTPUTS,
		'One toggle per output: green running, yellow starting, red error. Thumbnail outputs are not listed.',
	)
	for (const output of outputs) {
		presets[`toggle_output_${output.id}`] = actionButton(
			OUTPUTS,
			`Toggle ${output.label}`,
			iconStyle(OUTPUT_ICONS[output.output_type] || 'out_generic', output.label),
			'ToggleSpecificOutput',
			{ streamId: output.id },
			outputStatusFeedbacks(output.id),
		)
	}
	presets.enableAllOutputs = actionButton(OUTPUTS, 'Start All Outputs', iconStyle('all_start'), 'SetAllOutputs', {
		enableAll: true,
	})
	presets.disableAllOutputs = actionButton(OUTPUTS, 'Stop All Outputs', iconStyle('all_stop'), 'SetAllOutputs', {
		enableAll: false,
	})
	presets.deviceOverallStatus = monitorButton(OUTPUTS, 'Overall Output Status', iconStyle('mon_outputs', 'OUTPUTS'), [
		{ feedbackId: 'DeviceStreamStatus', options: { showText: false } },
	])

	const OUTPUT_START_STOP = 'Outputs: Start / Stop'
	for (const output of outputs) {
		const safeName = output.label.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '')
		const icon = OUTPUT_ICONS[output.output_type] || 'out_generic'
		presets[`start_output_${safeName}_${output.id}`] = actionButton(
			OUTPUT_START_STOP,
			`Start ${output.label}`,
			iconStyle(icon, output.label),
			'StartSpecificOutput',
			{ streamId: output.id },
			[
				{
					feedbackId: 'outStreamStatus',
					options: { status: 'Running', streamId: output.id },
					style: { bgcolor: GREEN },
				},
			],
		)
		presets[`stop_output_${safeName}_${output.id}`] = actionButton(
			OUTPUT_START_STOP,
			`Stop ${output.label}`,
			iconStyle(icon, output.label),
			'StopSpecificOutput',
			{ streamId: output.id },
			[{ feedbackId: 'outStreamStatus', options: { status: 'Off', streamId: output.id }, style: { bgcolor: RED } }],
		)
	}

	// ---- Inputs --------------------------------------------------------------------------
	const INPUTS = 'Inputs'
	for (const hw of inputs) {
		const sources = self.getInputTypeChoices(hw)
		if (sources.length === 0) continue

		presets[`input_signal_${hw}`] = monitorButton(
			INPUTS,
			`Input ${hw} Signal`,
			iconStyle('input_signal', `IN ${hw}\\n${v(`in_channel_${hw}_detected_format`)}`, { size: '7', bgcolor: RED }),
			[{ feedbackId: 'InputDetected', options: { hw: String(hw) } }],
		)

		for (const source of sources) {
			presets[`set_input_${hw}_${source.id.replace(/[^a-z0-9]+/gi, '_')}`] = actionButton(
				INPUTS,
				`Input ${hw}: Select ${source.label}`,
				SOURCE_ICONS[source.id]
					? badgeStyle(SOURCE_ICONS[source.id], `IN ${hw}`)
					: textStyle(`IN ${hw}\\n${source.label}`),
				`SetInputSource${hw}`,
				{ enableInputChange: true, inputType: source.id },
				[
					{
						feedbackId: 'InputSourceStatus',
						options: { hw: String(hw), targetInputType: source.label, targetInputValue: source.id, showText: false },
					},
				],
			)
		}

		if (sources.length > 1) {
			presets[`toggle_input_${hw}`] = actionButton(
				INPUTS,
				`Input ${hw}: Cycle Source (${sources.map((source) => source.label).join(' > ')})`,
				iconStyle('src_cycle', `IN ${hw} · ${v(`in_channel_${hw}_video_input`)}`),
				`ToggleInputSource${hw}`,
				{},
				[{ feedbackId: 'InputToggleStatus', options: { hw: String(hw), showText: false } }],
			)
		}
	}

	// ---- Encoders ------------------------------------------------------------------------
	videoEncoders.forEach((encoder, index) => {
		const encoderId = String(encoder.vid_encoder_id)
		const category = `Video Encoder ${encoderId}${encoder.name ? ` (${encoder.name})` : ''}`
		const badge = `#${encoderId}`
		for (const mbps of [4, 6, 8, 10, 12]) {
			presets[presetId(index, `video${mbps}m`, `video_${encoderId}_${mbps}m`)] = actionButton(
				category,
				`Video ${encoderId}: ${mbps} Mbps`,
				badgeStyle(`vbit_${mbps}`, badge),
				'SetVideoEncoderBitrate',
				{ encoderId, bitrateKbps: String(mbps * 1000) },
			)
		}
		presets[presetId(index, 'videoBumpUp', `video_${encoderId}_up`)] = actionButton(
			category,
			`Video ${encoderId}: +1 Mbps`,
			badgeStyle('vbit_up', badge),
			'AdjustVideoEncoderBitrate',
			{ encoderId, direction: 'increase', stepKbps: '1000' },
		)
		presets[presetId(index, 'videoBumpDown', `video_${encoderId}_down`)] = actionButton(
			category,
			`Video ${encoderId}: -1 Mbps`,
			badgeStyle('vbit_down', badge),
			'AdjustVideoEncoderBitrate',
			{ encoderId, direction: 'decrease', stepKbps: '1000' },
		)
	})

	audioEncoders.forEach((encoder, index) => {
		const encoderId = String(encoder.aud_encoder_id)
		const category = `Audio Encoder ${encoderId}${encoder.name ? ` (${encoder.name})` : ''}`
		const badge = `#${encoderId}`
		for (const kbps of [96, 128, 192, 256]) {
			presets[presetId(index, `audio${kbps}k`, `audio_${encoderId}_${kbps}k`)] = actionButton(
				category,
				`Audio ${encoderId}: ${kbps} kbps`,
				badgeStyle(`abit_${kbps}`, badge),
				'SetAudioEncoderBitrate',
				{ encoderId, bitrateKbps: String(kbps) },
			)
		}
		presets[presetId(index, 'audioBumpUp', `audio_${encoderId}_up`)] = actionButton(
			category,
			`Audio ${encoderId}: +64 kbps`,
			badgeStyle('abit_up', badge),
			'AdjustAudioEncoderBitrate',
			{ encoderId, direction: 'increase', stepKbps: '64' },
		)
		presets[presetId(index, 'audioBumpDown', `audio_${encoderId}_down`)] = actionButton(
			category,
			`Audio ${encoderId}: -64 kbps`,
			badgeStyle('abit_down', badge),
			'AdjustAudioEncoderBitrate',
			{ encoderId, direction: 'decrease', stepKbps: '64' },
		)
	})

	// ---- SCTE-35: one set per SCTE-35 data encoder ---------------------------------------
	const firstInputId = String(state.in_channel_ids?.[0] ?? '')
	scteEncoders.forEach((encoder, index) => {
		const encoderId = String(encoder.data_encoder_id)
		const inputId = Number(encoder.in_channel_id) >= 0 ? String(encoder.in_channel_id) : firstInputId
		const category = `SCTE-35 Encoder ${encoderId}${inputId ? ` (input ${inputId})` : ''}`
		const badge = `#${encoderId}`
		const base = { ...PPO_DEFAULTS, in_channel_id: inputId, scte35_encoder_id: encoderId }
		const id = (legacy, suffix) => presetId(index, legacy, `scte35_${encoderId}_${suffix}`)

		presets[id('scte35PpoStart', 'ppo_start')] = actionButton(
			category,
			`SCTE-35 ${encoderId}: PPO Start`,
			badgeStyle('scte_ppo_start', badge),
			'SCTE35Splice',
			{ ...base, scte35_type: 'Provider Placement Opportunity Start' },
		)
		presets[id('scte35PpoEnd', 'ppo_end')] = actionButton(
			category,
			`SCTE-35 ${encoderId}: PPO End`,
			badgeStyle('scte_ppo_end', badge),
			'SCTE35Splice',
			{ ...base, scte35_type: 'Provider Placement Opportunity End' },
		)
		for (const seconds of [30, 60]) {
			presets[id(`scte35SpliceInsert${seconds}`, `splice_${seconds}`)] = actionButton(
				category,
				`SCTE-35 ${encoderId}: Splice Insert ${seconds} s`,
				badgeStyle(`scte_splice_${seconds}`, badge),
				'SCTE35Splice',
				{ ...base, scte35_type: 'Splice Insert', dur_val: String(seconds) },
			)
		}
		presets[id('scte35Cancel', 'cancel')] = actionButton(
			category,
			`SCTE-35 ${encoderId}: Cancel`,
			badgeStyle('scte_cancel', badge),
			'SCTE35Splice',
			{ ...base, scte35_type: 'Cancel' },
		)
	})

	const SCTE = 'SCTE-35'
	presets.scte35_note = note(
		SCTE,
		scteEncoders.length > 0
			? 'Cue buttons are in each "SCTE-35 Encoder" group. LAST CUE and SEGMENT show the last cue sent (or decoded) from Companion; they read "No cue yet" until then. The DECODE buttons are tests: they decode a sample PPO cue into the SCTE-35 variables and send nothing to the device.'
			: 'This device has no SCTE-35 data encoder, so there are no cue buttons. Add one on the LiveEdge to get them. The DECODE buttons are tests and send nothing to the device.',
	)
	presets.scte35LastCommandMonitor = monitorButton(
		SCTE,
		'Last SCTE-35 Command',
		badgeStyle('scte_last_cue', 'LAST CUE', {
			text: `${v('scte35_cue_short')}\\n${v('scte35_last_command_detail')}`,
			size: '7',
		}),
	)
	presets.scte35DecodedMonitor = monitorButton(
		SCTE,
		'Last Segmentation Type',
		badgeStyle('scte_last_segment', 'SEGMENT', {
			text: `${v('scte35_segment_short')}\\n${v('scte35_segmentation_event_id_hex')}`,
			size: '7',
		}),
	)
	presets.decodeScte35Start = actionButton(
		SCTE,
		'Test: Decode PPO Start Descriptor',
		badgeStyle('scte_decode', 'PPO START'),
		'DecodeScte35Descriptor',
		{ descriptorHex: LEGACY_SCTE_START },
	)
	presets.decodeScte35End = actionButton(
		SCTE,
		'Test: Decode PPO End Descriptor',
		badgeStyle('scte_decode', 'PPO END'),
		'DecodeScte35Descriptor',
		{ descriptorHex: LEGACY_SCTE_END },
	)

	// ---- Monitoring ----------------------------------------------------------------------
	const MONITORING = 'Monitoring'
	presets.ipMonitor = monitorButton(
		MONITORING,
		'Device Name and IP',
		iconStyle('mon_device', `${v('device_name')}\\n${v('device_ip')}`, { size: '7' }),
	)
	presets.healthMonitor = monitorButton(
		MONITORING,
		'Temperature',
		iconStyle('mon_temp', `${v('healthInfoSomTemp')} °C`),
	)
	if (isMax) {
		presets.powerMonitor = monitorButton(MONITORING, 'Power Draw', iconStyle('mon_power', `${v('healthInfo12vW')} W`))
	}
	if (self.hasSupervisor()) {
		presets.cpuMonitor = monitorButton(
			MONITORING,
			'CPU Load and Temperature',
			iconStyle('mon_cpu', `${v('cpu_percent')}%\n${v('cpu_temperature')} °C`, { size: '7' }),
		)
		presets.healthStatusMonitor = monitorButton(
			MONITORING,
			'Health Status',
			iconStyle('mon_health', v('health_status'), { size: '14' }),
		)
	}
	presets.anyOutputRunning = monitorButton(
		MONITORING,
		'On Air (any output running)',
		iconStyle('mon_on_air', 'ON AIR'),
		[{ feedbackId: 'AnyOutputRunning', options: {}, style: { bgcolor: RED } }],
	)
	for (const hw of liveInputs) {
		const audioVar = hw === 0 ? 'audio_level_summary' : `in_channel_${hw}_audio_level_summary`
		presets[hw === 0 ? 'audioLevelMonitor' : `audioLevelMonitor_in${hw}`] = monitorButton(
			MONITORING,
			`Audio Levels Input ${hw}`,
			iconStyle('mon_audio', `IN ${hw}\\n${v(audioVar)}`, { size: '7' }),
			[
				{
					feedbackId: 'AudioLevelAboveThreshold',
					options: { hw: String(hw), channel: '1', window: '200ms', threshold: '-40' },
					style: { bgcolor: GREEN },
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
			textStyle(`IN ${hw}`, BLACK),
			[{ feedbackId: 'LiveThumbnailImage', options: { hw: String(hw) } }],
		)

		const mosaic = `Mosaic: Input ${hw} (4 x 3)`
		for (let row = 0; row < 3; row++) {
			for (let col = 0; col < 4; col++) {
				const tile = row * 4 + col + 1
				presets[`thumbnail_${hw === 0 ? '' : `in${hw}_`}tile_${row}_${col}`] = monitorButton(
					mosaic,
					`Input ${hw} Tile ${tile} (row ${row + 1}, column ${col + 1})`,
					textStyle('', BLACK),
					[{ feedbackId: 'LiveThumbnailTileImage', options: { hw: String(hw), row: String(row), col: String(col) } }],
				)
			}
		}
	}

	// ---- Device --------------------------------------------------------------------------
	const DEVICE = 'Device'
	presets.refreshNow = actionButton(DEVICE, 'Refresh Now', iconStyle('refresh'), 'PollNow')
	presets.deviceReset = {
		type: 'button',
		category: DEVICE,
		name: 'Reboot Device (hold 2 seconds)',
		style: badgeStyle('reboot', 'HOLD'),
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

	// Videon Supervisor firmware adds application restart and settings reset.
	if (self.hasSupervisor()) {
		presets.restartEncoder = holdButton(
			DEVICE,
			'Restart Encoder (hold 2 seconds)',
			badgeStyle('restart_encoder', 'HOLD'),
			2000,
			'RestartApplication',
			{ slug: 'videon-daemon' },
		)
		presets.resetSettings = holdButton(
			DEVICE,
			'Reset Settings (hold 5 seconds)',
			badgeStyle('reset_settings', '5s'),
			5000,
			'ResetSettings',
			{ confirm: true },
		)
	}

	return presets
}
