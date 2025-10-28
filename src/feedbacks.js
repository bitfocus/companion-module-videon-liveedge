const { combineRgb } = require('@companion-module/base')
module.exports = {
	updateFeedbacks() {
		let self = this
		const choicesList = (self.STATE.out_streams_info || []).map(stream => ({
			id: String(stream.out_stream_id),
			label: stream.name ? `${stream.name} (${stream.out_stream_id})` : `Stream ${stream.out_stream_id}`
		}))
		const feedbacks = {}

		const white = combineRgb(255, 255, 255)
		const black = combineRgb(0, 0, 0)
		const red = combineRgb(220, 53, 69)
		const green = combineRgb(0, 204, 0)
		const orange = combineRgb(255, 102, 0)
		const blue = combineRgb(0, 0, 255)

		// Input detection status (per hardware channel)
		feedbacks.InputDetected = {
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
			callback: function (feedback) {
				const hw = String(feedback.options.hw || '0')
				const key = `in_channel_${hw}_detected`
				const detected = Boolean(self.STATE && self.STATE[key])
				return {
					//text: detected ? `Input ${hw}: Detected` : `Input ${hw}: Not Detected`,
					color: white,
					bgcolor: detected ? green : red,
				}
			},
		}


		feedbacks.outStreamStatus = {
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
					default: '',
					choices: choicesList,
				},
			],
			callback: function (feedback) {
				const { status, streamId } = feedback.options
				const stream = self.STATE.out_streams_info?.find((s) => s.out_stream_id == streamId)

				if (!stream || !stream.status || !stream.status.message) {
					return status === 'Error'
				}

				const actualStatus = stream.status.message
				const validStatuses = ['Off', 'Pending', 'Running']
				if (status === 'Error') {
					return !validStatuses.includes(actualStatus)
				}

				return actualStatus === status
			},
		}
		feedbacks.DeviceStreamStatus = {
			type: 'boolean',
			name: 'Stream Status',
			description: 'Indicate if any output of the device is streaming',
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
					default: '',
					choices: choicesList,
				},
			],
			callback: function (feedback) {
				const { status, streamId } = feedback.options
				const stream = self.STATE.out_streams_info?.find((s) => s.out_stream_id == streamId)

				if (!stream || !stream.status || !stream.status.message) {
					return status === 'Error'
				}

				const actualStatus = stream.status.message
				const validStatuses = ['Off', 'Pending', 'Running']
				if (status === 'Error') {
					return !validStatuses.includes(actualStatus)
				}

				return actualStatus === status
			},
		}

		feedbacks.DeviceStreamStatus = {
			type: 'advanced',
			name: 'Device Stream Overall Status',
			description: 'Shows if all output streams are Off, all Running, or in a Mixed state',
			options: [],
			callback: function () {
				const streams = (self.STATE.out_streams_info || []).filter(
					(s) => s.name && s.name.trim() !== ''
				)
				const statuses = streams.filter((s) => s.name && s.name.trim() !== '').map((s) => s?.status?.message || 'Unknown')
				const uniqueStatuses = [...new Set(statuses)]

				if (uniqueStatuses.length === 1) {
					const status = uniqueStatuses[0]
					if (status === 'Running') {
						return {
							text: 'All Outputs Running',
							color: white,
							bgcolor: green,
						}
					} else if (status === 'Off') {
						return {
							text: 'All Outputs Off',
							color: white,
							bgcolor: black,
						}
					}
				}

				return {
					text: 'Mixed State',
					color: white,
					bgcolor: orange,
				}
			},
		}

		

		self.setFeedbackDefinitions(feedbacks)
	},
}
