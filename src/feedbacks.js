const { combineRgb } = require('@companion-module/base')

/** Which hardware input's thumbnail/audio to use. Max has one per input; Node only has input 0. */
const LIVE_INPUT_OPTION = {
	type: 'dropdown',
	label: 'Input',
	id: 'hw',
	default: '0',
	choices: [
		{ id: '0', label: 'Hardware Input 0' },
		{ id: '1', label: 'Hardware Input 1 (Max only)' },
	],
}

/**
 * Size to render at when Companion does not say how big the button is. Companion
 * 5.x only sends `feedback.image` to buttons that still have the deprecated
 * "Image Buffers" override; on other buttons the image element scales the PNG to
 * fit, so render square at twice the classic 72 px for a sharp result.
 */
const DEFAULT_IMAGE_SIZE = 144

function imageSize(feedback) {
	const width = Number(feedback.image?.width)
	const height = Number(feedback.image?.height)
	return width > 0 && height > 0 ? { width, height } : { width: DEFAULT_IMAGE_SIZE, height: DEFAULT_IMAGE_SIZE }
}

/** Lets icon presets keep their artwork: the feedback then only sets colours. */
const SHOW_TEXT_OPTION = {
	type: 'checkbox',
	label: 'Show status text',
	id: 'showText',
	default: true,
}

/** Drop the text from an advanced feedback result when the button has turned it off. */
function applyShowText(feedback, result) {
	if (feedback.options.showText !== false) return result
	const { text: _text, ...colours } = result
	return colours
}

const HW_CHANNEL_OPTION = {
	type: 'dropdown',
	label: 'Hardware Channel',
	id: 'hw',
	default: '0',
	choices: [
		{ id: '0', label: 'Channel 0' },
		{ id: '1', label: 'Channel 1' },
	],
}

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

		const resolveAudioLevel = (hw, channel, window) => {
			const raw = this.getAudioLevel(hw || 0, channel, window)
			const value = raw === '' || raw === undefined || raw === null ? NaN : Number(raw)
			return Number.isFinite(value) ? value : null
		}

		const isErrorStatus = (message) => !['Off', 'Pending', 'Running'].includes(message)

		const normalizeDetectedFormat = (value) => {
			const format = String(value || '').trim()
			if (!format || format === 'FORMAT_UNDEFINED') return 'No Signal'
			return format.replace(/^FORMAT_/, '')
		}

		this.setFeedbackDefinitions({
			InputDetected: {
				type: 'advanced',
				name: 'Input: Signal Detected',
				description: 'Background green if detected is true; red if false',
				options: [HW_CHANNEL_OPTION],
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
				name: 'Input: Source and Format',
				description: 'Shows current input source and detected resolution, with green/red signal state',
				options: [HW_CHANNEL_OPTION, SHOW_TEXT_OPTION],
				callback: (feedback) => {
					const hw = String(feedback.options.hw || '0')
					const detected = Boolean(this.STATE?.[`in_channel_${hw}_detected`])
					const inputType = String(this.STATE?.[`in_channel_${hw}_video_input`] || 'Unknown').trim() || 'Unknown'
					const detectedFormat = normalizeDetectedFormat(this.STATE?.[`in_channel_${hw}_detected_format`])

					return applyShowText(feedback, {
						text: `Input ${hw}\n${inputType}\n${detectedFormat}`,
						color: white,
						bgcolor: detected ? green : red,
					})
				},
			},
			InputSourceStatus: {
				type: 'advanced',
				name: 'Input: Source Selected',
				description: 'Shows a fixed source label and turns green only when that source is selected with signal present',
				options: [
					HW_CHANNEL_OPTION,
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
					SHOW_TEXT_OPTION,
				],
				callback: (feedback) => {
					const hw = String(feedback.options.hw || '0')
					const detected = Boolean(this.STATE?.[`in_channel_${hw}_detected`])
					// The source chosen on the device (Auto stays Auto, whatever connector it picked).
					const currentInputValue = String(this.STATE?.[`in_channel_${hw}_video_input_setting`] || '')
						.trim()
						.toUpperCase()
					const targetInputType = String(feedback.options.targetInputType || 'Unknown').trim() || 'Unknown'
					const targetInputValue = String(feedback.options.targetInputValue || '').trim()
					const detectedFormat = normalizeDetectedFormat(this.STATE?.[`in_channel_${hw}_detected_format`])
					const expectedInputValue = String(targetInputValue || '')
						.replace(/^input_/i, '')
						.toUpperCase()
					const isActive = detected && currentInputValue === expectedInputValue

					return applyShowText(feedback, {
						text: `Input ${hw}\n${targetInputType}\n${detectedFormat}`,
						color: white,
						bgcolor: isActive ? green : red,
					})
				},
			},
			InputSourceIs: {
				type: 'boolean',
				name: 'Input: Source Is',
				description:
					'True when the input is using the chosen source; on Auto, the connector Auto picked (e.g. to show an SDI or HDMI icon)',
				defaultStyle: {},
				options: [
					HW_CHANNEL_OPTION,
					{
						type: 'dropdown',
						label: 'Source',
						id: 'source',
						default: 'input_sdi',
						choices: [
							{ id: 'input_sdi', label: 'SDI' },
							{ id: 'input_hdmi', label: 'HDMI' },
							{ id: 'input_tpg', label: 'Test pattern (TPG)' },
							{ id: 'input_auto', label: 'Auto' },
						],
					},
				],
				callback: (feedback) => {
					const hw = String(feedback.options.hw || '0')
					const setting = this.STATE?.[`in_channel_${hw}_info`]?.video_input?.value
					const active = this.STATE?.[`in_channel_${hw}_active_source`] ?? setting
					return active === feedback.options.source || setting === feedback.options.source
				},
			},
			outStreamStatus: {
				type: 'boolean',
				name: 'Output: Status',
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
						return isErrorStatus(actualStatus)
					}

					return actualStatus === expectedStatus
				},
			},
			OutputError: {
				type: 'boolean',
				name: 'Output: Error',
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
						(entry) => String(entry.out_stream_id) === String(feedback.options.streamId),
					)
					if (!stream || stream.enable === false) return false
					return isErrorStatus(stream?.status?.message || 'Unknown')
				},
			},
			AnyOutputRunning: {
				type: 'boolean',
				name: 'Outputs: Any Running',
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
							(stream?.status?.message || 'Unknown') === 'Running',
					)
				},
			},
			AudioLevelAboveThreshold: {
				type: 'boolean',
				name: 'Audio: Level Above Threshold',
				description: 'True when the selected channel audio level is above the chosen dB threshold',
				defaultStyle: {
					color: white,
					bgcolor: green,
				},
				options: [
					LIVE_INPUT_OPTION,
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
					},
				],
				callback: async (feedback, context) => {
					const level = resolveAudioLevel(feedback.options.hw, feedback.options.channel, feedback.options.window)
					const rawThreshold = String(feedback.options.threshold ?? '')
					const threshold = Number(
						rawThreshold.includes('$(') ? await context.parseVariablesInString(rawThreshold) : rawThreshold,
					)
					if (level === null || !Number.isFinite(threshold)) return false
					return level >= threshold
				},
			},
			LiveThumbnailImage: {
				type: 'advanced',
				name: 'Thumbnail: Live Image',
				description: "Displays the selected input's live thumbnail on a button",
				options: [LIVE_INPUT_OPTION],
				callback: async (feedback) => {
					const { width, height } = imageSize(feedback)
					const png64 = await this.getThumbnailPng64(width, height, feedback.options.hw)
					if (!png64) {
						return {
							text: 'Thumb\nWaiting',
							color: white,
							bgcolor: black,
						}
					}

					return {
						text: '',
						color: white,
						bgcolor: black,
						png64,
						pngalignment: 'center:center',
					}
				},
			},
			LiveThumbnailTileImage: {
				type: 'advanced',
				name: 'Thumbnail: Mosaic Tile',
				description: "Displays one tile from a 4 x 3 grid of the selected input's live thumbnail",
				options: [
					LIVE_INPUT_OPTION,
					{
						type: 'dropdown',
						label: 'Row',
						id: 'row',
						default: '0',
						choices: [
							{ id: '0', label: 'Top Row' },
							{ id: '1', label: 'Middle Row' },
							{ id: '2', label: 'Bottom Row' },
						],
					},
					{
						type: 'dropdown',
						label: 'Column',
						id: 'col',
						default: '0',
						choices: [
							{ id: '0', label: 'Left Column' },
							{ id: '1', label: 'Inner Left Column' },
							{ id: '2', label: 'Inner Right Column' },
							{ id: '3', label: 'Right Column' },
						],
					},
				],
				callback: async (feedback) => {
					const { width, height } = imageSize(feedback)
					const png64 = await this.getThumbnailTilePng64(
						width,
						height,
						feedback.options.row,
						feedback.options.col,
						3,
						4,
						feedback.options.hw,
					)
					if (!png64) {
						return {
							text: 'Tile\nWaiting',
							color: white,
							bgcolor: black,
						}
					}

					return {
						text: '',
						color: white,
						bgcolor: black,
						png64,
						pngalignment: 'center:center',
					}
				},
			},
			ScteLastDecodeType: {
				type: 'boolean',
				name: 'SCTE-35: Last Segmentation Type',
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
				name: 'Outputs: Overall Status',
				description: 'Shows if all output streams are Off, all Running, or in a Mixed state',
				options: [SHOW_TEXT_OPTION],
				callback: (feedback) => {
					const result = overallStatus()
					return applyShowText(feedback, result)
				},
			},
		})

		// Overall state of the named, non-thumbnail outputs.
		const overallStatus = () => {
			const trackedStreams = (this.STATE.out_streams_info || []).filter(
				(stream) => stream.output_type !== 'thumbnail' && stream.name && stream.name.trim() !== '',
			)

			if (trackedStreams.length === 0) {
				return { text: 'No Outputs', color: white, bgcolor: black }
			}

			const statuses = trackedStreams.map((stream) =>
				stream.enable === false ? 'Off' : stream?.status?.message || 'Unknown',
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
		}
	},
}
