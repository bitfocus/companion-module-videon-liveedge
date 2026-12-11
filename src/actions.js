const { InstanceStatus } = require('@companion-module/base')
const { UPDATE_SKIPPED } = require('./constants')
const {
	buildSegmentationDescriptor,
	decodeSegmentationDescriptorHex,
	describeSegmentationType,
	shortSegmentationType,
} = require('./scte35')

const SCTE35_PPO_START = 'Provider Placement Opportunity Start'
const SCTE35_PPO_END = 'Provider Placement Opportunity End'

function createBooleanOption(id, label, defaultValue, tooltip) {
	return {
		type: 'checkbox',
		id,
		label,
		default: defaultValue,
		tooltip,
	}
}

function createDropdownOption(id, label, defaultValue, choices, tooltip) {
	return {
		type: 'dropdown',
		id,
		label,
		default: defaultValue,
		choices,
		allowCustom: false,
		tooltip,
	}
}

function createEncoderOption(label, choices, tooltip) {
	return createDropdownOption('encoderId', label, choices[0]?.id || '', choices, tooltip)
}

function createKbpsOption(id, label, defaultValue) {
	return {
		type: 'textinput',
		label,
		id,
		default: defaultValue,
		useVariables: true,
	}
}

const DIRECTION_OPTION = createDropdownOption('direction', 'Direction', 'increase', [
	{ id: 'increase', label: 'Increase' },
	{ id: 'decrease', label: 'Decrease' },
])

/** Safety catch for destructive device commands: off by default. */
/** How a request ends when the device goes down mid-request. */
const DROPPED_CONNECTION = /timed out|aborted|ECONNRESET|ECONNREFUSED|UND_ERR_SOCKET|socket hang up|fetch failed/i

const CONFIRM_OPTION = {
	type: 'checkbox',
	id: 'confirm',
	label: 'I understand this interrupts the device (required)',
	default: false,
}

function parsePositiveInt(value, fallback) {
	return Math.max(1, parseInt(value, 10) || fallback)
}

/** Read the writable bitrate (`bitrate.value` or a numeric `bitrate`), or null. */
function readBitrate(encoderConfig, { allowCurrent = false } = {}) {
	if (typeof encoderConfig?.bitrate?.value === 'number') return encoderConfig.bitrate.value
	if (typeof encoderConfig?.bitrate === 'number') return encoderConfig.bitrate
	if (allowCurrent && typeof encoderConfig?.current_bitrate === 'number') return encoderConfig.current_bitrate
	return null
}

function writeBitrate(encoderConfig, kbps) {
	if (typeof encoderConfig.bitrate === 'object' && encoderConfig.bitrate !== null) {
		encoderConfig.bitrate.value = kbps
	} else {
		encoderConfig.bitrate = kbps
	}
}

/** Mutator that sets `config[field].value`, failing if the device does not expose the field. */
function setObjectField(kind, field, value) {
	return (encoderConfig) => {
		if (!encoderConfig[field] || typeof encoderConfig[field] !== 'object') {
			return `${kind} encoder does not expose ${field}`
		}
		encoderConfig[field].value = value
	}
}

/** True when the encoder config has a bitrate field that can be written. */
function hasWritableBitrate(encoderConfig) {
	const bitrate = encoderConfig?.bitrate
	return (typeof bitrate === 'object' && bitrate !== null) || typeof bitrate === 'number'
}

/**
 * Wrap an action so options marked `useVariables` arrive with variables already
 * substituted (API 1.x does not do this automatically).
 */
function resolveVariableOptions(action) {
	const variableIds = (action.options || []).filter((option) => option.useVariables).map((option) => option.id)
	if (variableIds.length === 0) return action

	return {
		...action,
		callback: async (event, context) => {
			const options = { ...event.options }
			for (const id of variableIds) {
				if (typeof options[id] === 'string' && options[id].includes('$(')) {
					options[id] = await context.parseVariablesInString(options[id])
				}
			}
			return action.callback({ ...event, options }, context)
		},
	}
}

function scte35SpliceOptions(inputChoices, scte35EncoderChoices) {
	return [
		createDropdownOption('scte35_type', 'SCTE35 Command Type', 'Splice Insert', [
			{ id: 'Splice Insert', label: 'Splice Insert' },
			{
				id: 'Provider Placement Opportunity Start',
				label: 'Provider Placement Opportunity Start',
			},
			{
				id: 'Provider Placement Opportunity End',
				label: 'Provider Placement Opportunity End',
			},
			{ id: 'Cancel', label: 'Cancel' },
		]),
		{
			type: 'checkbox',
			label: 'Build Time Signal Descriptor in Companion',
			id: 'buildTimeSignalDescriptor',
			default: true,
		},
		{
			type: 'textinput',
			label: 'Provider Placement Opportunity Start Entry (raw hex)',
			id: 'time_signal_start_entry',
			default: '021c435545494800008e7fcf00005265c008080000000000000000340200',
			useVariables: false,
			isVisible: (options) => options.buildTimeSignalDescriptor !== true,
		},
		{
			type: 'textinput',
			label: 'Provider Placement Opportunity End Entry (raw hex)',
			id: 'time_signal_end_entry',
			default: '0217435545494800008E7F9F08080000000000000000350200',
			useVariables: false,
			isVisible: (options) => options.buildTimeSignalDescriptor !== true,
		},
		{
			type: 'textinput',
			label: 'Segmentation Event ID (hex)',
			id: 'segmentation_event_id_hex',
			default: '4800008E',
			useVariables: true,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'dropdown',
			label: 'Segmentation Duration Mode',
			id: 'segmentation_duration_mode',
			default: 'auto',
			choices: [
				{ id: 'auto', label: 'Auto (Start=On, End=Off)' },
				{ id: 'include', label: 'Include Duration' },
				{ id: 'exclude', label: 'Exclude Duration' },
			],
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'textinput',
			label: 'Segmentation Duration (seconds)',
			id: 'segmentation_duration_seconds',
			default: '60',
			useVariables: true,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				options.segmentation_duration_mode !== 'exclude' &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'checkbox',
			label: 'Delivery Not Restricted',
			id: 'delivery_not_restricted',
			default: false,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'checkbox',
			label: 'Web Delivery Allowed',
			id: 'web_delivery_allowed',
			default: false,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				options.delivery_not_restricted !== true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'checkbox',
			label: 'No Regional Blackout',
			id: 'no_regional_blackout',
			default: false,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				options.delivery_not_restricted !== true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'checkbox',
			label: 'Archive Allowed',
			id: 'archive_allowed',
			default: true,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				options.delivery_not_restricted !== true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'dropdown',
			label: 'Device Restrictions',
			id: 'device_restrictions',
			default: '3',
			choices: [
				{ id: '0', label: 'Restrict Group 0' },
				{ id: '1', label: 'Restrict Group 1' },
				{ id: '2', label: 'Restrict Group 2' },
				{ id: '3', label: 'None / Unrestricted' },
			],
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				options.delivery_not_restricted !== true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'textinput',
			label: 'Segmentation UPID Type (hex)',
			id: 'segmentation_upid_type',
			default: '08',
			useVariables: true,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'textinput',
			label: 'Segmentation UPID (hex)',
			id: 'segmentation_upid_hex',
			default: '0000000000000000',
			useVariables: true,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'textinput',
			label: 'Segmentation Type ID (hex, blank = default)',
			id: 'segmentation_type_id_hex',
			default: '',
			useVariables: true,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'textinput',
			label: 'Segment Number',
			id: 'segment_num',
			default: '2',
			useVariables: true,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'textinput',
			label: 'Segments Expected',
			id: 'segments_expected',
			default: '0',
			useVariables: true,
			isVisible: (options) =>
				options.buildTimeSignalDescriptor === true &&
				(options.scte35_type === 'Provider Placement Opportunity Start' ||
					options.scte35_type === 'Provider Placement Opportunity End'),
		},
		{
			type: 'textinput',
			label: 'SCTE35 Splice Insert Duration (seconds)',
			id: 'dur_val',
			default: '30',
			useVariables: false,
			regex: '\\d+',
		},
		{
			type: 'textinput',
			label: 'SCTE35 Preroll (ms)',
			id: 'preroll_val',
			default: '0',
			useVariables: false,
			regex: '\\d+',
		},
		createDropdownOption('in_channel_id', 'Select Input Channel ID', inputChoices[0]?.id || '', inputChoices),
		createDropdownOption(
			'scte35_encoder_id',
			'SCTE-35 Encoder',
			'auto',
			[{ id: 'auto', label: 'Auto (match selected input)' }, ...scte35EncoderChoices],
			'Which SCTE-35 data encoder receives the command. Auto uses the encoder on the selected input.',
		),
	]
}

/** Map the SCTE35Splice action options onto the descriptor builder inputs. */
function buildScte35Descriptor(options) {
	const isStart = options.scte35_type === SCTE35_PPO_START
	if (options.buildTimeSignalDescriptor !== true) {
		return isStart ? options.time_signal_start_entry : options.time_signal_end_entry
	}

	const durationMode = options.segmentation_duration_mode || 'auto'
	const includeDuration = durationMode === 'include' ? true : durationMode === 'exclude' ? false : isStart
	return buildSegmentationDescriptor({
		segmentationEventIdHex: options.segmentation_event_id_hex,
		includeDuration,
		durationSeconds: options.segmentation_duration_seconds,
		deliveryNotRestricted: options.delivery_not_restricted !== false,
		webDeliveryAllowed: options.web_delivery_allowed === true,
		noRegionalBlackout: options.no_regional_blackout === true,
		archiveAllowed: options.archive_allowed !== false,
		deviceRestrictions: options.device_restrictions,
		segmentationUpidType: options.segmentation_upid_type,
		segmentationUpidHex: options.segmentation_upid_hex,
		segmentationTypeId: options.segmentation_type_id_hex || (isStart ? '34' : '35'),
		segmentNum: options.segment_num,
		segmentsExpected: options.segments_expected,
	})
}

module.exports = {
	updateActions() {
		const streamChoices = this.getOutStreamChoices()
		const inputChoices = this.getInputChoices()
		const videoEncoderChoices = this.getVideoEncoderChoices()
		const audioEncoderChoices = this.getAudioEncoderChoices()

		/** Run a device write; log the outcome and refresh state on success. */
		const runUpdate = async (update, failureLabel, successLabel) => {
			const result = await update
			if (result.status !== 'success') {
				this.log('error', `${failureLabel}: ${result.response}`)
				return false
			}

			if (successLabel) this.log('info', successLabel)
			if (!result.skipped) await this.requestActionRefresh()
			return true
		}

		const createSetInputAction = (hwChannel) => {
			const choices = this.getInputTypeChoices(hwChannel)
			return {
				name: `Input ${hwChannel}: Set Source`,
				description: `Set input type for hardware input ${hwChannel}`,
				options: [
					createBooleanOption('enableInputChange', 'Enable Input Type Change', true),
					createDropdownOption('inputType', 'Input Type', choices[0]?.id || '', choices),
				],
				callback: async (event) => {
					if (!event.options.enableInputChange) return

					await runUpdate(
						this.updateInputChannelByHardware(hwChannel, (channelConfig) => {
							if (!channelConfig.video_input) return `Input ${hwChannel} does not expose video_input`
							channelConfig.video_input.value = event.options.inputType
						}),
						`Failed to update Input ${hwChannel}`,
						`Input ${hwChannel} set to '${event.options.inputType}'`,
					)
				},
			}
		}

		const createToggleInputAction = (hwChannel) => {
			const choices = this.getInputTypeChoices(hwChannel).map((choice) => choice.id)
			return {
				name: `Input ${hwChannel}: Toggle Source`,
				description: `Cycle input type for hardware input ${hwChannel}`,
				options: [],
				callback: async () => {
					await runUpdate(
						this.updateInputChannelByHardware(hwChannel, (channelConfig) => {
							if (!channelConfig.video_input) return `Input ${hwChannel} does not expose video_input`
							const currentIndex = choices.indexOf(channelConfig.video_input.value)
							channelConfig.video_input.value = choices[(currentIndex + 1) % choices.length]
						}),
						`Failed to toggle Input ${hwChannel}`,
						`Input ${hwChannel} toggled successfully`,
					)
				},
			}
		}

		const STREAM_MODES = {
			single: {
				name: 'Output: Enable / Disable',
				description: 'Enable or disable the selected output',
				targetsOne: true,
				nextEnable: (current, options) => options.enableStream === true,
			},
			startSpecific: {
				name: 'Output: Start',
				description: 'Enable (start) the selected output',
				targetsOne: true,
				nextEnable: () => true,
			},
			stopSpecific: {
				name: 'Output: Stop',
				description: 'Disable (stop) the selected output',
				targetsOne: true,
				nextEnable: () => false,
			},
			toggleSpecific: {
				name: 'Output: Toggle',
				description: 'Start the selected output if it is stopped, otherwise stop it',
				targetsOne: true,
				nextEnable: (current) => !current,
			},
			all: {
				name: 'Outputs: Start / Stop All',
				description: 'Enable or disable every output (thumbnail outputs are left alone)',
				nextEnable: (current, options) => options.enableAll === true,
			},
			toggle: {
				name: 'Outputs: Toggle All',
				description: 'Invert the enabled state of every output (thumbnail outputs are left alone)',
				nextEnable: (current) => !current,
			},
		}

		const createSetStreamsAction = (modeId) => {
			const mode = STREAM_MODES[modeId]
			const options = []
			if (mode.targetsOne) {
				options.push(
					createDropdownOption(
						'streamId',
						'Select Stream ID',
						streamChoices[0]?.id || '',
						streamChoices,
						'Choose a stream ID to start or stop.',
					),
				)
			}
			if (modeId === 'single') {
				options.push(
					createBooleanOption(
						'enableStream',
						'Enable Stream',
						true,
						'Check to enable the stream; uncheck to disable it.',
					),
				)
			}
			if (modeId === 'all') {
				options.push(
					createBooleanOption('enableAll', 'Enable All Outputs', true, 'Enable or disable all output streams'),
				)
			}

			return {
				name: mode.name,
				description: mode.description,
				options,
				callback: async (event) => {
					const targetIds = mode.targetsOne ? [event.options.streamId] : this.STATE.out_stream_ids || []
					let wrote = false

					// Sequential on purpose: the appliance handles one config write at a time best.
					for (const streamId of targetIds) {
						if (streamId === undefined || streamId === null || streamId === '') continue

						const result = await this.updateOutStream(streamId, (outputDetail) => {
							// Thumbnail outputs are never user outputs. Bulk actions also leave alone any
							// output whose name contains "sKiP", so it can be excluded from "all outputs".
							const excludedFromBulk = !mode.targetsOne && outputDetail.name?.includes('sKiP')
							if (outputDetail.output_type?.value === 'thumbnail' || excludedFromBulk) {
								return UPDATE_SKIPPED
							}
							outputDetail.enable = mode.nextEnable(Boolean(outputDetail.enable), event.options)
						})

						if (result.status !== 'success') {
							this.log('error', `Failed to update stream ${streamId}: ${result.response}`)
						} else if (!result.skipped) {
							wrote = true
						}
					}

					if (wrote) await this.requestActionRefresh()
				},
			}
		}

		const createEncoderActions = (kind, choices, updateEncoder, defaults) => {
			const lower = kind.toLowerCase()
			return {
				adjust: {
					name: `${kind} Encoder: Adjust Bitrate`,
					description: `Increase or decrease ${
						lower === 'audio' ? 'an' : 'a'
					} ${lower} encoder bitrate by a fixed amount in kbps`,
					options: [
						createEncoderOption(`${kind} Encoder`, choices, defaults.tooltip),
						DIRECTION_OPTION,
						createKbpsOption('stepKbps', 'Step Amount (kbps)', String(defaults.step)),
					],
					callback: async (event) => {
						const { encoderId, direction } = event.options
						const stepKbps = parsePositiveInt(event.options.stepKbps, defaults.step)
						await runUpdate(
							updateEncoder(encoderId, (encoderConfig) => {
								const current = readBitrate(encoderConfig, { allowCurrent: defaults.allowCurrent })
								if (current === null) return `${kind} encoder configuration does not contain a writable bitrate field`
								writeBitrate(
									encoderConfig,
									direction === 'decrease' ? Math.max(1, current - stepKbps) : current + stepKbps,
								)
							}),
							`Failed to adjust ${lower} encoder bitrate for encoder ${encoderId}`,
							`Adjusted ${lower} encoder ${encoderId} bitrate ${direction} by ${stepKbps} kbps`,
						)
					},
				},
				set: {
					name: `${kind} Encoder: Set Bitrate`,
					description: `Set ${lower === 'audio' ? 'an' : 'a'} ${lower} encoder bitrate in kbps`,
					options: [
						createEncoderOption(`${kind} Encoder`, choices, defaults.tooltip),
						createKbpsOption('bitrateKbps', 'Bitrate (kbps)', String(defaults.bitrate)),
					],
					callback: async (event) => {
						const { encoderId } = event.options
						const bitrateKbps = parsePositiveInt(event.options.bitrateKbps, defaults.bitrate)
						await runUpdate(
							updateEncoder(encoderId, (encoderConfig) => {
								if (!hasWritableBitrate(encoderConfig)) {
									return `${kind} encoder configuration does not contain a writable bitrate field`
								}
								writeBitrate(encoderConfig, bitrateKbps)
							}),
							`Failed to set ${lower} encoder bitrate for encoder ${encoderId}`,
							`Set ${lower} encoder ${encoderId} bitrate to ${bitrateKbps} kbps`,
						)
					},
				},
				mode: {
					name: `${kind} Encoder: Set Bitrate Mode`,
					description: `Set the ${lower} encoder bitrate mode`,
					options: [
						createEncoderOption(`${kind} Encoder`, choices),
						createDropdownOption('mode', 'Encoding Mode', 'variable', defaults.modes),
					],
					callback: async (event) => {
						const { encoderId, mode } = event.options
						await runUpdate(
							updateEncoder(encoderId, setObjectField(kind, 'bitrate_mode', mode)),
							`Failed to update ${lower} encoder ${encoderId}`,
							`Set ${lower} encoder ${encoderId} bitrate mode to ${mode}`,
						)
					},
				},
			}
		}

		const video = createEncoderActions('Video', videoEncoderChoices, (id, fn) => this.updateVideoEncoder(id, fn), {
			step: 1000,
			bitrate: 8000,
			allowCurrent: true,
			tooltip: 'Choose which video encoder to adjust.',
			modes: [
				{ id: 'constant', label: 'Constant' },
				{ id: 'variable', label: 'Variable' },
				{ id: 'constant_strict', label: 'Constant Strict' },
			],
		})

		const audio = createEncoderActions('Audio', audioEncoderChoices, (id, fn) => this.updateAudioEncoder(id, fn), {
			step: 64,
			bitrate: 128,
			modes: [
				{ id: 'constant', label: 'Constant' },
				{ id: 'variable', label: 'Variable' },
			],
		})

		const publishScteState = (values) => {
			Object.assign(this.STATE, values)
			this.checkVariables()
			this.checkFeedbacks('ScteLastDecodeType')
		}

		const applyDecodedScte35Descriptor = (decoded) => {
			const description = describeSegmentationType(decoded.segmentationTypeId)
			const short = shortSegmentationType(decoded.segmentationTypeId)
			publishScteState({
				scte35_last_command: description,
				scte35_last_command_detail: decoded.segmentationEventIdHex,
				scte35_cue_short: short,
				scte35_segment_short: `${decoded.segmentationTypeId} ${short}`,
				scte35_decoded_raw: JSON.stringify(decoded),
				scte35_identifier: decoded.identifier,
				scte35_segmentation_event_id_hex: decoded.segmentationEventIdHex,
				scte35_segmentation_type_id: `${decoded.segmentationTypeId} (${description})`,
				scte35_duration_seconds:
					decoded.durationSeconds === null || decoded.durationSeconds === undefined
						? ''
						: String(decoded.durationSeconds),
				scte35_upid_type: decoded.segmentationUpidType,
				scte35_upid_hex: decoded.segmentationUpidHex,
				scte35_segment_num: String(decoded.segmentNum),
				scte35_segments_expected: String(decoded.segmentsExpected),
				scte35_delivery_not_restricted: String(decoded.deliveryNotRestricted),
				scte35_web_delivery_allowed: String(decoded.webDeliveryAllowed),
				scte35_no_regional_blackout: String(decoded.noRegionalBlackout),
				scte35_archive_allowed: String(decoded.archiveAllowed),
				scte35_device_restrictions: String(decoded.deviceRestrictions),
			})
		}

		const sendScte35 = async (options) => {
			const type = options.scte35_type
			const durVal = parseInt(options.dur_val, 10)
			const prerollVal = parseInt(options.preroll_val, 10) || 0
			const isPpo = type === SCTE35_PPO_START || type === SCTE35_PPO_END

			if (type === 'Splice Insert' && !(durVal > 0)) {
				this.log('error', 'SCTE35 Splice Insert duration must be a positive number of seconds')
				return
			}

			// Build and validate before touching the device, so a malformed descriptor is never sent.
			let descriptor = null
			let decoded = null
			if (isPpo) {
				try {
					descriptor = buildScte35Descriptor(options)
					decoded = decodeSegmentationDescriptorHex(descriptor)
				} catch (error) {
					this.log('error', `Invalid SCTE35 ${type} descriptor: ${error.message}`)
					return
				}
			}

			const encoder = await this.findScte35EncoderId(options.in_channel_id, options.scte35_encoder_id)
			if (encoder.status !== 'success') {
				this.log('error', encoder.response)
				return
			}

			const encoderId = encoder.response
			const endpoint = `/encoders/data_encoders/${encoderId}/splice_commands`
			let result
			if (type === 'Cancel') {
				result = await this.api().delete(endpoint)
			} else if (type === 'Splice Insert') {
				result = await this.api().post(endpoint, {
					splice_command: {
						value: 'splice_insert',
						splice_insert: { preroll_time_msec: prerollVal, duration_msec: durVal * 1000 },
					},
				})
			} else {
				this.log('info', `Built SCTE35 ${type} descriptor: ${descriptor}`)
				result = await this.api().post(endpoint, {
					splice_command: {
						value: 'time_signal',
						time_signal: { preroll_time_msec: prerollVal, segmentation_descriptor: descriptor },
					},
				})
			}

			if (result.status !== 'success') {
				this.log('error', `Failed to send SCTE35 ${type} command: ${result.response}`)
				return
			}

			if (type === 'Splice Insert') {
				publishScteState({
					scte35_segmentation_type_id: 'Splice Insert',
					scte35_segmentation_event_id_hex: `${durVal}s`,
					scte35_duration_seconds: String(durVal),
					scte35_last_command: 'Splice Insert',
					scte35_last_command_detail: `${durVal}s`,
					// The duration is the second line (detail / event), so it isn't repeated here.
					scte35_cue_short: 'Splice Insert',
					scte35_segment_short: 'Splice Insert',
				})
			} else if (type === 'Cancel') {
				// Cancel ends any pending cue, so SEGMENT and the segmentation-type feedback stop showing it as open.
				publishScteState({
					scte35_last_command: 'Cancel',
					scte35_last_command_detail: '',
					scte35_cue_short: 'Cancel',
					scte35_segment_short: 'Cancelled',
					scte35_segmentation_type_id: 'Cancelled',
					scte35_segmentation_event_id_hex: '',
					scte35_duration_seconds: '',
				})
			} else {
				applyDecodedScte35Descriptor(decoded)
			}

			this.log('info', `SCTE35 ${type} command sent to encoder ${encoderId}`)
			await this.requestActionRefresh()
		}

		/** Send a Videon Supervisor system command; `restarts` marks commands that take the device away. */
		const supervisorCommand = async (path, label, restarts = false) => {
			if (!this.hasSupervisor()) {
				this.log('error', `${label}: needs Videon Supervisor firmware, which this device does not report`)
				return
			}
			reportRestart(await this.api().postSupervisor(path), label, restarts)
		}

		/**
		 * Log the outcome of a device command. A unit that reboots often drops the request
		 * without answering, so for restarting commands a timeout or dropped connection
		 * means the command was taken, not that it failed.
		 */
		const reportRestart = (result, label, restarts) => {
			const droppedWhileRestarting = restarts && DROPPED_CONNECTION.test(String(result.response))
			if (result.status !== 'success' && !droppedWhileRestarting) {
				this.log('error', `${label} failed: ${result.response}`)
				return
			}
			this.log(
				'info',
				droppedWhileRestarting ? `${label} requested (device stopped answering as it restarts)` : `${label} requested`,
			)
			if (restarts) this.updateStatus(InstanceStatus.Connecting, `${label} requested`)
		}

		/** Destructive commands only run when the button's "I understand" box is ticked. */
		const confirmed = (event, label) => {
			if (event.options.confirm === true) return true
			this.log('warn', `${label} not sent: tick "I understand" in the action to enable it`)
			return false
		}

		const actions = {
			PollNow: {
				name: 'Device: Refresh Now',
				description: 'Force one polling tick immediately',
				options: [],
				callback: async () => {
					await this.requestActionRefresh()
					this.log('info', 'Poll tick executed')
				},
			},
			ResetDevice: {
				name: 'Device: Reboot',
				description: 'Reboot the device. All outputs stop until it is back (about a minute).',
				options: [],
				callback: async () => {
					// Videon Supervisor on newer firmware; the reboot CGI on older units.
					const result = this.hasSupervisor()
						? await this.api().postSupervisor('/host/reboot')
						: await this.api().getCgi('/reboot.cgi')
					reportRestart(result, 'Device reboot', true)
				},
			},
			RestartApplication: {
				name: 'Device: Restart Application',
				description:
					'Restart one application without rebooting, e.g. videon-daemon (the encoder). Needs Videon Supervisor firmware.',
				options: [
					{
						type: 'dropdown',
						id: 'slug',
						label: 'Application',
						default: 'videon-daemon',
						choices: (this.STATE.supervisor_apps?.length ? this.STATE.supervisor_apps : ['videon-daemon']).map(
							(slug) => ({ id: slug, label: slug === 'videon-daemon' ? 'videon-daemon (encoder)' : slug }),
						),
						allowCustom: true,
					},
				],
				callback: async (event) => {
					const slug = String(event.options.slug || '').trim()
					if (!slug) return
					await supervisorCommand(`/applications/${encodeURIComponent(slug)}/restart`, `Restart ${slug}`)
				},
			},
			ResetSettings: {
				name: 'Device: Reset Settings',
				description:
					'Clear all streaming settings and reboot. Keeps the device name and network. Needs Videon Supervisor firmware.',
				options: [CONFIRM_OPTION],
				callback: async (event) => {
					if (!confirmed(event, 'Reset settings')) return
					await supervisorCommand('/host/reset-settings', 'Reset settings', true)
				},
			},
			FactoryReset: {
				name: 'Device: Factory Reset',
				description:
					'Erase everything, including network, users and credentials, and reboot. Needs Videon Supervisor firmware.',
				options: [CONFIRM_OPTION],
				callback: async (event) => {
					if (!confirmed(event, 'Factory reset')) return
					await supervisorCommand('/host/factoryreset', 'Factory reset', true)
				},
			},
			PowerOff: {
				name: 'Device: Power Off',
				description:
					'Shut the device down. It stays off until power is cycled on site. Needs Videon Supervisor firmware.',
				options: [CONFIRM_OPTION],
				callback: async (event) => {
					if (!confirmed(event, 'Power off')) return
					await supervisorCommand('/host/poweroff', 'Power off', true)
				},
			},
			DecodeScte35Descriptor: {
				name: 'SCTE-35: Decode Descriptor',
				description: 'Decode a SCTE35 segmentation descriptor hex blob into Companion variables',
				options: [
					{
						type: 'textinput',
						label: 'Descriptor Hex',
						id: 'descriptorHex',
						default: '021c435545494800008e7fcf00005265c008080000000000000000340200',
						useVariables: true,
					},
				],
				callback: async (event) => {
					try {
						const decoded = decodeSegmentationDescriptorHex(event.options.descriptorHex)
						applyDecodedScte35Descriptor(decoded)
						this.log('info', `Decoded SCTE35 descriptor: ${JSON.stringify(decoded)}`)
					} catch (error) {
						this.log('error', `Failed to decode SCTE35 descriptor: ${error.message}`)
					}
				},
			},
			StartStream: createSetStreamsAction('single'),
			StartSpecificOutput: createSetStreamsAction('startSpecific'),
			StopSpecificOutput: createSetStreamsAction('stopSpecific'),
			ToggleSpecificOutput: createSetStreamsAction('toggleSpecific'),
			SetAllOutputs: createSetStreamsAction('all'),
			ToggleAllOutputs: createSetStreamsAction('toggle'),
			AdjustVideoEncoderBitrate: video.adjust,
			SetVideoEncoderBitrate: video.set,
			SetVideoEncoderMode: video.mode,
			SetVideoEncoderLatency: {
				name: 'Video Encoder: Set Latency Mode',
				description: 'Set the video encoder latency mode',
				options: [
					createEncoderOption('Video Encoder', videoEncoderChoices),
					createDropdownOption('latency', 'Quality Latency', 'LOWEST', [
						{ id: 'HIGH', label: 'High Quality' },
						{ id: 'NORMAL', label: 'Normal' },
						{ id: 'LOW', label: 'Low Latency' },
						{ id: 'LOWEST', label: 'Lowest Latency' },
					]),
				],
				callback: async (event) => {
					const { encoderId, latency } = event.options
					await runUpdate(
						this.updateVideoEncoder(encoderId, setObjectField('Video', 'latency_mode', latency)),
						`Failed to update video encoder ${encoderId}`,
						`Set video encoder ${encoderId} latency mode to ${latency}`,
					)
				},
			},
			SetVideoEncoderKeyframeInterval: {
				name: 'Video Encoder: Set Keyframe Interval',
				description: 'Set the keyframe interval in seconds or frames',
				options: [
					createEncoderOption('Video Encoder', videoEncoderChoices),
					createDropdownOption('unit', 'Interval Unit', 'seconds', [
						{ id: 'seconds', label: 'Seconds' },
						{ id: 'frames', label: 'Frames' },
					]),
					{
						type: 'textinput',
						label: 'Interval Value',
						id: 'intervalValue',
						default: '2',
						useVariables: true,
					},
				],
				callback: async (event) => {
					const { encoderId, unit } = event.options
					const intervalValue = Number(event.options.intervalValue)
					if (!Number.isFinite(intervalValue) || intervalValue <= 0) {
						this.log('error', 'Keyframe interval must be a positive number')
						return
					}

					await runUpdate(
						this.updateVideoEncoder(encoderId, (encoderConfig) => {
							const keyframe = encoderConfig.keyframe_interval
							if (!keyframe || typeof keyframe !== 'object') return 'Video encoder does not expose keyframe_interval'

							if (unit === 'frames') {
								keyframe.unit = 'FRAMES'
								keyframe.interval = Math.round(intervalValue)
							} else {
								keyframe.unit = 'MILLISECONDS'
								keyframe.interval = Math.round(intervalValue * 1000)
							}
						}),
						`Failed to update video encoder ${encoderId}`,
						`Set video encoder ${encoderId} keyframe interval to ${event.options.intervalValue} ${unit}`,
					)
				},
			},
			AdjustAudioEncoderBitrate: audio.adjust,
			SetAudioEncoderBitrate: audio.set,
			SetAudioEncoderMode: audio.mode,
			SCTE35Splice: {
				name: 'SCTE-35: Send Command',
				description: 'Trigger SCTE35 splice insert on selected input',
				options: scte35SpliceOptions(inputChoices, this.getScte35EncoderChoices()),
				callback: async (event) => {
					try {
						await sendScte35(event.options)
					} catch (error) {
						this.log('error', `SCTE35Splice error: ${error.message}`)
					}
				},
			},
		}

		for (const hwChannel of this.getInputHardwareChannels()) {
			if (this.getInputTypeChoices(hwChannel).length > 0) {
				actions[`SetInputSource${hwChannel}`] = createSetInputAction(hwChannel)
				actions[`ToggleInputSource${hwChannel}`] = createToggleInputAction(hwChannel)
			}
		}

		for (const [id, action] of Object.entries(actions)) {
			actions[id] = resolveVariableOptions(action)
		}

		this.setActionDefinitions(actions)
	},
}
