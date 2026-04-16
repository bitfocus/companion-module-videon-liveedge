module.exports = function presets() {
	const self = this
	const presets = {}

	const { combineRgb } = require('@companion-module/base')

	const white = combineRgb(255, 255, 255)
	const red = combineRgb(220, 53, 69)
	const green = combineRgb(0, 204, 0)
	const blue = combineRgb(0, 0, 255)
	const teal = combineRgb(0, 150, 136)
	const orange = combineRgb(255, 102, 0)
	const slate = combineRgb(55, 71, 79)

	const firstVideoEncoderId = self.STATE?.vid_encoder_ids?.[0] ? String(self.STATE.vid_encoder_ids[0]) : ''
	const firstAudioEncoderId = self.STATE?.aud_encoder_ids?.[0] ? String(self.STATE.aud_encoder_ids[0]) : ''
	const firstInputId = self.STATE?.in_channel_ids?.[0] ? String(self.STATE.in_channel_ids[0]) : ''
	const outputChoices = (self.STATE?.out_streams_info || []).filter(
		(stream) => stream.output_type !== 'thumbnail' && stream.name && stream.name.trim() !== ''
	)
	const inputSourcePresets = [
		{ value: 'input_sdi', label: 'SDI', color: blue },
		{ value: 'input_hdmi', label: 'HDMI', color: teal },
		{ value: 'input_tpg', label: 'TPG', color: orange },
	]

	const createButtonPreset = (category, name, text, bgcolor, actionId, options) => ({
		type: 'button',
		category,
		name,
		style: {
			text,
			size: '14',
			color: white,
			bgcolor,
		},
		steps: [
			{
				down: [
					{
						actionId,
						options,
					},
				],
				up: [],
			},
		],
		feedbacks: [],
	})

	const createMonitorPreset = (category, name, text, bgcolor, feedbacks = []) => ({
		type: 'button',
		category,
		name,
		style: {
			text,
			size: '14',
			color: white,
			bgcolor,
		},
		steps: [],
		feedbacks,
	})

	presets.enableAllOutputs = createButtonPreset(
		'Outputs',
		'Enable All Outputs',
		'Enable\\nOutputs',
		green,
		'SetAllOutputs',
		{ enableAll: true }
	)

	presets.disableAllOutputs = createButtonPreset(
		'Outputs',
		'Disable All Outputs',
		'Disable\\nOutputs',
		red,
		'SetAllOutputs',
		{ enableAll: false }
	)

	presets.deviceReset = createButtonPreset(
		'Commands',
		'Device Reset',
		'Device\\nReset',
		red,
		'ResetDevice',
		{}
	)

	for (const stream of outputChoices.slice(0, 6)) {
		const streamId = String(stream.out_stream_id)
		const safeName = stream.name.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '')

		presets[`start_output_${safeName}_${streamId}`] = createButtonPreset(
			'Outputs',
			`Start ${stream.name}`,
			`Start\\n${stream.name}`,
			green,
			'StartSpecificOutput',
			{
				streamId,
			}
		)

		presets[`stop_output_${safeName}_${streamId}`] = createButtonPreset(
			'Outputs',
			`Stop ${stream.name}`,
			`Stop\\n${stream.name}`,
			red,
			'StopSpecificOutput',
			{
				streamId,
			}
		)
	}

	presets.healthMonitor = {
		type: 'button',
		category: 'Monitoring',
		name: 'Health Monitor',
		style: {
			text: `$(${self.label}:healthInfoSomTemp) C`,
			size: '14',
			color: white,
			bgcolor: blue,
		},
		steps: [],
		feedbacks: [],
	}

	presets.ipMonitor = {
		type: 'button',
		category: 'Monitoring',
		name: 'IP Monitor',
		style: {
			text: `$(${self.label}:device_ip)`,
			size: '10',
			color: white,
			bgcolor: blue,
		},
		steps: [],
		feedbacks: [],
	}

	presets.audioLevelMonitor = {
		type: 'button',
		category: 'Monitoring',
		name: 'Audio Level Monitor',
		style: {
			text: `$(${self.label}:audio_level_summary)`,
			size: '10',
			color: white,
			bgcolor: teal,
		},
		steps: [],
		feedbacks: [],
	}

	presets.deviceOverallStatus = createMonitorPreset('Monitoring', 'Device Overall Status', 'Device\\nStatus', slate, [
		{
			feedbackId: 'DeviceStreamStatus',
			options: {},
		},
	])

	for (const hwChannel of [0, 1]) {
		const actionId = `SetInputSource${hwChannel}`
		const supportedInputs = typeof self.getInputTypeChoices === 'function' ? self.getInputTypeChoices(hwChannel) : []
		const supportedIds = new Set(supportedInputs.map((choice) => choice.id))

		for (const preset of inputSourcePresets) {
			if (!supportedIds.has(preset.value)) continue

			const key = `set_input_${hwChannel}_${preset.value.replace(/[^a-z0-9]+/gi, '_')}`
			presets[key] = createButtonPreset(
				'Inputs',
				`Set Input ${hwChannel} ${preset.label}`,
				`Input ${hwChannel}\\nUnknown\\nNo Signal`,
				preset.color,
				actionId,
				{
					enableInputChange: true,
					inputType: preset.value,
				}
			)
			presets[key].style.size = '12'
			presets[key].feedbacks = [
				{
					feedbackId: 'InputSourceStatus',
					options: {
						hw: String(hwChannel),
						targetInputType: preset.label,
						targetInputValue: preset.value,
					},
				},
			]
		}

		if (supportedInputs.length > 1) {
			const toggleActionId = `ToggleInputSource${hwChannel}`
			const cycleText = supportedInputs.map((choice) => choice.label).join(' -> ')
			presets[`toggle_input_${hwChannel}`] = createButtonPreset(
				'Inputs',
				`Toggle Input ${hwChannel}`,
				`Input ${hwChannel}\\nUnknown\\nNo Signal`,
				slate,
				toggleActionId,
				{}
			)
			presets[`toggle_input_${hwChannel}`].style.size = '12'
			presets[`toggle_input_${hwChannel}`].feedbacks = [
				{
					feedbackId: 'InputToggleStatus',
					options: {
						hw: String(hwChannel),
					},
				},
			]
			presets[`toggle_input_${hwChannel}`].description = `Cycles Input ${hwChannel}: ${cycleText}`
		}
	}

	presets.decodeScte35Start = createButtonPreset(
		'SCTE35',
		'Decode Start Blob',
		'Decode\\nSCTE Start',
		teal,
		'DecodeScte35Descriptor',
		{
			descriptorHex: '021c435545494800008e7fcf00005265c008080000000000000000340200',
		}
	)

	presets.decodeScte35End = createButtonPreset(
		'SCTE35',
		'Decode End Blob',
		'Decode\\nSCTE End',
		orange,
		'DecodeScte35Descriptor',
		{
			descriptorHex: '0217435545494800008E7F9F08080000000000000000350200',
		}
	)

	if (firstInputId) {
		presets.scte35SpliceInsert30 = createButtonPreset(
			'SCTE35',
			'SCTE35 Splice Insert 30s',
			'SCTE35\\nSplice 30s',
			red,
			'SCTE35Splice',
			{
				scte35_type: 'Splice Insert',
				dur_val: '30',
				preroll_val: '0',
				in_channel_id: firstInputId,
			}
		)

		presets.scte35PpoStart = createButtonPreset('SCTE35', 'PPO Start', 'SCTE35\\nPPO Start', teal, 'SCTE35Splice', {
			scte35_type: 'Provider Placement Opportunity Start',
			buildTimeSignalDescriptor: true,
			segmentation_event_id_hex: '4800008E',
			segmentation_duration_mode: 'auto',
			segmentation_duration_seconds: '60',
			delivery_not_restricted: false,
			web_delivery_allowed: false,
			no_regional_blackout: true,
			archive_allowed: true,
			device_restrictions: '3',
			segmentation_upid_type: '08',
			segmentation_upid_hex: '0000000000000000',
			segmentation_type_id_hex: '',
			segment_num: '2',
			segments_expected: '0',
			preroll_val: '0',
			in_channel_id: firstInputId,
		})

		presets.scte35PpoEnd = createButtonPreset('SCTE35', 'PPO End', 'SCTE35\\nPPO End', orange, 'SCTE35Splice', {
			scte35_type: 'Provider Placement Opportunity End',
			buildTimeSignalDescriptor: true,
			segmentation_event_id_hex: '4800008E',
			segmentation_duration_mode: 'auto',
			segmentation_duration_seconds: '60',
			delivery_not_restricted: false,
			web_delivery_allowed: true,
			no_regional_blackout: true,
			archive_allowed: true,
			device_restrictions: '3',
			segmentation_upid_type: '08',
			segmentation_upid_hex: '0000000000000000',
			segmentation_type_id_hex: '',
			segment_num: '2',
			segments_expected: '0',
			preroll_val: '0',
			in_channel_id: firstInputId,
		})
	}

	presets.scte35DecodedMonitor = {
		type: 'button',
		category: 'SCTE35',
		name: 'Decoded SCTE35 Monitor',
		style: {
			text: `$(${self.label}:scte35_segmentation_type_id)\\n$(${self.label}:scte35_segmentation_event_id_hex)`,
			size: '10',
			color: white,
			bgcolor: slate,
		},
		steps: [],
		feedbacks: [],
	}

	presets.scte35LastCommandMonitor = {
		type: 'button',
		category: 'SCTE35',
		name: 'Last SCTE35 Command Monitor',
		style: {
			text: `$(${self.label}:scte35_last_command)\\n$(${self.label}:scte35_last_command_detail)`,
			size: '10',
			color: white,
			bgcolor: slate,
		},
		steps: [],
		feedbacks: [],
	}

	if (firstVideoEncoderId) {
		const videoBitrates = [
			{ key: 'video4m', label: '4 Mbps', text: 'Video\\n4 Mbps', value: '4000', color: slate },
			{ key: 'video6m', label: '6 Mbps', text: 'Video\\n6 Mbps', value: '6000', color: teal },
			{ key: 'video8m', label: '8 Mbps', text: 'Video\\n8 Mbps', value: '8000', color: blue },
			{ key: 'video10m', label: '10 Mbps', text: 'Video\\n10 Mbps', value: '10000', color: orange },
			{ key: 'video12m', label: '12 Mbps', text: 'Video\\n12 Mbps', value: '12000', color: red },
		]

		for (const preset of videoBitrates) {
			presets[preset.key] = createButtonPreset(
				'Video Encoder',
				`Set ${preset.label}`,
				preset.text,
				preset.color,
				'SetVideoEncoderBitrate',
				{
					encoderId: firstVideoEncoderId,
					bitrateKbps: preset.value,
				}
			)
		}

		presets.videoBumpUp = createButtonPreset(
			'Video Encoder',
			'Video +1000 kbps',
			'Video\\n+1000',
			green,
			'AdjustVideoEncoderBitrate',
			{
				encoderId: firstVideoEncoderId,
				direction: 'increase',
				stepKbps: '1000',
			}
		)

		presets.videoBumpDown = createButtonPreset(
			'Video Encoder',
			'Video -1000 kbps',
			'Video\\n-1000',
			red,
			'AdjustVideoEncoderBitrate',
			{
				encoderId: firstVideoEncoderId,
				direction: 'decrease',
				stepKbps: '1000',
			}
		)
	}

	if (firstAudioEncoderId) {
		const audioBitrates = [
			{ key: 'audio96k', label: '96 kbps', text: 'Audio\\n96k', value: '96', color: slate },
			{ key: 'audio128k', label: '128 kbps', text: 'Audio\\n128k', value: '128', color: teal },
			{ key: 'audio192k', label: '192 kbps', text: 'Audio\\n192k', value: '192', color: blue },
			{ key: 'audio256k', label: '256 kbps', text: 'Audio\\n256k', value: '256', color: orange },
		]

		for (const preset of audioBitrates) {
			presets[preset.key] = createButtonPreset(
				'Audio Encoder',
				`Set ${preset.label}`,
				preset.text,
				preset.color,
				'SetAudioEncoderBitrate',
				{
					encoderId: firstAudioEncoderId,
					bitrateKbps: preset.value,
				}
			)
		}

		presets.audioBumpUp = createButtonPreset(
			'Audio Encoder',
			'Audio +64 kbps',
			'Audio\\n+64',
			green,
			'AdjustAudioEncoderBitrate',
			{
				encoderId: firstAudioEncoderId,
				direction: 'increase',
				stepKbps: '64',
			}
		)

		presets.audioBumpDown = createButtonPreset(
			'Audio Encoder',
			'Audio -64 kbps',
			'Audio\\n-64',
			red,
			'AdjustAudioEncoderBitrate',
			{
				encoderId: firstAudioEncoderId,
				direction: 'decrease',
				stepKbps: '64',
			}
		)
	}

	return presets
}
