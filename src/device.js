const { INPUT_TYPE_LABELS, MODEL_CAPABILITIES, DEFAULT_MODEL } = require('./constants')

function safeJsonString(value) {
	if (value === undefined) return ''

	try {
		return JSON.stringify(value)
	} catch (error) {
		return String(value)
	}
}

function normalizeStreamInfo(detail, id) {
	return {
		out_stream_id: id,
		name: detail?.name ?? '',
		enable: Boolean(detail?.enable),
		output_type: detail?.output_type?.value,
		status: {
			message: detail?.status?.message || 'Unknown',
		},
	}
}

function formatDbValue(value) {
	return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(1) : ''
}

module.exports = {
	getModelCapabilities(model = DEFAULT_MODEL) {
		return MODEL_CAPABILITIES[model] || MODEL_CAPABILITIES[DEFAULT_MODEL]
	},

	getInputTypeChoices(hwChannel) {
		const capabilities = this.getModelCapabilities(this.config?.model)
		const supportedTypes = capabilities.inputTypesByHardware?.[hwChannel] || []

		return supportedTypes.map((id) => ({
			id,
			label: INPUT_TYPE_LABELS[id] || id,
		}))
	},

	formatInputTypeLabel(inputType) {
		return INPUT_TYPE_LABELS[inputType] || inputType || ''
	},

	getOutStreamChoices() {
		return (this.STATE.out_streams_info || []).map((stream) => ({
			id: String(stream.out_stream_id),
			label: stream.name ? `${stream.name} (${stream.out_stream_id})` : `Stream ${stream.out_stream_id}`,
		}))
	},

	getInputChoices() {
		return (this.STATE.in_channel_ids || []).map((id) => ({
			id: String(id),
			label: `Input ${id}`,
		}))
	},

	getVideoEncoderChoices() {
		return (this.STATE.vid_encoder_info || []).map((encoder) => ({
			id: String(encoder.vid_encoder_id),
			label: encoder.name ? `${encoder.name} (${encoder.vid_encoder_id})` : `Video Encoder ${encoder.vid_encoder_id}`,
		}))
	},

	getAudioEncoderChoices() {
		return (this.STATE.aud_encoder_info || []).map((encoder) => ({
			id: String(encoder.aud_encoder_id),
			label: encoder.name ? `${encoder.name} (${encoder.aud_encoder_id})` : `Audio Encoder ${encoder.aud_encoder_id}`,
		}))
	},

	async refreshAudioLevels() {
		const result = await this.connection.getLive('/audio_levels.json')
		if (result.status !== 'success' || !Array.isArray(result.response?.audio_levels)) {
			return result
		}

		const levels = result.response.audio_levels
		this.STATE.audio_levels = safeJsonString(levels)

		const summary = levels
			.slice(0, 2)
			.map((level) => `CH${level.channel_num}: ${formatDbValue(level.max_hold_db_200ms)} dB`)
			.join(' | ')

		this.STATE.audio_level_summary = summary

		for (const level of levels) {
			const channel = level.channel_num
			this.STATE[`audio_level_ch${channel}_db_200ms`] = formatDbValue(level.max_hold_db_200ms)
			this.STATE[`audio_level_ch${channel}_db_5s`] = formatDbValue(level.max_hold_db_5s)
		}

		return {
			status: 'success',
			response: levels,
		}
	},

	async refreshOutStreams() {
		const listResult = await this.connection.get('/out_streams')
		if (listResult.status !== 'success') {
			return listResult
		}

		const outStreamIds = (listResult.response?.out_streams || []).map((stream) => stream.out_stream_id)
		const detailResults = await Promise.all(
			outStreamIds.map(async (id) => {
				const detail = await this.connection.get(`/out_streams/${id}`)
				if (detail.status !== 'success') return null
				return normalizeStreamInfo(detail.response, id)
			})
		)

		this.STATE.out_stream_ids = outStreamIds
		this.STATE.out_streams_info = detailResults.filter(Boolean)

		return {
			status: 'success',
			response: this.STATE.out_streams_info,
		}
	},

	async refreshInputs() {
		const listResult = await this.connection.get('/in_channels')
		if (listResult.status !== 'success') {
			return listResult
		}

		const channelIds = (listResult.response?.in_channels || []).map((channel) => channel.in_channel_id)
		const detailResults = await Promise.all(
			channelIds.map(async (id) => {
				const detail = await this.connection.get(`/in_channels/${id}`)
				return detail.status === 'success' ? detail.response : null
			})
		)

		this.STATE.in_channel_ids = channelIds

		for (const detail of detailResults.filter(Boolean)) {
			const hwChannel = detail?.input_type?.hardware?.hw_channel
			if (hwChannel === undefined) continue

			const detectedFormat = detail?.video_input?.detected_format?.value || 'FORMAT_UNDEFINED'
			const detected = detectedFormat !== 'FORMAT_UNDEFINED'
			const inChannelId = detail?.in_channel_id

			this.STATE[`in_channel_${hwChannel}_info`] = detail
			this.STATE[`in_channel_${hwChannel}_video_input`] = this.formatInputTypeLabel(detail?.video_input?.value)
			this.STATE[`in_channel_${hwChannel}_detected_format`] = detectedFormat
			this.STATE[`in_channel_${hwChannel}_detected`] = detected
			this.STATE[`in_channel_${hwChannel}_ID`] = inChannelId
		}

		return {
			status: 'success',
			response: detailResults.filter(Boolean),
		}
	},

	async refreshEncoders() {
		const listResult = await this.connection.get('/encoders')
		if (listResult.status !== 'success') {
			return listResult
		}

		const groups = [
			{
				listKey: 'vid_encoders',
				idKey: 'vid_encoder_id',
				stateIdsKey: 'vid_encoder_ids',
				stateInfoKey: 'vid_encoder_info',
				endpoint: (id) => `/encoders/vid_encoders/${id}`,
				mapDetail: (detail, id) => ({
					vid_encoder_id: id,
					name: detail?.name,
					status: detail?.status,
					bitrate: detail?.bitrate?.value ?? detail?.bitrate ?? null,
					current_bitrate: detail?.current_bitrate,
					bitrate_mode: detail?.bitrate_mode?.value,
					latency_mode: detail?.latency_mode?.value,
					keyframe_interval: detail?.keyframe_interval,
				}),
			},
			{
				listKey: 'aud_encoders',
				idKey: 'aud_encoder_id',
				stateIdsKey: 'aud_encoder_ids',
				stateInfoKey: 'aud_encoder_info',
				endpoint: (id) => `/encoders/aud_encoders/${id}`,
				mapDetail: (detail, id) => ({
					aud_encoder_id: id,
					name: detail?.name,
					status: detail?.status,
					bitrate: detail?.bitrate?.value ?? detail?.bitrate ?? null,
					bitrate_mode: detail?.bitrate_mode?.value,
				}),
			},
			{
				listKey: 'data_encoders',
				idKey: 'data_encoder_id',
				stateIdsKey: 'data_encoder_ids',
				stateInfoKey: 'data_encoder_info',
				endpoint: (id) => `/encoders/data_encoders/${id}`,
				mapDetail: (detail, id) => ({
					data_encoder_id: id,
					name: detail?.name,
					status: detail?.status,
				}),
			},
		]

		for (const group of groups) {
			const ids = (listResult.response?.[group.listKey] || []).map((entry) => entry[group.idKey])
			const details = await Promise.all(
				ids.map(async (id) => {
					const detail = await this.connection.get(group.endpoint(id))
					if (detail.status !== 'success') return null
					return group.mapDetail(detail.response, id)
				})
			)

			this.STATE[group.stateIdsKey] = ids
			this.STATE[group.stateInfoKey] = details.filter(Boolean)
			this.STATE[group.stateInfoKey.replace('_info', 's_info')] = details.filter(Boolean)
		}

		return { status: 'success' }
	},

	async refreshSystemInfo() {
		const capabilities = this.getModelCapabilities(this.config?.model)

		if (capabilities.healthSource === 'systemApi') {
			const healthResponse = await this.connection.getSystem('/health')
			if (healthResponse.status === 'success' && healthResponse.response) {
				const info = healthResponse.response
				this.STATE.health_info = safeJsonString(info)
				this.setVariableValues({
					healthInfoSomTemp: typeof info.som_temp_c === 'number' ? info.som_temp_c.toFixed(1) : '',
					healthInfo12vW: typeof info['12v_w'] === 'number' ? info['12v_w'].toFixed(1) : '',
				})
			}
		} else if (capabilities.healthSource === 'sysMonit') {
			const healthResponse = await this.connection.getSystemMonitor('')
			if (healthResponse.status === 'success' && healthResponse.response) {
				const info = healthResponse.response
				const v0Som = info['pm8994_tz_temp(C)']
				this.STATE.health_info = safeJsonString(info)
				this.setVariableValues({
					healthInfoSomTemp: typeof v0Som === 'number' ? v0Som.toFixed(1) : '',
				})
			}
		}

		if (capabilities.platformSource === 'platformApi') {
			const [platformResponse, networkResponse] = await Promise.all([
				this.connection.getSystem('/platform'),
				this.connection.getSystem('/network-interfaces'),
			])

			if (platformResponse.status === 'success' && platformResponse.response) {
				const info = platformResponse.response
				this.STATE.platform_info = safeJsonString(info)
				this.STATE.serial_number = info.serial_number || ''
				this.STATE.mac_address = info.mac_address || this.STATE.mac_address || ''
				this.STATE.device_name = info.device_name || ''
			}

			if (networkResponse.status === 'success' && networkResponse.response) {
				const info = networkResponse.response
				this.STATE.ip_info = safeJsonString(info)
				const eth0 = (info.interfaces || []).find((iface) => iface.name === 'eth0')
				if (eth0?.mac_address) {
					this.STATE.mac_address = eth0.mac_address
				}
			}
		} else if (capabilities.platformSource === 'legacySystem') {
			const platformResponse = await this.connection.get('/system')
			if (platformResponse.status === 'success' && platformResponse.response) {
				const info = platformResponse.response
				this.STATE.platform_info = safeJsonString(info)
				this.STATE.device_name = info.device_name || ''
				this.STATE.mac_address = info.mac_address || ''
			}
		}
	},

	async getInputChannelByHardware(hwChannel) {
		const detailResult = await this.refreshInputs()
		if (detailResult.status !== 'success') {
			return { id: null, config: null }
		}

		for (const detail of detailResult.response || []) {
			if (detail?.input_type?.hardware?.hw_channel === hwChannel) {
				return {
					id: detail.in_channel_id,
					config: detail,
				}
			}
		}

		return { id: null, config: null }
	},

	async updateInputChannelByHardware(hwChannel, mutator) {
		const { id, config } = await this.getInputChannelByHardware(hwChannel)
		if (!id || !config) {
			return {
				status: 'failed',
				response: `Input channel for hardware ${hwChannel} not found`,
			}
		}

		const nextConfig = structuredClone(config)
		await mutator(nextConfig)
		const result = await this.connection.put(`/in_channels/${id}`, nextConfig)

		if (result.status === 'success') {
			this.STATE[`in_channel_${hwChannel}_video_input`] = this.formatInputTypeLabel(nextConfig?.video_input?.value)
		}

		return result
	},

	async updateOutStream(streamId, mutator) {
		const detailResult = await this.connection.get(`/out_streams/${streamId}`)
		if (detailResult.status !== 'success' || !detailResult.response) {
			return {
				status: 'failed',
				response: `Failed to load output stream ${streamId}`,
			}
		}

		const nextConfig = structuredClone(detailResult.response)
		await mutator(nextConfig)
		if (nextConfig.__skip) {
			return { status: 'success', response: null }
		}
		return this.connection.put(`/out_streams/${streamId}`, nextConfig)
	},

	async updateVideoEncoder(encoderId, mutator) {
		const detailResult = await this.connection.get(`/encoders/vid_encoders/${encoderId}`)
		if (detailResult.status !== 'success' || !detailResult.response) {
			return {
				status: 'failed',
				response: `Failed to load video encoder ${encoderId}`,
			}
		}

		const nextConfig = structuredClone(detailResult.response)
		await mutator(nextConfig)
		if (nextConfig.__skip) {
			return {
				status: 'failed',
				response: nextConfig.__skipReason || `Skipped update for video encoder ${encoderId}`,
			}
		}

		return this.connection.put(`/encoders/vid_encoders/${encoderId}`, nextConfig)
	},

	async updateAudioEncoder(encoderId, mutator) {
		const detailResult = await this.connection.get(`/encoders/aud_encoders/${encoderId}`)
		if (detailResult.status !== 'success' || !detailResult.response) {
			return {
				status: 'failed',
				response: `Failed to load audio encoder ${encoderId}`,
			}
		}

		const nextConfig = structuredClone(detailResult.response)
		await mutator(nextConfig)
		if (nextConfig.__skip) {
			return {
				status: 'failed',
				response: nextConfig.__skipReason || `Skipped update for audio encoder ${encoderId}`,
			}
		}

		return this.connection.put(`/encoders/aud_encoders/${encoderId}`, nextConfig)
	},

	async refreshDefinitions() {
		const signature = JSON.stringify({
			streams: this.getOutStreamChoices(),
			inputs: this.getInputChoices(),
			videoEncoders: this.getVideoEncoderChoices(),
			audioEncoders: this.getAudioEncoderChoices(),
			model: this.config?.model,
		})

		if (this._definitionSignature !== signature) {
			this._definitionSignature = signature
			this.updateActions()
			this.updateFeedbacks()

			const presetDefinitions = this.presets()
			if (presetDefinitions && typeof presetDefinitions === 'object') {
				this.setPresetDefinitions(presetDefinitions)
			}
		}
	},

	async refreshAll() {
		const [inputsResult, encodersResult, outStreamsResult] = await Promise.all([
			this.refreshInputs(),
			this.refreshEncoders(),
			this.refreshOutStreams(),
		])

		return {
			inputsResult,
			encodersResult,
			outStreamsResult,
		}
	},
}
