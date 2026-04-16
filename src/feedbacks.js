const { combineRgb } = require('@companion-module/base')

module.exports = {
	updateFeedbacks() {
		const choicesList = this.getOutStreamChoices()
		const white = combineRgb(255, 255, 255)
		const black = combineRgb(0, 0, 0)
		const red = combineRgb(220, 53, 69)
		const green = combineRgb(0, 204, 0)
		const orange = combineRgb(255, 102, 0)

		const resolveStreamStatus = (streamId) => {
			const stream = this.STATE.out_streams_info?.find((entry) => String(entry.out_stream_id) === String(streamId))
			if (!stream) return 'Unknown'
			if (stream.enable === false) return 'Off'
			return stream?.status?.message || 'Unknown'
		}

		const resolveAudioLevel = (channel, window) => {
			const variableId = `audio_level_ch${channel}_db_${window}`
			const value = Number(this.STATE?.[variableId])
			return Number.isFinite(value) ? value : null
		}

		const normalizeDetectedFormat = (value) => {
			const format = String(value || '').trim()
			if (!format || format === 'FORMAT_UNDEFINED') return 'No Signal'
			return format.replace(/^FORMAT_/, '')
		}

		this.setFeedbackDefinitions({
			InputDetected: {
				type: 'advanced',
				name: 'Input Detected (per channel)',
				description: 'Background green if detected is true; red if false',
				options: [
					{
						type: 'dropdown',
						label: 'Hardware Channel',
						id: 'hw',
						default: '0',
						choices: [
							{ id: '0', label: 'Channel 0' },
							{ id: '1', label: 'Channel 1' },
						],
					},
				],
				callback: (feedback) => {
					const hw = String(feedback.options.hw || '0')
					const detected = Boolean(this.STATE?.[`in_channel_${hw}_detected`])
					return {
						color: white,
						bgcolor: detected ? green : red,
					}
				},
			},
			InputToggleStatus: {
				type: 'advanced',
				name: 'Input Toggle Status',
				description: 'Shows current input source and detected resolution, with green/red signal state',
				options: [
					{
						type: 'dropdown',
						label: 'Hardware Channel',
						id: 'hw',
						default: '0',
						choices: [
							{ id: '0', label: 'Channel 0' },
							{ id: '1', label: 'Channel 1' },
						],
					},
				],
				callback: (feedback) => {
					const hw = String(feedback.options.hw || '0')
					const detected = Boolean(this.STATE?.[`in_channel_${hw}_detected`])
					const inputType = String(this.STATE?.[`in_channel_${hw}_video_input`] || 'Unknown').trim() || 'Unknown'
					const detectedFormat = normalizeDetectedFormat(this.STATE?.[`in_channel_${hw}_detected_format`])

					return {
						text: `Input ${hw}\n${inputType}\n${detectedFormat}`,
						color: white,
						bgcolor: detected ? green : red,
					}
				},
			},
			InputSourceStatus: {
				type: 'advanced',
				name: 'Input Source Status',
				description: 'Shows a fixed source label and turns green only when that source is selected with signal present',
				options: [
					{
						type: 'dropdown',
						label: 'Hardware Channel',
						id: 'hw',
						default: '0',
						choices: [
							{ id: '0', label: 'Channel 0' },
							{ id: '1', label: 'Channel 1' },
						],
					},
					{
						type: 'textinput',
						label: 'Target Input Type',
						id: 'targetInputType',
						default: 'SDI',
					},
					{
						type: 'textinput',
						label: 'Target Input Value',
						id: 'targetInputValue',
						default: 'input_sdi',
					},
				],
				callback: (feedback) => {
					const hw = String(feedback.options.hw || '0')
					const detected = Boolean(this.STATE?.[`in_channel_${hw}_detected`])
					const currentInputValue = String(this.STATE?.[`in_channel_${hw}_video_input`] || '').trim().toUpperCase()
					const targetInputType = String(feedback.options.targetInputType || 'Unknown').trim() || 'Unknown'
					const targetInputValue = String(feedback.options.targetInputValue || '').trim()
					const targetLabel = targetInputType.toUpperCase()
					const detectedFormat = normalizeDetectedFormat(this.STATE?.[`in_channel_${hw}_detected_format`])
					const expectedInputValue = String(targetInputValue || '').replace(/^input_/i, '').toUpperCase()
					const isActive = detected && currentInputValue === expectedInputValue

					return {
						text: `Input ${hw}\n${targetInputType}\n${detectedFormat}`,
						color: white,
						bgcolor: isActive ? green : red,
					}
				},
			},
			outStreamStatus: {
				type: 'boolean',
				name: 'Output Stream Status',
				description: 'Indicate the status of a specific output stream',
				defaultStyle: {
					color: white,
					bgcolor: black,
				},
				options: [
					{
						type: 'dropdown',
						label: 'Stream Status',
						id: 'status',
						default: 'Running',
						choices: [
							{ id: 'Off', label: 'Off' },
							{ id: 'Pending', label: 'Pending' },
							{ id: 'Running', label: 'Running' },
							{ id: 'Error', label: 'Error' },
						],
					},
					{
						type: 'dropdown',
						label: 'Stream ID',
						id: 'streamId',
						default: choicesList[0]?.id || '',
						choices: choicesList,
					},
				],
				callback: (feedback) => {
					const actualStatus = resolveStreamStatus(feedback.options.streamId)
					const expectedStatus = feedback.options.status

					if (expectedStatus === 'Error') {
						return !['Off', 'Pending', 'Running'].includes(actualStatus)
					}

					return actualStatus === expectedStatus
				},
			},
			OutputError: {
				type: 'boolean',
				name: 'Output Error',
				description: 'True when the selected output is enabled and currently in an error state',
				defaultStyle: {
					color: white,
					bgcolor: red,
				},
				options: [
					{
						type: 'dropdown',
						label: 'Stream ID',
						id: 'streamId',
						default: choicesList[0]?.id || '',
						choices: choicesList,
					},
				],
				callback: (feedback) => {
					const stream = this.STATE.out_streams_info?.find(
						(entry) => String(entry.out_stream_id) === String(feedback.options.streamId)
					)
					if (!stream || stream.enable === false) return false
					return !['Off', 'Pending', 'Running'].includes(stream?.status?.message || 'Unknown')
				},
			},
			AnyOutputRunning: {
				type: 'boolean',
				name: 'Any Output Running',
				description: 'True when any non-thumbnail enabled output is currently running',
				defaultStyle: {
					color: white,
					bgcolor: green,
				},
				options: [],
				callback: () => {
					return (this.STATE.out_streams_info || []).some(
						(stream) =>
							stream.output_type !== 'thumbnail' &&
							stream.enable === true &&
							(stream?.status?.message || 'Unknown') === 'Running'
					)
				},
			},
			AudioLevelAboveThreshold: {
				type: 'boolean',
				name: 'Audio Level Above Threshold',
				description: 'True when the selected channel audio level is above the chosen dB threshold',
				defaultStyle: {
					color: white,
					bgcolor: green,
				},
				options: [
					{
						type: 'dropdown',
						label: 'Channel',
						id: 'channel',
						default: '1',
						choices: [
							{ id: '1', label: 'Channel 1' },
							{ id: '2', label: 'Channel 2' },
						],
					},
					{
						type: 'dropdown',
						label: 'Window',
						id: 'window',
						default: '200ms',
						choices: [
							{ id: '200ms', label: '200ms Max Hold' },
							{ id: '5s', label: '5s Max Hold' },
						],
					},
					{
						type: 'textinput',
						label: 'Threshold (dB)',
						id: 'threshold',
						default: '-40',
						useVariables: true,
						regex: '-?\\d+(\\.\\d+)?',
					},
				],
				callback: (feedback) => {
					const level = resolveAudioLevel(feedback.options.channel, feedback.options.window)
					const threshold = Number(feedback.options.threshold)
					if (level === null || !Number.isFinite(threshold)) return false
					return level >= threshold
				},
			},
			ScteLastDecodeType: {
				type: 'boolean',
				name: 'SCTE Last Decode Type',
				description: 'True when the last decoded SCTE segmentation type matches the selected type',
				defaultStyle: {
					color: white,
					bgcolor: orange,
				},
				options: [
					{
						type: 'dropdown',
						label: 'Decoded Type',
						id: 'decodeType',
						default: '34',
						choices: [
							{ id: '34', label: '34 - Provider Placement Opportunity Start' },
							{ id: '35', label: '35 - Provider Placement Opportunity End' },
							{ id: '36', label: '36 - Distributor Placement Opportunity Start' },
							{ id: '37', label: '37 - Distributor Placement Opportunity End' },
						],
					},
				],
				callback: (feedback) => {
					const currentType = String(this.STATE?.scte35_segmentation_type_id || '')
					return currentType.startsWith(String(feedback.options.decodeType))
				},
			},
			DeviceStreamStatus: {
				type: 'advanced',
				name: 'Device Stream Overall Status',
				description: 'Shows if all output streams are Off, all Running, or in a Mixed state',
				options: [],
				callback: () => {
					const trackedStreams = (this.STATE.out_streams_info || []).filter(
						(stream) => stream.output_type !== 'thumbnail' && stream.name && stream.name.trim() !== ''
					)

					if (trackedStreams.length === 0) {
						return { text: 'No Outputs', color: white, bgcolor: black }
					}

					const statuses = trackedStreams.map((stream) =>
						stream.enable === false ? 'Off' : stream?.status?.message || 'Unknown'
					)

					const uniqueStatuses = [...new Set(statuses)]
					if (uniqueStatuses.length === 1) {
						if (uniqueStatuses[0] === 'Running') {
							return { text: 'All Outputs Running', color: white, bgcolor: green }
						}

						if (uniqueStatuses[0] === 'Off') {
							return { text: 'All Outputs Off', color: white, bgcolor: black }
						}
					}

					return { text: 'Mixed State', color: white, bgcolor: orange }
				},
			},
		})
	},
}
