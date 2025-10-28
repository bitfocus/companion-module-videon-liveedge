const { InstanceStatus } = require('@companion-module/base')
const fs = require('fs')
const path = require('path')
module.exports = {
	updateActions() {
		let self = this // required to have referenece to outer `this`
		if (!self.STATE.out_streams_info || self.STATE.out_streams_info.length === 0) {
			self.log('warn', 'Skipping action definition: out_streams_info not ready')
			return
		}

		const choicesList = self.STATE.out_streams_info.map(stream => ({
			id: String(stream.out_stream_id),
			label: stream.name ? `${stream.name} (${stream.out_stream_id})` : `Stream ${stream.out_stream_id}`
		}))

		// Helper: find input channel by hardware index (0 or 1)
		const getInChannelByHw = async (hwTarget) => {
			const listResult = await self.connection.sendRequest('/in_channels')
			const inChannels = listResult.response?.in_channels
			if (!inChannels || inChannels.length === 0) {
				self.log('error', 'No input channels available')
				return { id: null, config: null }
			}
			for (const ch of inChannels) {
				const id = ch.in_channel_id
				const detail = await self.connection.sendRequest(`/in_channels/${id}`)
				const hw = detail.response?.input_type?.hardware?.hw_channel
				if (hw === hwTarget) {
					return { id, config: detail.response }
				}
			}
			return { id: null, config: null }
		}

		// Define SetInputSource1 and ToggleInputSource1 for conditional registration
		const SetInputSource1 = {
			name: 'Set Input Source 1',
			description: 'Set input type for Input 1',
			options: [
				{
					type: 'checkbox',
					label: 'Enable Input Type Change',
					id: 'enableInputChange',
					default: true,
				},
				{
					type: 'dropdown',
					label: 'Input Type',
					id: 'inputType',
					default: 'input_sdi',
					choices: [
						{ id: 'input_sdi', label: 'SDI' },
						{ id: 'input_hdmi', label: 'HDMI' },
						{ id: 'input_tpg', label: 'TPG' },
					],
				}
			],
			callback: async (event) => {
				const inputType = event.options.inputType
				try {
					const { id: inChannelId, config: channelConfig } = await getInChannelByHw(1)
					if (!inChannelId || !channelConfig) {
						self.log('error', 'Matching input channel (hw=1) not found')
						return
					}
					if (event.options.enableInputChange) {
						channelConfig.video_input.value = inputType
					}
					
					const updateResult = await self.connection.sendCustomRequest(`/in_channels/${inChannelId}`, '', channelConfig, 'PUT')
					if (updateResult.status !== 'success') {
						self.log('error', `Failed to update Input 1: ${updateResult.response}`)
					} else {
						self.log('info', `Input 1 set to '${channelConfig.video_input.value}'`)
					}
				} catch (err) {
					self.log('error', `SetInputSource1 error: ${err.message}`)
				}
				if (typeof self.pollNow === 'function') {
					await self.pollNow()
				}
			}
		}
		const ToggleInputSource1 = {
			name: 'Toggle Input Source 1',
			description: 'Toggle input type for Input 1',
			options: [],
			callback: async (event) => {
				try {
					const { id: inChannelId, config: channelConfig } = await getInChannelByHw(1)
					if (!inChannelId || !channelConfig) {
						self.log('error', 'Matching input channel (hw=1) not found')
						return
					}
					const validInputs = ['input_sdi', 'input_hdmi', 'input_tpg']
					const cur_vid_input = channelConfig.video_input.value
					const currentIndex = validInputs.indexOf(cur_vid_input)
					let nextIndex = (currentIndex + 1) % validInputs.length
					if (currentIndex === -1) nextIndex = 0
					let newInputType = validInputs[nextIndex]
					if (newInputType === cur_vid_input) {
						nextIndex = (nextIndex + 1) % validInputs.length
						newInputType = validInputs[nextIndex]
					}
					channelConfig.video_input.value = newInputType
					const updateResult = await self.connection.sendCustomRequest(`/in_channels/${inChannelId}`, '', channelConfig, 'PUT')
					if (updateResult.status !== 'success') {
						self.log('error', `Failed to update Input 1: ${updateResult.response}`)
					} else {
						self.log('info', `Input 1 set to '${newInputType}'`)
						self.STATE.in_channel_1_video_input = newInputType === 'input_sdi' ? 'SDI' : newInputType === 'input_tpg' ? 'TPG' : newInputType === 'input_hdmi' ? 'HDMI' : newInputType
						self.checkVariables && self.checkVariables()
					}
				} catch (err) {
					self.log('error', `ToggleInputSource1 error: ${err.message}`)
				}
				if (typeof self.pollNow === 'function') {
					await self.pollNow()
				}
			}
		}

		// Prepare actions object to register conditionally
		const actionsToRegister = {
			PollNow: {
				name: 'Poll now',
				description: 'Force one polling tick immediately',
				options: [],
				callback: async () => {
					if (typeof self.pollNow === 'function') {
						await self.pollNow()
						self.log('info', 'Poll tick executed')
					} else {
						self.log('error', 'pollNow() not available')
					}
				},
			},
			StartStream: {
				name: 'Start Streaming',
				description: 'Start Streaming',
				options: [
					{
						type: 'dropdown',
						label: 'Select Stream ID',
						id: 'streamId',
						default: choicesList[0]?.id || '',
						choices: choicesList,
						allowCustom: false,
						tooltip: 'Choose a stream ID to start.'
					},
					{
						type: 'checkbox',
						label: 'Enable Stream',
						id: 'enableStream',
						default: true,
						tooltip: 'Check to enable the stream; uncheck to disable it.'
					}
				],
				callback: async (event) => {
					const streamId = event.options.streamId
					const enableStream = event.options.enableStream === true
					if (!streamId || streamId === 'NA') {
						self.log('warn', 'No valid stream ID provided.')
						return
					}
					self.log('info', 'sending Start to Stream: ' + streamId)
					//Get Output Detail
					try {
						const detResponse = await self.connection.sendRequest(`/out_streams/${streamId}`)
						//self.log('info', 'Stream details1: ' + JSON.stringify(detResponse))
						const outputDetail = detResponse.response;
						if (outputDetail.enable === enableStream) {
							self.log('info', `Stream ${streamId} is already ${enableStream ? 'enabled' : 'disabled'}. Skipping update.`)
							return
						}
						// Enable/Disable Selected Output
						outputDetail.enable = enableStream
						//Send Put Request to update output channel to be enabled/disabled
						const updateResult = await self.connection.sendCustomRequest(`/out_streams/${streamId}`, '', outputDetail, 'PUT');
						self.log('debug', 'action call: Output update result: ' + JSON.stringify(updateResult));
						if (updateResult.status !== 'success') {
							self.log('error', `Failed to enable output ${streamId}: ` + updateResult.response);
						} else {
							self.log('info', `Output ${streamId} enabled`);
						}
					} catch (err) {
						self.log('error', 'Failed to fetch stream details: ' + err.message)
					}
					if (typeof self.pollNow === 'function') {
						await self.pollNow()
					}
				}
			},
			SetAllOutputs: {
				name: 'Enable/Disable All Streams',
				description: 'Set all output streams to enabled or disabled',
				options: [
					{
						type: 'checkbox',
						label: 'Enable All Outputs',
						id: 'enableAll',
						default: true,
						tooltip: 'Enable or disable all output streams'
					}
				],
				callback: async (event) => {
					const enableAll = event.options.enableAll === true
					self.log('info', `Setting all streams to ${enableAll ? 'enabled' : 'disabled'}`)

					for (const stream of choicesList) {
						try {
							const streamId = stream.id
							const detResponse = await self.connection.sendRequest(`/out_streams/${streamId}`)
							const outputDetail = detResponse.response

							// Skip streams of type 'thumbnail' or with name containing "sKiP" (exact case)
							if (
								outputDetail.output_type?.value === 'thumbnail' ||
								(outputDetail.name?.includes('sKiP'))
							) {
								self.log('info', `Skipping stream ${streamId} (type: ${outputDetail.output_type?.value}, name: "${outputDetail.name}")`)
								continue
							}

							if (outputDetail.enable === enableAll) {
								self.log('info', `Stream ${streamId} already ${enableAll ? 'enabled' : 'disabled'}, skipping.`)
								continue
							}

							outputDetail.enable = enableAll
							const updateResult = await self.connection.sendCustomRequest(`/out_streams/${streamId}`, '', outputDetail, 'PUT')
							if (updateResult.status !== 'success') {
								self.log('error', `Failed to update stream ${streamId}: ${updateResult.response}`)
							} else {
								self.log('info', `Stream ${streamId} successfully ${enableAll ? 'enabled' : 'disabled'}`)
							}
						} catch (err) {
							self.log('error', `Failed to update stream: ${err.message}`)
						}
					}
					if (typeof self.pollNow === 'function') {
						await self.pollNow()
					}
				}
			},
			ToggleAllOutputs: {
				name: 'Toggle All Streams',
				description: 'Toggle enabled/disabled state for all output streams',
				options: [],
				callback: async (event) => {
					self.log('info', 'Toggling all streams\' enabled/disabled state')

					for (const stream of choicesList) {
						try {
							const streamId = stream.id
							const detResponse = await self.connection.sendRequest(`/out_streams/${streamId}`)
							const outputDetail = detResponse.response

							// Skip streams of type 'thumbnail' or with name containing "sKiP" (exact case)
							if (
								outputDetail.output_type?.value === 'thumbnail' ||
								(outputDetail.name?.includes('sKiP'))
							) {
								self.log('info', `Skipping stream ${streamId} (type: ${outputDetail.output_type?.value}, name: "${outputDetail.name}")`)
								continue
							}

							const newState = !Boolean(outputDetail.enable)
							outputDetail.enable = newState

							const updateResult = await self.connection.sendCustomRequest(`/out_streams/${streamId}`, '', outputDetail, 'PUT')
							if (updateResult.status !== 'success') {
								self.log('error', `Failed to toggle stream ${streamId}: ${updateResult.response}`)
							} else {
								self.log('info', `Stream ${streamId} toggled to ${newState ? 'enabled' : 'disabled'}`)
							}
						} catch (err) {
							self.log('error', `Failed to toggle stream: ${err.message}`)
						}
					}

					if (typeof self.pollNow === 'function') {
						await self.pollNow()
					}
				}
			},
			ToggleInputSource0: {
				name: 'Toggle Input Source 0',
				description: 'Toggle input type for Input 0',
				options: [],
				callback: async (event) => {
					try {
						const { id: inChannelId, config: channelConfig } = await getInChannelByHw(0)
						if (!inChannelId || !channelConfig) {
							self.log('error', 'Matching input channel (hw=0) not found')
							return
						}
						let validInputs = []
						if (self.config.model === 'V1') validInputs = ['input_sdi', 'input_tpg']
						if (self.config.model === 'V0') validInputs = ['input_sdi', 'input_hdmi']
						const cur_vid_input = channelConfig.video_input.value
						const currentIndex = validInputs.indexOf(cur_vid_input)
						let nextIndex = (currentIndex + 1) % validInputs.length
						if (currentIndex === -1) nextIndex = 0
						let newInputType = validInputs[nextIndex]
						if (newInputType === cur_vid_input) {
							nextIndex = (nextIndex + 1) % validInputs.length
							newInputType = validInputs[nextIndex]
						}
						channelConfig.video_input.value = newInputType
						const updateResult = await self.connection.sendCustomRequest(`/in_channels/${inChannelId}`, '', channelConfig, 'PUT')
						if (updateResult.status !== 'success') {
							self.log('error', `Failed to update Input 0: ${updateResult.response}`)
						} else {
							self.log('info', `Input 0 set to '${newInputType}'`)
							self.STATE.in_channel_0_video_input = newInputType === 'input_sdi' ? 'SDI' : newInputType === 'input_tpg' ? 'TPG' : newInputType === 'input_hdmi' ? 'HDMI' : newInputType
							self.checkVariables && self.checkVariables()
						}
					} catch (err) {
						self.log('error', `ToggleInputSource0 error: ${err.message}`)
					}
					if (typeof self.pollNow === 'function') {
						await self.pollNow()
					}
				}
			},
	
			// SetInputSource0 will be split and conditionally registered below
			SCTE35Splice: {
				name: 'SCTE 35 Action',
				description: 'Trigger SCTE35 Splice Insert on selected input',
				options: [
					{
						type: 'dropdown',
						label: 'SCTE35 Command Type',
						id: 'scte35_type',
						default: 'Splice Insert',
						choices: [
							{ id: 'Splice Insert', label: 'Splice Insert' },
							{ id: 'Time Signal Start', label: 'Time Signal Start' },
							{ id: 'Time Signal End', label: 'Time Signal End' },
							{ id: 'Cancel', label: 'Cancel' }
						],
					},
					{
						type: 'textinput',
						label: 'Time Signal Start Entry',
						id: 'time_signal_start_entry',
						default: '021c435545494800008e7fcf00005265c008080000000000000000340200',
						useVariables: false,
					},
					{
						type: 'textinput',
						label: 'Time Signal End Entry',
						id: 'time_signal_end_entry',
						default: '0217435545494800008E7F9F08080000000000000000350200',
						useVariables: false,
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
					{
						type: 'dropdown',
						label: 'Select Input Channel ID',
						id: 'in_channel_id',
						default: self.STATE.in_channel_ids?.[0] ? String(self.STATE.in_channel_ids[0]) : '',
						choices: self.STATE.in_channel_ids?.map(id => ({ id: String(id), label: `Input ${id}` })) || [],
					}
				],
				callback: async (event) => {
					const startTime = Date.now()
					const dur_val = parseInt(event.options.dur_val, 10)
					const preroll_val = parseInt(event.options.preroll_val, 10)
					const selected_in_channel_id = parseInt(event.options.in_channel_id, 10)
					const scte35_type = event.options.scte35_type
					const time_signal_start_entry = event.options.time_signal_start_entry
					const time_signal_end_entry = event.options.time_signal_end_entry

					try {
						const encList = await self.connection.sendRequest(`/encoders/data_encoders`)
						const scte35_encoders = encList.response?.data_encoders?.filter(e => e.codec === 'scte35') || []

						let sel_SCTE35_id = null
						for (const enc of scte35_encoders) {
							const detail = await self.connection.sendRequest(`/encoders/data_encoders/${enc.data_encoder_id}`)
							if (detail.response?.in_channel_id === selected_in_channel_id) {
								sel_SCTE35_id = detail.response.data_encoder_id
								break
							}
						}

						if (!sel_SCTE35_id) {
							self.log('error', `No SCTE35 encoder found for input ${selected_in_channel_id}`)
							return
						}

						let url = `/encoders/data_encoders/${sel_SCTE35_id}/splice_commands`
						let cmd = ''
						let body = null
						let method = 'POST'

						if (scte35_type === 'Splice Insert') {
							body = {
								"splice_command": {
									"value": "splice_insert",
									"splice_insert": {
										"preroll_time_msec": preroll_val,
										"duration_msec": dur_val * 1000
									}
								}
							}
						} else if (scte35_type === 'Time Signal Start') {
							body = {
								"splice_command": {
									"value": "time_signal",
									"time_signal": {
										"preroll_time_msec": preroll_val,
										"segmentation_descriptor": time_signal_start_entry
									}
								}
							}
						} else if (scte35_type === 'Time Signal End') {
							body = {
								"splice_command": {
									"value": "time_signal",
									"time_signal": {
										"preroll_time_msec": preroll_val,
										"segmentation_descriptor": time_signal_end_entry
									}
								}
							}
						} else if (scte35_type === 'Cancel') {
							method = 'DELETE'
							body = ''
						}

						const result = await self.connection.sendCustomRequest(url, cmd, body, method)
						if (result.status === 'success') {
							self.log('info', `SCTE35 ${scte35_type} command sent to encoder ${sel_SCTE35_id}`)
						} else {
							self.log('error', `Failed to send SCTE35 ${scte35_type} command: ${result.response}`)
						}
					} catch (err) {
						self.log('error', `SCTE35Splice error: ${err.message}`)
					}

					const endTime = Date.now()
					self.log('info', `SCTE 35 Action duration: ${endTime - startTime} ms`)
					if (typeof self.pollNow === 'function') {
						await self.pollNow()
					}
				}
			}
		}
		// Define SetInputSource0 for V1
		const SetInputSource0_V1 = {
			name: 'Set Input Source 0 (V1)',
			description: 'Set input type for Input 0 (V1)',
			options: [
				{
					type: 'checkbox',
					label: 'Enable Input Type Change',
					id: 'enableInputChange',
					default: true,
				},
				{
					type: 'dropdown',
					label: 'Input Type',
					id: 'inputType',
					default: 'input_sdi',
					choices: [
						{ id: 'input_sdi', label: 'SDI' },
						{ id: 'input_tpg', label: 'TPG' },
					],
				}
			],
			callback: async (event) => {
				const inputType = event.options.inputType
				try {
					const { id: inChannelId, config: channelConfig } = await getInChannelByHw(0)
					if (!inChannelId || !channelConfig) {
						self.log('error', 'Matching input channel (hw=0) not found')
						return
					}
					if (event.options.enableInputChange) {
						channelConfig.video_input.value = inputType
					}
					if (channelConfig.graphic_overlay && typeof channelConfig.graphic_overlay.enable === 'boolean') {
						channelConfig.graphic_overlay.enable = event.options.enableOverlay
					}
					if (Object.prototype.hasOwnProperty.call(channelConfig, 'enable_cef')) {
						channelConfig.enable_cef = event.options.enableCef
					}
					const updateResult = await self.connection.sendCustomRequest(`/in_channels/${inChannelId}`, '', channelConfig, 'PUT')
					if (updateResult.status !== 'success') {
						self.log('error', `Failed to update Input 0: ${updateResult.response}`)
					} else {
						self.log('info', `Input 0 set to '${channelConfig.video_input.value}'`)
					}
				} catch (err) {
					self.log('error', `SetInputSource0 error: ${err.message}`)
				}
				if (typeof self.pollNow === 'function') {
					await self.pollNow()
				}
			}
		}
		// Define SetInputSource0 for V0
		const SetInputSource0_V0 = {
			name: 'Set Input Source 0 (V0)',
			description: 'Set input type for Input 0 (V0)',
			options: [
				{
					type: 'checkbox',
					label: 'Enable Input Type Change',
					id: 'enableInputChange',
					default: true,
				},
				{
					type: 'dropdown',
					label: 'Input Type',
					id: 'inputType',
					default: 'input_sdi',
					choices: [
						{ id: 'input_sdi', label: 'SDI' },
						{ id: 'input_hdmi', label: 'HDMI' },
					],
				}
			],
			callback: async (event) => {
				const inputType = event.options.inputType
				try {
					const { id: inChannelId, config: channelConfig } = await getInChannelByHw(0)
					if (!inChannelId || !channelConfig) {
						self.log('error', 'Matching input channel (hw=0) not found')
						return
					}
					if (event.options.enableInputChange) {
						channelConfig.video_input.value = inputType
					}
					const updateResult = await self.connection.sendCustomRequest(`/in_channels/${inChannelId}`, '', channelConfig, 'PUT')
					if (updateResult.status !== 'success') {
						self.log('error', `Failed to update Input 0: ${updateResult.response}`)
					} else {
						self.log('info', `Input 0 set to '${channelConfig.video_input.value}'`)
					}
				} catch (err) {
					self.log('error', `SetInputSource0 error: ${err.message}`)
				}
				if (typeof self.pollNow === 'function') {
					await self.pollNow()
				}
			}
		}

		// Conditionally add the correct SetInputSource0 action by model
		if (this.config.model === 'V1') {
			actionsToRegister.SetInputSource0_V1 = SetInputSource0_V1
			// Also add SetInputSource1 and ToggleInputSource1 for V1
			actionsToRegister.SetInputSource1 = SetInputSource1
			actionsToRegister.ToggleInputSource1 = ToggleInputSource1
		} else if (this.config.model === 'V0') {
			actionsToRegister.SetInputSource0_V0 = SetInputSource0_V0
		}

		// Register actions
		self.setActionDefinitions(actionsToRegister)
	},
}
