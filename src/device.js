const crypto = require('crypto')
const { isDeepStrictEqual } = require('util')
const { INPUT_TYPE_LABELS, MODEL_CAPABILITIES, DEFAULT_MODEL, UPDATE_SKIPPED } = require('./constants')
const { cropToPng64, normalizeMeterLevel, renderContained, renderMosaic } = require('./image')

const NOT_CONNECTED = { status: 'failed', response: 'Not connected' }

function safeJsonString(value) {
	if (value === undefined) return ''

	try {
		return JSON.stringify(value)
	} catch {
		return String(value)
	}
}

function formatFixed(value) {
	return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(1) : ''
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

/** Fetch each id's detail in parallel, dropping ids whose detail request failed. */
async function fetchDetails(api, ids, endpoint, mapDetail = (detail) => detail) {
	const details = await Promise.all(
		ids.map(async (id) => {
			const detail = await api.get(endpoint(id))
			return detail.status === 'success' && detail.response ? mapDetail(detail.response, id) : null
		}),
	)
	return details.filter(Boolean)
}

const ENCODER_GROUPS = [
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
			codec: codecName(detail?.codec),
			in_channel_id: detail?.in_channel_id,
		}),
	},
]

/** Data encoder codecs come as 'scte35' in lists but { value: 'scte35', ... } in detail documents. */
function codecName(codec) {
	return typeof codec === 'object' && codec !== null ? codec.value : codec
}

function describeScte35Encoders(encoders) {
	return encoders.map((encoder) => `${encoder.data_encoder_id} on input ${encoder.in_channel_id}`).join(', ')
}

function choicesFrom(items, idKey, fallbackLabel) {
	return (items || []).map((item) => ({
		id: String(item[idKey]),
		label: item.name ? `${item.name} (${item[idKey]})` : `${fallbackLabel} ${item[idKey]}`,
	}))
}

module.exports = {
	/** The live connection, or a stand-in that fails every call while disconnected. */
	api() {
		return (
			this.connection ?? {
				get: async () => NOT_CONNECTED,
				getSystem: async () => NOT_CONNECTED,
				getLive: async () => NOT_CONNECTED,
				getLiveBinary: async () => NOT_CONNECTED,
				getSystemMonitor: async () => NOT_CONNECTED,
				getCgi: async () => NOT_CONNECTED,
				put: async () => NOT_CONNECTED,
				post: async () => NOT_CONNECTED,
				delete: async () => NOT_CONNECTED,
			}
		)
	},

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
		return choicesFrom(this.STATE.vid_encoder_info, 'vid_encoder_id', 'Video Encoder')
	},

	getAudioEncoderChoices() {
		return choicesFrom(this.STATE.aud_encoder_info, 'aud_encoder_id', 'Audio Encoder')
	},

	getScte35EncoderChoices() {
		return (this.STATE.data_encoder_info || [])
			.filter((encoder) => encoder.codec === 'scte35')
			.map((encoder) => ({
				id: String(encoder.data_encoder_id),
				label: `${encoder.name || 'SCTE-35'} (${encoder.data_encoder_id}) - input ${encoder.in_channel_id}`,
			}))
	},

	/**
	 * Hardware inputs that have live thumbnail/audio files, each with the file-name
	 * suffixes to try in order: '' (single-input devices: CurrentThumb.jpg) or the
	 * in_channel_id (multi-input Max: CurrentThumb32.jpg).
	 *
	 * The naming is detected from the device rather than trusted to the model
	 * setting: more than one discovered input means per-input files, and a 404 on
	 * the preferred name falls back to the other. The name that works is
	 * remembered per input.
	 */
	getLiveInputs() {
		const capabilities = this.getModelCapabilities(this.config?.model)
		const multiInput = capabilities.perInputLiveFiles || (this.STATE.in_channel_ids?.length ?? 0) > 1
		const hwChannels = new Set([0, 1, ...Object.keys(capabilities.inputTypesByHardware || {}).map(Number)])
		const discovered = [...hwChannels]
			.map((hw) => ({ hw, id: this.STATE[`in_channel_${hw}_ID`] }))
			.filter(({ id }) => id !== undefined && id !== null)

		if (discovered.length === 0) {
			// Before discovery only the single-input name can be guessed.
			return multiInput ? [] : [{ hw: 0, suffixes: [''] }]
		}

		return discovered.map(({ hw, id }) => {
			const learned = this._liveNaming.get(hw)
			if (learned === 'plain') return { hw, suffixes: [''] }
			if (learned === 'perInput') return { hw, suffixes: [String(id)] }
			// Only one input can own the un-suffixed file, so other inputs never fall back to it.
			if (hw !== 0) return { hw, suffixes: [String(id)] }
			return { hw, suffixes: multiInput ? [String(id), ''] : ['', String(id)] }
		})
	},

	/** GET `makePath(suffix)` for each candidate suffix until one answers; remember which worked. */
	async fetchLiveFile(hw, suffixes, makePath, binary) {
		const api = this.api()
		let result = NOT_CONNECTED
		for (const suffix of suffixes) {
			const path = makePath(suffix)
			result = binary ? await api.getLiveBinary(path) : await api.getLive(path)
			if (result.status === 'success' && result.response) {
				if (suffixes.length > 1) {
					this._liveNaming.set(hw, suffix === '' ? 'plain' : 'perInput')
					this.log('debug', `live: input ${hw} uses ${path}`)
				}
				return result
			}
			// Only a missing file means "wrong name"; anything else (timeout, 500) is reported as is.
			if (!/\b404\b/.test(String(result.response))) return result
		}
		return result
	},

	async refreshAudioLevels() {
		const results = await Promise.all(
			this.getLiveInputs().map(async ({ hw, suffixes }) => {
				const result = await this.fetchLiveFile(hw, suffixes, (suffix) => `/audio_levels${suffix}.json`, false)
				if (result.status !== 'success' || !Array.isArray(result.response?.audio_levels)) {
					return { status: 'failed', response: result.response }
				}
				this.applyAudioLevels(hw, result.response.audio_levels)
				return { status: 'success', response: result.response.audio_levels }
			}),
		)

		return results.find((result) => result.status === 'success') ?? results[0] ?? NOT_CONNECTED
	},

	/** Store one input's levels; hardware input 0 also feeds the original un-prefixed variables. */
	applyAudioLevels(hw, levels) {
		const summary = levels
			.slice(0, 2)
			.map((level) => `CH${level.channel_num}: ${formatFixed(level.max_hold_db_200ms)} dB`)
			.join(' | ')
		const prefixes = hw === 0 ? ['', `in_channel_${hw}_`] : [`in_channel_${hw}_`]

		for (const prefix of prefixes) {
			this.STATE[`${prefix}audio_levels`] = safeJsonString(levels)
			this.STATE[`${prefix}audio_level_summary`] = summary
			for (const level of levels) {
				const channel = level.channel_num
				this.STATE[`${prefix}audio_level_ch${channel}_db_200ms`] = formatFixed(level.max_hold_db_200ms)
				this.STATE[`${prefix}audio_level_ch${channel}_db_5s`] = formatFixed(level.max_hold_db_5s)
			}
		}
	},

	/** Read one input's audio level variable (hw 0 uses the original un-prefixed ids). */
	getAudioLevel(hw, channel, window) {
		const prefix = Number(hw) === 0 ? '' : `in_channel_${Number(hw)}_`
		return this.STATE[`${prefix}audio_level_ch${channel}_db_${window}`]
	},

	resetThumbnailCache() {
		this._thumbnails = new Map()
		this._thumbnailRenderCache = new Map()
		this._liveNaming = new Map()
	},

	/** Download every input's thumbnail. `response.changed` reports whether any image differs. */
	async refreshThumbnail() {
		const inputs = this.getLiveInputs()
		const results = await Promise.all(
			inputs.map(async ({ hw, suffixes }) => {
				const result = await this.fetchLiveFile(hw, suffixes, (suffix) => `/CurrentThumb${suffix}.jpg`, true)
				if (result.status !== 'success' || !result.response) return { ...result, status: 'failed' }

				const buffer = Buffer.isBuffer(result.response) ? result.response : Buffer.from(result.response)
				const etag = crypto.createHash('sha1').update(buffer).digest('base64')
				const changed = this._thumbnails.get(hw)?.etag !== etag
				if (changed) this._thumbnails.set(hw, { buffer, etag })
				return { status: 'success', changed }
			}),
		)

		const succeeded = results.filter((result) => result.status === 'success')
		if (succeeded.length === 0) {
			return results[0] ?? { status: 'failed', response: 'No inputs with a thumbnail' }
		}

		const changed = succeeded.some((result) => result.changed)
		if (changed) this._thumbnailRenderCache.clear()

		return { status: 'success', response: { changed, inputs: succeeded.length } }
	},

	/**
	 * Memoise a render for the current thumbnail revision. Concurrent callers for
	 * the same key share one render; a failed render is not cached.
	 */
	_cachedRender(key, revision, render) {
		const cache = this._thumbnailRenderCache
		const cached = cache.get(key)
		if (cached?.revision === revision) return cached.promise

		const promise = render().catch((error) => {
			if (cache.get(key)?.promise === promise) cache.delete(key)
			this.log('warn', `thumbnail: render failed: ${error?.message || error}`)
			return null
		})
		cache.set(key, { revision, promise })
		return promise
	},

	getThumbnailPng64(width, height, hw = 0) {
		const source = this._thumbnails.get(Number(hw) || 0)
		if (!source || !width || !height) return Promise.resolve(null)

		return this._cachedRender(`in${hw}:${width}x${height}`, source.etag, () =>
			renderContained(source.buffer, width, height),
		)
	},

	getThumbnailTilePng64(width, height, row, col, totalRows = 3, totalCols = 4, hw = 0) {
		const input = Number(hw) || 0
		const source = this._thumbnails.get(input)
		if (!source || !width || !height) return Promise.resolve(null)

		const safeRow = Math.max(0, Math.min(totalRows - 1, Number(row) || 0))
		const safeCol = Math.max(0, Math.min(totalCols - 1, Number(col) || 0))
		const left = this.getAudioLevel(input, 1, '200ms')
		const right = this.getAudioLevel(input, 2, '200ms')
		const revision = `${source.etag}:${left ?? ''}:${right ?? ''}`
		const mosaicKey = `in${input}:mosaic:${width}x${height}:${totalRows}x${totalCols}`

		// All tiles share one mosaic render per revision instead of each decoding the JPEG.
		const mosaic = this._cachedRender(mosaicKey, revision, () =>
			renderMosaic(
				source.buffer,
				width * totalCols,
				height * totalRows,
				normalizeMeterLevel(left),
				normalizeMeterLevel(right),
			),
		)

		return this._cachedRender(`${mosaicKey}:tile:${safeRow}:${safeCol}`, revision, async () => {
			const image = await mosaic
			return image ? cropToPng64(image, safeCol * width, safeRow * height, width, height) : null
		})
	},

	async refreshOutStreams() {
		const api = this.api()
		const listResult = await api.get('/out_streams')
		if (listResult.status !== 'success') {
			return listResult
		}

		const outStreamIds = (listResult.response?.out_streams || []).map((stream) => stream.out_stream_id)
		this.STATE.out_stream_ids = outStreamIds
		this.STATE.out_streams_info = await fetchDetails(
			api,
			outStreamIds,
			(id) => `/out_streams/${id}`,
			normalizeStreamInfo,
		)

		return { status: 'success', response: this.STATE.out_streams_info }
	},

	async refreshInputs() {
		const api = this.api()
		const listResult = await api.get('/in_channels')
		if (listResult.status !== 'success') {
			return listResult
		}

		const channelIds = (listResult.response?.in_channels || []).map((channel) => channel.in_channel_id)
		const details = await fetchDetails(api, channelIds, (id) => `/in_channels/${id}`)

		this.STATE.in_channel_ids = channelIds

		for (const detail of details) {
			const hwChannel = detail?.input_type?.hardware?.hw_channel
			if (hwChannel === undefined) continue

			const detectedFormat = detail?.video_input?.detected_format?.value || 'FORMAT_UNDEFINED'
			this.STATE[`in_channel_${hwChannel}_info`] = detail
			this.STATE[`in_channel_${hwChannel}_video_input`] = this.formatInputTypeLabel(detail?.video_input?.value)
			this.STATE[`in_channel_${hwChannel}_detected_format`] = detectedFormat
			this.STATE[`in_channel_${hwChannel}_detected`] = detectedFormat !== 'FORMAT_UNDEFINED'
			this.STATE[`in_channel_${hwChannel}_ID`] = detail?.in_channel_id
		}

		return { status: 'success', response: details }
	},

	async refreshEncoders() {
		const api = this.api()
		const listResult = await api.get('/encoders')
		if (listResult.status !== 'success') {
			return listResult
		}

		await Promise.all(
			ENCODER_GROUPS.map(async (group) => {
				const ids = (listResult.response?.[group.listKey] || []).map((entry) => entry[group.idKey])
				const details = await fetchDetails(api, ids, group.endpoint, group.mapDetail)
				this.STATE[group.stateIdsKey] = ids
				this.STATE[group.stateInfoKey] = details
			}),
		)

		return { status: 'success' }
	},

	async refreshSystemInfo() {
		const api = this.api()
		const capabilities = this.getModelCapabilities(this.config?.model)

		const healthRequest =
			capabilities.healthSource === 'systemApi'
				? api.getSystem('/health')
				: capabilities.healthSource === 'sysMonit'
					? api.getSystemMonitor('')
					: undefined

		const platformRequests =
			capabilities.platformSource === 'platformApi'
				? [api.getSystem('/platform'), api.getSystem('/network-interfaces')]
				: capabilities.platformSource === 'legacySystem'
					? [api.get('/system')]
					: []

		const [healthResponse, platformResponse, networkResponse] = await Promise.all([healthRequest, ...platformRequests])

		if (healthResponse?.status === 'success' && healthResponse.response) {
			const info = healthResponse.response
			this.STATE.health_info = safeJsonString(info)
			if (capabilities.healthSource === 'systemApi') {
				this.STATE.healthInfoSomTemp = formatFixed(info.som_temp_c)
				this.STATE.healthInfo12vW = formatFixed(info['12v_w'])
			} else {
				this.STATE.healthInfoSomTemp = formatFixed(info['pm8994_tz_temp(C)'])
			}
		}

		if (platformResponse?.status === 'success' && platformResponse.response) {
			const info = platformResponse.response
			this.STATE.platform_info = safeJsonString(info)
			this.STATE.device_name = info.device_name || ''
			if (capabilities.platformSource === 'platformApi') {
				this.STATE.serial_number = info.serial_number || ''
				this.STATE.mac_address = info.mac_address || this.STATE.mac_address || ''
			} else {
				this.STATE.mac_address = info.mac_address || ''
			}
		}

		if (networkResponse?.status === 'success' && networkResponse.response) {
			const info = networkResponse.response
			this.STATE.ip_info = safeJsonString(info)
			const eth0 = (info.interfaces || []).find((iface) => iface.name === 'eth0')
			if (eth0?.mac_address) {
				this.STATE.mac_address = eth0.mac_address
			}
		}
	},

	async getInputChannelByHardware(hwChannel) {
		const detailResult = await this.refreshInputs()
		if (detailResult.status !== 'success') {
			return { id: null, config: null }
		}

		const detail = (detailResult.response || []).find((entry) => entry?.input_type?.hardware?.hw_channel === hwChannel)
		return detail ? { id: detail.in_channel_id, config: detail } : { id: null, config: null }
	},

	/**
	 * GET a full resource document, let `mutator` edit a deep copy, then PUT the
	 * whole document back. The mutator may return:
	 *  - undefined: PUT the edited copy
	 *  - UPDATE_SKIPPED: nothing to do, report success without writing
	 *  (an edit that leaves the document unchanged is also not written)
	 *  - a string: abort with that failure reason without writing
	 */
	async updateResource(path, label, mutator, current) {
		const api = this.api()
		let config = current
		if (!config) {
			const detailResult = await api.get(path)
			if (detailResult.status !== 'success' || !detailResult.response) {
				return { status: 'failed', response: `Failed to load ${label}: ${detailResult.response}` }
			}
			config = detailResult.response
		}

		const nextConfig = structuredClone(config)
		const outcome = await mutator(nextConfig)
		if (outcome === UPDATE_SKIPPED) {
			return { status: 'success', response: null, skipped: true }
		}
		if (typeof outcome === 'string') {
			return { status: 'failed', response: outcome }
		}
		// Re-sending an unchanged document can make the device restart a running output.
		if (isDeepStrictEqual(config, nextConfig)) {
			return { status: 'success', response: null, skipped: true }
		}

		const result = await api.put(path, nextConfig)
		return result.status === 'success' ? { ...result, config: nextConfig } : result
	},

	async updateInputChannelByHardware(hwChannel, mutator) {
		const { id, config } = await this.getInputChannelByHardware(hwChannel)
		if (id === null || id === undefined || !config) {
			return { status: 'failed', response: `Input channel for hardware ${hwChannel} not found` }
		}

		const result = await this.updateResource(`/in_channels/${id}`, `input channel ${id}`, mutator, config)
		if (result.status === 'success' && result.config) {
			this.STATE[`in_channel_${hwChannel}_video_input`] = this.formatInputTypeLabel(result.config?.video_input?.value)
		}

		return result
	},

	updateOutStream(streamId, mutator) {
		return this.updateResource(`/out_streams/${streamId}`, `output stream ${streamId}`, mutator)
	},

	updateVideoEncoder(encoderId, mutator) {
		return this.updateResource(`/encoders/vid_encoders/${encoderId}`, `video encoder ${encoderId}`, mutator)
	},

	updateAudioEncoder(encoderId, mutator) {
		return this.updateResource(`/encoders/aud_encoders/${encoderId}`, `audio encoder ${encoderId}`, mutator)
	},

	/**
	 * Choose the SCTE-35 data encoder for a command: the one explicitly selected,
	 * else the one attached to `inChannelId`, else the only one on the device.
	 */
	async findScte35EncoderId(inChannelId, encoderId = 'auto') {
		const api = this.api()
		const listResult = await api.get('/encoders/data_encoders')
		if (listResult.status !== 'success') {
			return { status: 'failed', response: `Failed to list data encoders: ${listResult.response}` }
		}

		const listed = (listResult.response?.data_encoders || []).filter((encoder) => {
			const codec = codecName(encoder.codec)
			return codec === undefined || codec === 'scte35'
		})
		const listedCodec = new Map(listed.map((encoder) => [encoder.data_encoder_id, codecName(encoder.codec)]))
		const details = await fetchDetails(
			api,
			[...listedCodec.keys()],
			(id) => `/encoders/data_encoders/${id}`,
			(detail, id) => ({
				data_encoder_id: detail.data_encoder_id ?? id,
				in_channel_id: detail.in_channel_id,
				codec: codecName(detail.codec) ?? listedCodec.get(id),
			}),
		)
		const encoders = details.filter((detail) => detail.codec === 'scte35')
		const found = (encoder) => ({ status: 'success', response: encoder.data_encoder_id })
		const fail = (message) => ({ status: 'failed', response: message })

		if (encoders.length === 0) {
			return fail('This device has no SCTE-35 data encoder. Add one in the LiveEdge web UI (Encoders > Data).')
		}

		if (encoderId !== undefined && encoderId !== null && encoderId !== '' && encoderId !== 'auto') {
			const selected = encoders.find((encoder) => String(encoder.data_encoder_id) === String(encoderId))
			return selected
				? found(selected)
				: fail(`SCTE-35 encoder ${encoderId} not found (available: ${describeScte35Encoders(encoders)})`)
		}

		const hasInput = inChannelId !== undefined && inChannelId !== null && String(inChannelId).trim() !== ''
		if (hasInput) {
			const match = encoders.find((encoder) => Number(encoder.in_channel_id) === Number(inChannelId))
			return match
				? found(match)
				: fail(`No SCTE-35 encoder on input ${inChannelId} (available: ${describeScte35Encoders(encoders)})`)
		}

		return encoders.length === 1
			? found(encoders[0])
			: fail(`Select an input or SCTE-35 encoder (available: ${describeScte35Encoders(encoders)})`)
	},

	/** Regenerate actions, feedbacks and presets when discovered resources change. */
	refreshDefinitions() {
		const signature = JSON.stringify({
			streams: this.getOutStreamChoices(),
			inputs: this.getInputChoices(),
			videoEncoders: this.getVideoEncoderChoices(),
			audioEncoders: this.getAudioEncoderChoices(),
			scte35Encoders: this.getScte35EncoderChoices(),
			model: this.config?.model,
		})

		if (this._definitionSignature === signature) return

		this._definitionSignature = signature
		this.updateActions()
		this.updateFeedbacks()
		this.setPresetDefinitions(this.presets())
	},

	async refreshAll() {
		const [inputsResult, encodersResult, outStreamsResult] = await Promise.all([
			this.refreshInputs(),
			this.refreshEncoders(),
			this.refreshOutStreams(),
		])

		return { inputsResult, encodersResult, outStreamsResult }
	},
}
