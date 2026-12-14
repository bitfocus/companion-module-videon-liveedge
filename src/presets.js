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
/**
 * Ends bottom-aligned readout text with an invisible line, so Companion (which strips
 * blank lines and sets text ~1 px from the edge) draws it a line higher, clear of the outline.
 */
/** Blank lines that push one line of centred 11-point text to just above the bottom edge. */
const HALF_LIFT = '\u200B\\n\u200B\\n\u200B\\n'
const LIFT = '\\n\u200B'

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

/** A heading (and optional description) that starts a sub-group inside a preset group. */
function note(category, heading, text = '') {
	return { type: 'text', category, name: heading, text }
}

/**
 * Preset groups. Companion lists a module's groups alphabetically, so a number in front
 * of each name keeps them in a working order rather than A-Z.
 */
const GROUPS = {
	inputs: '1. Inputs',
	video: (id, name) => `2. Video Encoder ${id}${name ? ` (${name})` : ''}`,
	audio: (id, name) => `3. Audio Encoder ${id}${name ? ` (${name})` : ''}`,
	scte: (id, input) => `4. SCTE-35 Encoder ${id}${input ? ` (input ${input})` : ''}`,
	outputs: '5. Outputs',
	outputsStartStop: '5. Outputs: Start / Stop',
	device: '6. Device',
	monitoring: '7. Monitoring',
	mosaic: (hw) => `8. Mosaic: Input ${hw} (4 x 3)`,
}

/** Characters that fit on one line of 14-point key text (a longer single word is still kept, up to 9). */
const NAME_LINE_LENGTH = 7

/**
 * Wrap a name the way Companion would and keep the first two lines, so a long output
 * name doesn't run over its icon: "HLS 720P to Snapshot" -> "HLS\n720P to".
 * A one-line name gets an invisible second line, so on the bottom-aligned key it starts
 * on the same line as a two-line name (top-justified) rather than dropping to the edge.
 */
function twoLines(name, width = NAME_LINE_LENGTH) {
	const lines = []
	let current = ''
	for (const word of String(name).split(/\s+/).filter(Boolean)) {
		const piece = word.slice(0, width + 2)
		if (!current) current = piece
		else if (`${current} ${piece}`.length <= width) current = `${current} ${piece}`
		else {
			lines.push(current)
			current = piece
		}
		if (lines.length === 2) break
	}
	if (current && lines.length < 2) lines.push(current)
	if (lines.length === 1) lines.push('\u200B')
	return lines.join('\\n')
}

/** Longest name drawn across the top of a key; longer names are cut so the text stays readable. */
const BADGE_NAME_LENGTH = 12

/**
 * A name as one line for the top of a key: capitals, only the characters the drawn
 * lettering has, cut to BADGE_NAME_LENGTH. "H.264 1080p" -> "H.264 1080P". Falls back
 * when nothing usable is left.
 */
function badgeName(name, fallback) {
	const text = String(name || '')
		.toUpperCase()
		.replace(/[_/]+/g, ' ')
		.replace(/[^0-9A-Z.\- ]+/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, BADGE_NAME_LENGTH)
		.trim()
	return text || fallback
}

/** Audio encoder icon for a device codec value (mpeg4_aac, opus, ...). */
function audioCodecKey(codec) {
	if (/aac/i.test(codec || '')) return 'aac'
	if (/opus/i.test(codec || '')) return 'opus'
	return 'any'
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
 * outputs, inputs or encoders change. Insertion order matters: inside a group, presets
 * appear in the order they are added, and a `note` starts a new headed sub-group.
 */
module.exports = function presets() {
	const self = this
	const v = (variable) => `$(${self.label}:${variable})`
	const badgeStyle = (icon, badge, readout) => makeBadgeStyle(self, icon, badge, readout)
	/** For feedback styles: the icon with its ID drawn if ready, else the plain icon. */
	const badgedOrPlain = (icon, badge) => self.getBadgedIcon?.(icon, badge) || ICONS[icon]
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

	// ---- 1. Inputs: per input, its signal, source buttons and live thumbnail ------------------
	const INPUTS = GROUPS.inputs
	for (const hw of [...new Set([...inputs, ...liveInputs])].sort((a, b) => a - b)) {
		const sources = inputs.includes(hw) ? self.getInputTypeChoices(hw) : []
		const hasThumbnail = liveInputs.includes(hw)
		if (sources.length === 0 && !hasThumbnail) continue
		presets[`inputs_note_${hw}`] = note(
			INPUTS,
			`Input ${hw}`,
			'Signal: green with signal, red without; the icon shows the selected connector. Source buttons light green when selected with signal.',
		)

		if (sources.length > 0) {
			const badge = `IN ${hw}`
			presets[`input_signal_${hw}`] = monitorButton(
				INPUTS,
				`Input ${hw} Signal`,
				{
					...badgeStyle('in_signal', badge, { text: `${v(`in_channel_${hw}_format`)}${LIFT}`, size: '14' }),
					bgcolor: RED,
				},
				[
					{ feedbackId: 'InputDetected', options: { hw: String(hw) } },
					...[
						['input_sdi', 'in_sdi'],
						['input_hdmi', 'in_hdmi'],
						['input_tpg', 'in_tpg'],
					].map(([source, icon]) => ({
						feedbackId: 'InputSourceIs',
						options: { hw: String(hw), source },
						style: { png64: badgedOrPlain(icon, badge) },
					})),
				],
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
					// Smaller text so the longest source name (IN 0 · HDMI) stays on one line under the icon.
					// Centred under three blank lines, it sits about half a line above the bottom edge.
					iconStyle('src_cycle', `${HALF_LIFT}IN ${hw} · ${v(`in_channel_${hw}_video_input`)}`, {
						size: '11',
						alignment: 'center:center',
					}),
					`ToggleInputSource${hw}`,
					{},
					[{ feedbackId: 'InputToggleStatus', options: { hw: String(hw), showText: false } }],
				)
			}
		}

		if (hasThumbnail) {
			presets[hw === 0 ? 'thumbnailMonitor' : `thumbnailMonitor_in${hw}`] = monitorButton(
				INPUTS,
				`Thumbnail Input ${hw}`,
				textStyle(`IN ${hw}`, BLACK),
				[{ feedbackId: 'LiveThumbnailImage', options: { hw: String(hw) } }],
			)
		}
	}

	// ---- 2. Video encoders -----------------------------------------------------------------
	videoEncoders.forEach((encoder, index) => {
		const encoderId = String(encoder.vid_encoder_id)
		const category = GROUPS.video(encoderId, encoder.name)
		const badge = badgeName(encoder.name, `#${encoderId}`)
		for (const mbps of [4, 6, 8, 10, 12]) {
			presets[presetId(index, `video${mbps}m`, `video_${encoderId}_${mbps}m`)] = actionButton(
				category,
				`Video ${encoderId}: ${mbps} Mbps`,
				badgeStyle(`vbit_${mbps}`, badge),
				'SetVideoEncoderBitrate',
				{ encoderId, bitrateKbps: String(mbps * 1000) },
			)
		}
		const bump = (id, name, icon, direction, stepKbps) => {
			presets[id] = actionButton(
				category,
				`Video ${encoderId}: ${name}`,
				badgeStyle(icon, badge),
				'AdjustVideoEncoderBitrate',
				{
					encoderId,
					direction,
					stepKbps,
				},
			)
		}
		bump(presetId(index, 'videoBumpUp', `video_${encoderId}_up`), '+1 Mbps', 'vbit_up', 'increase', '1000')
		bump(presetId(index, 'videoBumpDown', `video_${encoderId}_down`), '-1 Mbps', 'vbit_down', 'decrease', '1000')
		bump(`video_${encoderId}_up_1k`, '+1 kbps', 'vbit_up_1k', 'increase', '1')
		bump(`video_${encoderId}_down_1k`, '-1 kbps', 'vbit_down_1k', 'decrease', '1')
	})

	// ---- 3. Audio encoders: speaker and codec, bitrate underneath ----------------------------
	audioEncoders.forEach((encoder, index) => {
		const encoderId = String(encoder.aud_encoder_id)
		const category = GROUPS.audio(encoderId, encoder.name)
		const badge = badgeName(encoder.name, `#${encoderId}`)
		const codec = audioCodecKey(encoder.codec)
		for (const kbps of [96, 128, 192, 256]) {
			presets[presetId(index, `audio${kbps}k`, `audio_${encoderId}_${kbps}k`)] = actionButton(
				category,
				`Audio ${encoderId}: ${kbps} kbps`,
				badgeStyle(`abit_${codec}_${kbps}`, badge),
				'SetAudioEncoderBitrate',
				{ encoderId, bitrateKbps: String(kbps) },
			)
		}
	})

	// ---- 4. SCTE-35: one set per SCTE-35 data encoder ---------------------------------------
	const firstInputId = String(state.in_channel_ids?.[0] ?? '')
	scteEncoders.forEach((encoder, index) => {
		const encoderId = String(encoder.data_encoder_id)
		const inputId = Number(encoder.in_channel_id) >= 0 ? String(encoder.in_channel_id) : firstInputId
		const category = GROUPS.scte(encoderId, inputId)
		const badge = badgeName(encoder.name, `#${encoderId}`)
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
		for (const seconds of [15, 30, 60, 90]) {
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

	// ---- 5. Outputs ------------------------------------------------------------------------
	const OUTPUTS = GROUPS.outputs
	presets.outputs_note = note(
		OUTPUTS,
		'Outputs',
		'One toggle per output: green running, yellow starting, red error. OUTPUTS shows all outputs at once: green all running, black all off, orange mixed. Thumbnail outputs are not listed.',
	)
	for (const output of outputs) {
		presets[`toggle_output_${output.id}`] = actionButton(
			OUTPUTS,
			`Toggle ${output.label}`,
			iconStyle(OUTPUT_ICONS[output.output_type] || 'out_generic', twoLines(output.label)),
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
	presets.deviceOverallStatus = monitorButton(
		OUTPUTS,
		'Overall Output Status (green all running, black all off, orange mixed)',
		iconStyle('mon_outputs'),
		[{ feedbackId: 'DeviceStreamStatus', options: { showText: false } }],
	)

	const OUTPUT_START_STOP = GROUPS.outputsStartStop
	for (const output of outputs) {
		const safeName = output.label.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '')
		const icon = OUTPUT_ICONS[output.output_type] || 'out_generic'
		presets[`start_output_${safeName}_${output.id}`] = actionButton(
			OUTPUT_START_STOP,
			`Start ${output.label}`,
			iconStyle(icon, twoLines(output.label)),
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
			iconStyle(icon, twoLines(output.label)),
			'StopSpecificOutput',
			{ streamId: output.id },
			[{ feedbackId: 'outStreamStatus', options: { status: 'Off', streamId: output.id }, style: { bgcolor: RED } }],
		)
	}

	// ---- 6. Device -------------------------------------------------------------------------
	const DEVICE = GROUPS.device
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
			badgeStyle('reset_settings', 'HOLD FOR 5s'),
			5000,
			'ResetSettings',
			{ confirm: true },
		)
	}

	// ---- 7. Monitoring ---------------------------------------------------------------------
	const MONITORING = GROUPS.monitoring
	presets.monitoring_note = note(MONITORING, 'Device')
	presets.ipMonitor = monitorButton(
		MONITORING,
		'Device Name and IP',
		iconStyle('mon_device', `${v('device_name_short')}\\n${v('device_ip')}${LIFT}`, { size: '7' }),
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
			iconStyle('mon_cpu', `${v('cpu_percent')}%\\n${v('cpu_temperature')} °C${LIFT}`, { size: 10 }),
		)
		presets.healthStatusMonitor = monitorButton(
			MONITORING,
			'Health Status',
			iconStyle('mon_health', `${v('health_status')}${LIFT}`, { size: '14' }),
		)
	}
	presets.monitoring_signal_note = note(MONITORING, 'On air and audio')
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
			iconStyle('mon_audio', `IN ${hw}\\n${v(audioVar)}${LIFT}`, { size: '7' }),
			[
				{
					feedbackId: 'AudioLevelAboveThreshold',
					options: { hw: String(hw), channel: '1', window: '200ms', threshold: '-40' },
					style: { bgcolor: GREEN },
				},
			],
		)
	}

	presets.scte35_note = note(
		MONITORING,
		'SCTE-35',
		scteEncoders.length > 0
			? 'Cue buttons are in each "SCTE-35 Encoder" group. LAST CUE and SEGMENT show the last cue sent (or decoded) from Companion; they read "No cue yet" until then. The DECODE buttons are tests: they decode a sample PPO cue into the SCTE-35 variables and send nothing to the device.'
			: 'This device has no SCTE-35 data encoder, so there are no cue buttons. Add one on the LiveEdge to get them. The DECODE buttons are tests and send nothing to the device.',
	)
	presets.scte35LastCommandMonitor = monitorButton(
		MONITORING,
		'Last SCTE-35 Command',
		badgeStyle('scte_last_cue', 'LAST CUE', {
			text: `${v('scte35_cue_short')}\\n${v('scte35_last_command_detail')}${LIFT}`,
			size: '7',
		}),
	)
	presets.scte35DecodedMonitor = monitorButton(
		MONITORING,
		'Last Segmentation Type',
		badgeStyle('scte_last_segment', 'SEGMENT', {
			text: `${v('scte35_segment_short')}\\n${v('scte35_segmentation_event_id_hex')}${LIFT}`,
			size: '7',
		}),
	)
	presets.decodeScte35Start = actionButton(
		MONITORING,
		'Test: Decode PPO Start Descriptor',
		badgeStyle('scte_decode', 'PPO START'),
		'DecodeScte35Descriptor',
		{ descriptorHex: LEGACY_SCTE_START },
	)
	presets.decodeScte35End = actionButton(
		MONITORING,
		'Test: Decode PPO End Descriptor',
		badgeStyle('scte_decode', 'PPO END'),
		'DecodeScte35Descriptor',
		{ descriptorHex: LEGACY_SCTE_END },
	)

	// ---- 8. Mosaic -------------------------------------------------------------------------
	for (const hw of liveInputs) {
		const mosaic = GROUPS.mosaic(hw)
		presets[`mosaic_note_${hw}`] = note(
			mosaic,
			`Input ${hw}`,
			'Twelve keys that together show one live input, with audio meters along the bottom row. Place them as a 4 x 3 block.',
		)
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

	return presets
}
