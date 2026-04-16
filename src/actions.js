const { InstanceStatus } = require('@companion-module/base')
const { buildSegmentationDescriptor, decodeSegmentationDescriptorHex, describeSegmentationType } = require('./scte35')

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

module.exports = {
	updateActions() {
		const streamChoices = this.getOutStreamChoices()
		const inputChoices = this.getInputChoices()
		const videoEncoderChoices = this.getVideoEncoderChoices()
		const audioEncoderChoices = this.getAudioEncoderChoices()

		const refreshAfterAction = async () => {
			if (typeof this.requestActionRefresh === 'function') {
				await this.requestActionRefresh()
			} else if (typeof this.pollNow === 'function') {
				await this.pollNow()
			} else {
				this.checkVariables()
				this.checkFeedbacks()
			}
		}

		const createSetInputAction = (hwChannel) => {
			const choices = this.getInputTypeChoices(hwChannel)
			return {
				name: `Set Input Source ${hwChannel}`,
				description: `Set input type for hardware input ${hwChannel}`,
				options: [
					createBooleanOption('enableInputChange', 'Enable Input Type Change', true),
					createDropdownOption('inputType', 'Input Type', choices[0]?.id || '', choices),
				],
				callback: async (event) => {
					const result = await this.updateInputChannelByHardware(hwChannel, (channelConfig) => {
						if (event.options.enableInputChange) {
							channelConfig.video_input.value = event.options.inputType
						}
					})

					if (result.status !== 'success') {
						this.log('error', `Failed to update Input ${hwChannel}: ${result.response}`)
						return
					}

					this.log('info', `Input ${hwChannel} set to '${event.options.inputType}'`)
					await refreshAfterAction()
				},
			}
		}

		const createToggleInputAction = (hwChannel) => {
			const choices = this.getInputTypeChoices(hwChannel).map((choice) => choice.id)
			return {
				name: `Toggle Input Source ${hwChannel}`,
				description: `Cycle input type for hardware input ${hwChannel}`,
				options: [],
				callback: async () => {
					const result = await this.updateInputChannelByHardware(hwChannel, (channelConfig) => {
						const currentValue = channelConfig?.video_input?.value
						const currentIndex = choices.indexOf(currentValue)
						const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % choices.length : 0
						channelConfig.video_input.value = choices[nextIndex]
					})

					if (result.status !== 'success') {
						this.log('error', `Failed to toggle Input ${hwChannel}: ${result.response}`)
						return
					}

					this.log('info', `Input ${hwChannel} toggled successfully`)
					await refreshAfterAction()
				},
			}
		}

		const createSetStreamsAction = (mode) => ({
			name:
				mode === 'toggle'
					? 'Toggle All Streams'
					: mode === 'single'
					? 'Start Streaming'
					: mode === 'startSpecific'
					? 'Start Specific Output'
					: mode === 'stopSpecific'
					? 'Stop Specific Output'
					: 'Enable/Disable All Streams',
			description:
				mode === 'toggle'
					? 'Toggle enabled/disabled state for all output streams'
					: mode === 'single'
					? 'Enable or disable a selected output stream'
					: mode === 'startSpecific'
					? 'Enable a selected output stream'
					: mode === 'stopSpecific'
					? 'Disable a selected output stream'
					: 'Set all output streams to enabled or disabled',
			options:
				mode === 'single' || mode === 'startSpecific' || mode === 'stopSpecific'
					? [
							createDropdownOption(
								'streamId',
								'Select Stream ID',
								streamChoices[0]?.id || '',
								streamChoices,
								'Choose a stream ID to start or stop.'
							),
							...(mode === 'single'
								? [
										createBooleanOption(
											'enableStream',
											'Enable Stream',
											true,
											'Check to enable the stream; uncheck to disable it.'
										),
								  ]
								: []),
					  ]
					: mode === 'all'
					? [createBooleanOption('enableAll', 'Enable All Outputs', true, 'Enable or disable all output streams')]
					: [],
			callback: async (event) => {
				const targetIds =
					mode === 'single' || mode === 'startSpecific' || mode === 'stopSpecific'
						? [event.options.streamId]
						: streamChoices.map((stream) => stream.id)

				for (const streamId of targetIds) {
					if (!streamId) continue

					const result = await this.updateOutStream(streamId, (outputDetail) => {
						if (outputDetail.output_type?.value === 'thumbnail' || outputDetail.name?.includes('sKiP')) {
							outputDetail.__skip = true
							return
						}

						if (mode === 'toggle') {
							outputDetail.enable = !Boolean(outputDetail.enable)
						} else if (mode === 'single') {
							outputDetail.enable = event.options.enableStream === true
						} else if (mode === 'startSpecific') {
							outputDetail.enable = true
						} else if (mode === 'stopSpecific') {
							outputDetail.enable = false
						} else {
							outputDetail.enable = event.options.enableAll === true
						}
					})

					if (result.status !== 'success') {
						this.log('error', `Failed to update stream ${streamId}: ${result.response}`)
					}
				}

				await refreshAfterAction()
			},
		})

		const adjustVideoEncoderBitrate = async (event) => {
			const encoderId = event.options.encoderId
			const direction = event.options.direction
			const stepKbps = Math.max(1, parseInt(event.options.stepKbps, 10) || 1000)

			const result = await this.updateVideoEncoder(encoderId, (encoderConfig) => {
				const configuredBitrate =
					typeof encoderConfig?.bitrate?.value === 'number'
						? encoderConfig.bitrate.value
						: typeof encoderConfig?.bitrate === 'number'
						? encoderConfig.bitrate
						: typeof encoderConfig?.current_bitrate === 'number'
						? encoderConfig.current_bitrate
						: null

				if (configuredBitrate === null) {
					encoderConfig.__skip = true
					encoderConfig.__skipReason = 'Encoder configuration does not contain a writable bitrate field'
					return
				}

				const nextBitrate =
					direction === 'decrease' ? Math.max(1, configuredBitrate - stepKbps) : configuredBitrate + stepKbps

				if (typeof encoderConfig.bitrate === 'object' && encoderConfig.bitrate !== null) {
					encoderConfig.bitrate.value = nextBitrate
				} else {
					encoderConfig.bitrate = nextBitrate
				}
			})

			if (result.status !== 'success') {
				this.log('error', `Failed to adjust video encoder bitrate for encoder ${encoderId}: ${result.response}`)
				return
			}

			this.log('info', `Adjusted video encoder ${encoderId} bitrate ${direction} by ${stepKbps} kbps`)
			await refreshAfterAction()
		}

		const setVideoEncoderBitrate = async (event) => {
			const encoderId = event.options.encoderId
			const bitrateKbps = Math.max(1, parseInt(event.options.bitrateKbps, 10) || 1000)

			const result = await this.updateVideoEncoder(encoderId, (encoderConfig) => {
				if (typeof encoderConfig.bitrate === 'object' && encoderConfig.bitrate !== null) {
					encoderConfig.bitrate.value = bitrateKbps
				} else if (typeof encoderConfig.bitrate === 'number') {
					encoderConfig.bitrate = bitrateKbps
				} else {
					encoderConfig.__skip = true
					encoderConfig.__skipReason = 'Video encoder configuration does not contain a writable bitrate field'
				}
			})

			if (result.status !== 'success') {
				this.log('error', `Failed to set video encoder bitrate for encoder ${encoderId}: ${result.response}`)
				return
			}

			this.log('info', `Set video encoder ${encoderId} bitrate to ${bitrateKbps} kbps`)
			await refreshAfterAction()
		}

		const setVideoEncoderField = async (encoderId, mutator, successLabel) => {
			const result = await this.updateVideoEncoder(encoderId, mutator)
			if (result.status !== 'success') {
				this.log('error', `Failed to update video encoder ${encoderId}: ${result.response}`)
				return
			}

			this.log('info', successLabel)
			await refreshAfterAction()
		}

		const adjustAudioEncoderBitrate = async (event) => {
			const encoderId = event.options.encoderId
			const direction = event.options.direction
			const stepKbps = Math.max(1, parseInt(event.options.stepKbps, 10) || 64)

			const result = await this.updateAudioEncoder(encoderId, (encoderConfig) => {
				const configuredBitrate =
					typeof encoderConfig?.bitrate?.value === 'number'
						? encoderConfig.bitrate.value
						: typeof encoderConfig?.bitrate === 'number'
						? encoderConfig.bitrate
						: null

				if (configuredBitrate === null) {
					encoderConfig.__skip = true
					encoderConfig.__skipReason = 'Audio encoder configuration does not contain a writable bitrate field'
					return
				}

				const nextBitrate =
					direction === 'decrease' ? Math.max(1, configuredBitrate - stepKbps) : configuredBitrate + stepKbps

				if (typeof encoderConfig.bitrate === 'object' && encoderConfig.bitrate !== null) {
					encoderConfig.bitrate.value = nextBitrate
				} else {
					encoderConfig.bitrate = nextBitrate
				}
			})

			if (result.status !== 'success') {
				this.log('error', `Failed to adjust audio encoder bitrate for encoder ${encoderId}: ${result.response}`)
				return
			}

			this.log('info', `Adjusted audio encoder ${encoderId} bitrate ${direction} by ${stepKbps} kbps`)
			await refreshAfterAction()
		}

		const setAudioEncoderBitrate = async (event) => {
			const encoderId = event.options.encoderId
			const bitrateKbps = Math.max(1, parseInt(event.options.bitrateKbps, 10) || 128)

			const result = await this.updateAudioEncoder(encoderId, (encoderConfig) => {
				if (typeof encoderConfig.bitrate === 'object' && encoderConfig.bitrate !== null) {
					encoderConfig.bitrate.value = bitrateKbps
				} else if (typeof encoderConfig.bitrate === 'number') {
					encoderConfig.bitrate = bitrateKbps
				} else {
					encoderConfig.__skip = true
					encoderConfig.__skipReason = 'Audio encoder configuration does not contain a writable bitrate field'
				}
			})

			if (result.status !== 'success') {
				this.log('error', `Failed to set audio encoder bitrate for encoder ${encoderId}: ${result.response}`)
				return
			}

			this.log('info', `Set audio encoder ${encoderId} bitrate to ${bitrateKbps} kbps`)
			await refreshAfterAction()
		}

		const setAudioEncoderField = async (encoderId, mutator, successLabel) => {
			const result = await this.updateAudioEncoder(encoderId, mutator)
			if (result.status !== 'success') {
				this.log('error', `Failed to update audio encoder ${encoderId}: ${result.response}`)
				return
			}

			this.log('info', successLabel)
			await refreshAfterAction()
		}

		const applyDecodedScte35Descriptor = (descriptorHex) => {
			const decoded = decodeSegmentationDescriptorHex(descriptorHex)
			Object.assign(this.STATE, {
				scte35_last_command: describeSegmentationType(decoded.segmentationTypeId),
				scte35_last_command_detail: decoded.segmentationEventIdHex,
				scte35_decoded_raw: JSON.stringify(decoded),
				scte35_identifier: decoded.identifier,
				scte35_segmentation_event_id_hex: decoded.segmentationEventIdHex,
				scte35_segmentation_type_id: `${decoded.segmentationTypeId} (${describeSegmentationType(
					decoded.segmentationTypeId
				)})`,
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
			this.checkVariables()
			this.checkFeedbacks()
			return decoded
		}

		const applyLastScte35CommandState = (command, detail = '') => {
			Object.assign(this.STATE, {
				scte35_last_command: String(command || ''),
				scte35_last_command_detail: String(detail || ''),
			})
			this.checkVariables()
			this.checkFeedbacks()
		}

		const decodeScte35Descriptor = async (event) => {
			try {
				const decoded = applyDecodedScte35Descriptor(event.options.descriptorHex)
				this.log('info', `Decoded SCTE35 descriptor: ${JSON.stringify(decoded)}`)
			} catch (error) {
				this.log('error', `Failed to decode SCTE35 descriptor: ${error.message}`)
			}
		}

		const actions = {
			PollNow: {
				name: 'Poll now',
				description: 'Force one polling tick immediately',
				options: [],
				callback: async () => {
					await refreshAfterAction()
					this.log('info', 'Poll tick executed')
				},
			},
			ResetDevice: {
				name: 'Device Reset',
				description: 'Reboot the device through /cgi-bin/reboot.cgi',
				options: [],
				callback: async () => {
					const result = await this.connection.getCgi('/reboot.cgi')
					if (result.status !== 'success') {
						this.log('error', `Failed to reboot device: ${result.response}`)
						return
					}

					this.updateStatus(InstanceStatus.Connecting, 'Device reboot requested')
					this.log('info', 'Device reboot requested')
				},
			},
			DecodeScte35Descriptor: {
				name: 'Decode SCTE35 Descriptor',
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
				callback: decodeScte35Descriptor,
			},
			StartStream: createSetStreamsAction('single'),
			StartSpecificOutput: createSetStreamsAction('startSpecific'),
			StopSpecificOutput: createSetStreamsAction('stopSpecific'),
			SetAllOutputs: createSetStreamsAction('all'),
			ToggleAllOutputs: createSetStreamsAction('toggle'),
			AdjustVideoEncoderBitrate: {
				name: 'Adjust Video Encoder Bitrate',
				description: 'Increase or decrease a video encoder bitrate by a fixed amount in kbps',
				options: [
					createDropdownOption(
						'encoderId',
						'Video Encoder',
						videoEncoderChoices[0]?.id || '',
						videoEncoderChoices,
						'Choose which video encoder to adjust.'
					),
					createDropdownOption('direction', 'Direction', 'increase', [
						{ id: 'increase', label: 'Increase' },
						{ id: 'decrease', label: 'Decrease' },
					]),
					{
						type: 'textinput',
						label: 'Step Amount (kbps)',
						id: 'stepKbps',
						default: '1000',
						useVariables: true,
						regex: '\\d+',
					},
				],
				callback: adjustVideoEncoderBitrate,
			},
			SetVideoEncoderBitrate: {
				name: 'Set Video Encoder Bitrate',
				description: 'Set a video encoder bitrate in kbps',
				options: [
					createDropdownOption(
						'encoderId',
						'Video Encoder',
						videoEncoderChoices[0]?.id || '',
						videoEncoderChoices,
						'Choose which video encoder to adjust.'
					),
					{
						type: 'textinput',
						label: 'Bitrate (kbps)',
						id: 'bitrateKbps',
						default: '8000',
						useVariables: true,
						regex: '\\d+',
					},
				],
				callback: setVideoEncoderBitrate,
			},
			SetVideoEncoderMode: {
				name: 'Set Video Encoder Mode',
				description: 'Set the video encoder bitrate mode',
				options: [
					createDropdownOption('encoderId', 'Video Encoder', videoEncoderChoices[0]?.id || '', videoEncoderChoices),
					createDropdownOption('mode', 'Encoding Mode', 'variable', [
						{ id: 'constant', label: 'Constant' },
						{ id: 'variable', label: 'Variable' },
						{ id: 'constant_strict', label: 'Constant Strict' },
					]),
				],
				callback: async (event) => {
					await setVideoEncoderField(
						event.options.encoderId,
						(encoderConfig) => {
							if (!encoderConfig.bitrate_mode || typeof encoderConfig.bitrate_mode !== 'object') {
								encoderConfig.__skip = true
								encoderConfig.__skipReason = 'Video encoder does not expose bitrate_mode'
								return
							}

							encoderConfig.bitrate_mode.value = event.options.mode
						},
						`Set video encoder ${event.options.encoderId} bitrate mode to ${event.options.mode}`
					)
				},
			},
			SetVideoEncoderLatency: {
				name: 'Set Video Encoder Quality Latency',
				description: 'Set the video encoder latency mode',
				options: [
					createDropdownOption('encoderId', 'Video Encoder', videoEncoderChoices[0]?.id || '', videoEncoderChoices),
					createDropdownOption('latency', 'Quality Latency', 'LOWEST', [
						{ id: 'HIGH', label: 'High Quality' },
						{ id: 'NORMAL', label: 'Normal' },
						{ id: 'LOW', label: 'Low Latency' },
						{ id: 'LOWEST', label: 'Lowest Latency' },
					]),
				],
				callback: async (event) => {
					await setVideoEncoderField(
						event.options.encoderId,
						(encoderConfig) => {
							if (!encoderConfig.latency_mode || typeof encoderConfig.latency_mode !== 'object') {
								encoderConfig.__skip = true
								encoderConfig.__skipReason = 'Video encoder does not expose latency_mode'
								return
							}

							encoderConfig.latency_mode.value = event.options.latency
						},
						`Set video encoder ${event.options.encoderId} latency mode to ${event.options.latency}`
					)
				},
			},
			SetVideoEncoderKeyframeInterval: {
				name: 'Set Video Encoder Keyframe Interval',
				description: 'Set the keyframe interval in seconds or frames',
				options: [
					createDropdownOption('encoderId', 'Video Encoder', videoEncoderChoices[0]?.id || '', videoEncoderChoices),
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
						regex: '\\d+(\\.\\d+)?',
					},
				],
				callback: async (event) => {
					const intervalValue = Number(event.options.intervalValue)
					if (!Number.isFinite(intervalValue) || intervalValue <= 0) {
						this.log('error', 'Keyframe interval must be a positive number')
						return
					}

					await setVideoEncoderField(
						event.options.encoderId,
						(encoderConfig) => {
							if (!encoderConfig.keyframe_interval || typeof encoderConfig.keyframe_interval !== 'object') {
								encoderConfig.__skip = true
								encoderConfig.__skipReason = 'Video encoder does not expose keyframe_interval'
								return
							}

							if (event.options.unit === 'frames') {
								encoderConfig.keyframe_interval.unit = 'FRAMES'
								encoderConfig.keyframe_interval.interval = Math.round(intervalValue)
							} else {
								encoderConfig.keyframe_interval.unit = 'MILLISECONDS'
								encoderConfig.keyframe_interval.interval = Math.round(intervalValue * 1000)
							}
						},
						`Set video encoder ${event.options.encoderId} keyframe interval to ${event.options.intervalValue} ${event.options.unit}`
					)
				},
			},
			AdjustAudioEncoderBitrate: {
				name: 'Adjust Audio Encoder Bitrate',
				description: 'Increase or decrease an audio encoder bitrate by a fixed amount in kbps',
				options: [
					createDropdownOption('encoderId', 'Audio Encoder', audioEncoderChoices[0]?.id || '', audioEncoderChoices),
					createDropdownOption('direction', 'Direction', 'increase', [
						{ id: 'increase', label: 'Increase' },
						{ id: 'decrease', label: 'Decrease' },
					]),
					{
						type: 'textinput',
						label: 'Step Amount (kbps)',
						id: 'stepKbps',
						default: '64',
						useVariables: true,
						regex: '\\d+',
					},
				],
				callback: adjustAudioEncoderBitrate,
			},
			SetAudioEncoderBitrate: {
				name: 'Set Audio Encoder Bitrate',
				description: 'Set an audio encoder bitrate in kbps',
				options: [
					createDropdownOption('encoderId', 'Audio Encoder', audioEncoderChoices[0]?.id || '', audioEncoderChoices),
					{
						type: 'textinput',
						label: 'Bitrate (kbps)',
						id: 'bitrateKbps',
						default: '128',
						useVariables: true,
						regex: '\\d+',
					},
				],
				callback: setAudioEncoderBitrate,
			},
			SetAudioEncoderMode: {
				name: 'Set Audio Encoder Mode',
				description: 'Set the audio encoder bitrate mode',
				options: [
					createDropdownOption('encoderId', 'Audio Encoder', audioEncoderChoices[0]?.id || '', audioEncoderChoices),
					createDropdownOption('mode', 'Encoding Mode', 'variable', [
						{ id: 'constant', label: 'Constant' },
						{ id: 'variable', label: 'Variable' },
					]),
				],
				callback: async (event) => {
					await setAudioEncoderField(
						event.options.encoderId,
						(encoderConfig) => {
							if (!encoderConfig.bitrate_mode || typeof encoderConfig.bitrate_mode !== 'object') {
								encoderConfig.__skip = true
								encoderConfig.__skipReason = 'Audio encoder does not expose bitrate_mode'
								return
							}

							encoderConfig.bitrate_mode.value = event.options.mode
						},
						`Set audio encoder ${event.options.encoderId} bitrate mode to ${event.options.mode}`
					)
				},
			},
			SCTE35Splice: {
				name: 'SCTE 35 Action',
				description: 'Trigger SCTE35 splice insert on selected input',
				options: [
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
						regex: '\\d+(\\.\\d+)?',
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
						regex: '\\d+',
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
						regex: '\\d+',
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
				],
				callback: async (event) => {
					const durVal = parseInt(event.options.dur_val, 10)
					const prerollVal = parseInt(event.options.preroll_val, 10)
					const selectedInputId = parseInt(event.options.in_channel_id, 10)

					const buildDescriptor = () => {
						if (event.options.buildTimeSignalDescriptor !== true) {
							return event.options.scte35_type === 'Provider Placement Opportunity Start'
								? event.options.time_signal_start_entry
								: event.options.time_signal_end_entry
						}

						const isStart = event.options.scte35_type === 'Provider Placement Opportunity Start'
						const durationMode = event.options.segmentation_duration_mode || 'auto'
						const includeDuration = durationMode === 'include' ? true : durationMode === 'exclude' ? false : isStart
						return buildSegmentationDescriptor({
							segmentationEventIdHex: event.options.segmentation_event_id_hex,
							includeDuration,
							durationSeconds: event.options.segmentation_duration_seconds,
							deliveryNotRestricted: event.options.delivery_not_restricted !== false,
							webDeliveryAllowed: event.options.web_delivery_allowed === true,
							noRegionalBlackout: event.options.no_regional_blackout === true,
							archiveAllowed: event.options.archive_allowed !== false,
							deviceRestrictions: event.options.device_restrictions,
							segmentationUpidType: event.options.segmentation_upid_type,
							segmentationUpidHex: event.options.segmentation_upid_hex,
							segmentationTypeId: event.options.segmentation_type_id_hex || (isStart ? '34' : '35'),
							segmentNum: event.options.segment_num,
							segmentsExpected: event.options.segments_expected,
						})
					}

					try {
						const encList = await this.connection.get('/encoders/data_encoders')
						const scte35Encoders =
							encList.response?.data_encoders?.filter((encoder) => encoder.codec === 'scte35') || []

						let selectedEncoderId = null
						for (const encoder of scte35Encoders) {
							const detail = await this.connection.get(`/encoders/data_encoders/${encoder.data_encoder_id}`)
							if (detail.response?.in_channel_id === selectedInputId) {
								selectedEncoderId = detail.response.data_encoder_id
								break
							}
						}

						if (!selectedEncoderId) {
							this.log('error', `No SCTE35 encoder found for input ${selectedInputId}`)
							return
						}

						const endpoint = `/encoders/data_encoders/${selectedEncoderId}/splice_commands`
						let result
						let segmentationDescriptor = null
						if (event.options.scte35_type === 'Cancel') {
							result = await this.connection.delete(endpoint)
						} else {
							segmentationDescriptor = buildDescriptor()
							const body =
								event.options.scte35_type === 'Splice Insert'
									? {
											splice_command: {
												value: 'splice_insert',
												splice_insert: {
													preroll_time_msec: prerollVal,
													duration_msec: durVal * 1000,
												},
											},
									  }
									: {
											splice_command: {
												value: 'time_signal',
												time_signal: {
													preroll_time_msec: prerollVal,
													segmentation_descriptor: segmentationDescriptor,
												},
											},
									  }

							this.log(
								'info',
								`Built SCTE35 ${event.options.scte35_type} descriptor: ${
									event.options.scte35_type === 'Splice Insert' ? '' : segmentationDescriptor
								}`.trim()
							)
							result = await this.connection.post(endpoint, body)
						}

						if (result.status !== 'success') {
							this.log('error', `Failed to send SCTE35 ${event.options.scte35_type} command: ${result.response}`)
							return
						}

						if (event.options.scte35_type === 'Splice Insert') {
							Object.assign(this.STATE, {
								scte35_segmentation_type_id: 'Splice Insert',
								scte35_segmentation_event_id_hex: `${durVal}s`,
								scte35_duration_seconds: String(durVal),
							})
							applyLastScte35CommandState('Splice Insert', `${durVal}s`)
						} else if (event.options.scte35_type === 'Cancel') {
							applyLastScte35CommandState('Cancel', '')
						}

						if (
							event.options.scte35_type === 'Provider Placement Opportunity Start' ||
							event.options.scte35_type === 'Provider Placement Opportunity End'
						) {
							try {
								const decoded = applyDecodedScte35Descriptor(segmentationDescriptor)
								this.log(
									'info',
									`Updated SCTE35 state from sent descriptor: ${decoded.segmentationTypeId} (${describeSegmentationType(
										decoded.segmentationTypeId
									)}) ${decoded.segmentationEventIdHex}`
								)
							} catch (error) {
								this.log('error', `Failed to update SCTE35 state from sent descriptor: ${error.message}`)
							}
						}

						this.log('info', `SCTE35 ${event.options.scte35_type} command sent to encoder ${selectedEncoderId}`)
						await refreshAfterAction()
					} catch (error) {
						this.log('error', `SCTE35Splice error: ${error.message}`)
					}
				},
			},
		}

		if (this.getInputTypeChoices(0).length > 0) {
			actions.SetInputSource0 = createSetInputAction(0)
			actions.ToggleInputSource0 = createToggleInputAction(0)
		}

		if (this.getInputTypeChoices(1).length > 0) {
			actions.SetInputSource1 = createSetInputAction(1)
			actions.ToggleInputSource1 = createToggleInputAction(1)
		}

		this.setActionDefinitions(actions)
	},
}
