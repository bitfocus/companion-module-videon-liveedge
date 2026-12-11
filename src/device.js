const crypto = require('crypto')
const { isDeepStrictEqual } = require('util')
const { INPUT_TYPE_LABELS, MODEL_CAPABILITIES, DEFAULT_MODEL, UPDATE_SKIPPED } = require('./constants')
const { cropMosaicTileToPng64, drawBadge, normalizeMeterLevel, renderContained, renderMosaic } = require('./image')
const ICONS = require('./icons')

const NOT_CONNECTED = { status: 'failed', response: 'Not connected' }
/** Shown instead of the live thumbnail (and across the Mosaic) while an input has no signal. */
const isImage = (buffer) =>
	buffer.length > 3 &&
	((buffer[0] === 0xff && buffer[1] === 0xd8) || (buffer[0] === 0x89 && buffer.toString('latin1', 1, 4) === 'PNG'))
const NO_INPUT_SOURCE = { buffer: Buffer.from(ICONS.no_input_card.split(',')[1], 'base64'), etag: 'no-input' }
/** Icons with an ID drawn in, keyed by icon and ID. The same pair always draws the same image. */
const badgedIcons = new Map()
/** How often to look again for Videon Supervisor on a device that didn't have it (e.g. after a firmware update). */
const SUPERVISOR_RECHECK_MS = 10 * 60 * 1000
/** Failed Supervisor checks in a row before a device that had Supervisor is treated as not having it. */
const SUPERVISOR_FAILURE_LIMIT = 3
/** Per-input state keys (`in_channel_<hw>_<suffix>`) set from an input's detail. */
const INPUT_STATE_SUFFIXES = [
	'info',
	'video_input',
	'video_input_setting',
	'detected_format',
	'format',
	'detected',
	'ID',
	'sources',
	'active_source',
]

/** The connector an input's status says it is using (VIDEO_IN_SDI -> input_sdi). */
function activeSourceFromStatus(status) {
	const type = String(status?.video?.input_type || '').toUpperCase()
	if (type.includes('HDMI')) return 'input_hdmi'
	if (type.includes('SDI')) return 'input_sdi'
	if (type.includes('TPG') || type.includes('PATTERN')) return 'input_tpg'
	return null
}

function safeJsonString(value) {
	if (value === undefined) return ''

	try {
		return JSON.stringify(value)
	} catch {
		return String(value)
	}
}

/** Device names on monitor keys are cut to what fits on one line. */
const DEVICE_NAME_SHORT_LENGTH = 15

/** 'degraded' -> 'Degraded', 'ok' -> 'OK'. */
function capitalizeStatus(status) {
	const text = String(status || '')
	if (/^ok$/i.test(text)) return 'OK'
	return text.charAt(0).toUpperCase() + text.slice(1)
}

/** 'FORMAT_1080p60' -> '1080p60'; no format -> 'No Signal'. */
function shortFormat(format) {
	const value = String(format || '').trim()
	return !value || value === 'FORMAT_UNDEFINED' ? 'No Signal' : value.replace(/^FORMAT_/, '')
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
			codec: codecName(detail?.codec),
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

function isBlankId(id) {
	return id === undefined || id === null || String(id).trim() === ''
}

/** Without an id the request would hit the list endpoint and fail with a confusing message. */
const NOTHING_SELECTED = (what) => ({
	status: 'failed',
	response: `no ${what} selected (the device may have none configured)`,
})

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
				getSupervisor: async () => NOT_CONNECTED,
				postSupervisor: async () => NOT_CONNECTED,
				getSupervisorHardware: async () => NOT_CONNECTED,
				put: async () => NOT_CONNECTED,
				post: async () => NOT_CONNECTED,
				delete: async () => NOT_CONNECTED,
			}
		)
	},

	getModelCapabilities(model = DEFAULT_MODEL) {
		return MODEL_CAPABILITIES[model] || MODEL_CAPABILITIES[DEFAULT_MODEL]
	},

	/**
	 * Hardware inputs to offer actions and presets for: the ones the device reports, or
	 * the Model's inputs until the device has been read.
	 */
	getInputHardwareChannels() {
		const discovered = this.STATE.in_channel_hw
		if (Array.isArray(discovered) && discovered.length > 0) return discovered

		const capabilities = this.getModelCapabilities(this.config?.model)
		return Object.keys(capabilities.inputTypesByHardware || {}).map(Number)
	},

	/** Sources an input supports: as reported by the device, else (older firmware) from the Model. */
	getInputTypeChoices(hwChannel) {
		const reported = this.STATE[`in_channel_${hwChannel}_sources`]
		const discovered = this.STATE.in_channel_hw
		let supportedTypes
		if (Array.isArray(reported) && reported.length > 0) {
			supportedTypes = reported
		} else if (Array.isArray(discovered) && discovered.length > 0 && !discovered.includes(hwChannel)) {
			supportedTypes = [] // the device has no such input
		} else {
			supportedTypes = this.getModelCapabilities(this.config?.model).inputTypesByHardware?.[hwChannel] || []
		}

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
		/** Inputs currently showing the No Input card. */
		this._noInputShown = new Set()
	},

	/** Download every input's thumbnail. `response.changed` reports whether any image differs. */
	async refreshThumbnail() {
		const inputs = this.getLiveInputs()
		const results = await Promise.all(
			inputs.map(async ({ hw, suffixes }) => {
				// No signal: the device keeps serving its last frame, so drop it and show the No Input card.
				if (!this.inputHasSignal(hw)) {
					const changed = !this._noInputShown.has(hw)
					this._thumbnails.delete(hw)
					this._noInputShown.add(hw)
					return { status: 'success', changed }
				}
				// Back from No Input: show the new frame even if the device's file is unchanged.
				const wasNoInput = this._noInputShown.delete(hw)

				const result = await this.fetchLiveFile(hw, suffixes, (suffix) => `/CurrentThumb${suffix}.jpg`, true)
				if (result.status !== 'success' || !result.response) return { ...result, status: 'failed' }

				const buffer = Buffer.isBuffer(result.response) ? result.response : Buffer.from(result.response)
				// Anything but a JPEG or PNG (an empty or error body) would fail every render, so keep the last good image.
				if (!isImage(buffer)) return { status: 'failed', response: 'Thumbnail is not an image' }
				const etag = crypto.createHash('sha1').update(buffer).digest('base64')
				const changed = wasNoInput || this._thumbnails.get(hw)?.etag !== etag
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

	/** False only once the device has reported the input with no detected format. */
	inputHasSignal(hw) {
		return this.STATE[`in_channel_${Number(hw) || 0}_detected`] !== false
	},

	/** The image to show for an input: the No Input card while it has no signal, else its last thumbnail. */
	thumbnailSource(hw) {
		const input = Number(hw) || 0
		return this.inputHasSignal(input) ? this._thumbnails.get(input) : NO_INPUT_SOURCE
	},

	getThumbnailPng64(width, height, hw = 0) {
		const source = this.thumbnailSource(hw)
		if (!source || !width || !height) return Promise.resolve(null)

		return this._cachedRender(`in${hw}:${width}x${height}`, source.etag, () =>
			renderContained(source.buffer, width, height),
		)
	},

	getThumbnailTilePng64(width, height, row, col, totalRows = 3, totalCols = 4, hw = 0) {
		const input = Number(hw) || 0
		const source = this.thumbnailSource(input)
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
			return image
				? cropMosaicTileToPng64(
						image,
						safeCol * width,
						safeRow * height,
						width,
						height,
						safeRow,
						safeCol,
						totalRows,
						totalCols,
					)
				: null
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
		// On Auto, the status says which connector the device picked.
		const autoPicks = new Map(
			await Promise.all(
				details
					.filter((detail) => detail?.video_input?.value === 'input_auto')
					.map(async (detail) => {
						const status = await api.get(`/in_channels/${detail.in_channel_id}/status`)
						return [detail.in_channel_id, status.status === 'success' ? activeSourceFromStatus(status.response) : null]
					}),
			),
		)

		this.STATE.in_channel_ids = channelIds
		const hwChannels = []

		for (const detail of details) {
			const hwChannel = detail?.input_type?.hardware?.hw_channel
			if (hwChannel === undefined) continue
			hwChannels.push(hwChannel)

			const detectedFormat = detail?.video_input?.detected_format?.value || 'FORMAT_UNDEFINED'
			this.STATE[`in_channel_${hwChannel}_info`] = detail
			const setting = detail?.video_input?.value
			// The connector in use: what Auto picked, or the chosen source.
			const activeSource = (setting === 'input_auto' && autoPicks.get(detail.in_channel_id)) || setting
			this.STATE[`in_channel_${hwChannel}_active_source`] = activeSource
			this.STATE[`in_channel_${hwChannel}_video_input`] = this.formatInputTypeLabel(activeSource)
			this.STATE[`in_channel_${hwChannel}_video_input_setting`] = this.formatInputTypeLabel(setting)
			this.STATE[`in_channel_${hwChannel}_detected_format`] = detectedFormat
			this.STATE[`in_channel_${hwChannel}_format`] = shortFormat(detectedFormat)
			this.STATE[`in_channel_${hwChannel}_detected`] = detectedFormat !== 'FORMAT_UNDEFINED'
			this.STATE[`in_channel_${hwChannel}_ID`] = detail?.in_channel_id
			const sources = detail?.video_input?.possible_values
			if (Array.isArray(sources)) this.STATE[`in_channel_${hwChannel}_sources`] = sources
		}

		if (details.length === channelIds.length) {
			// Forget inputs the device no longer reports, so they stop getting thumbnails, presets and stale values.
			for (const hw of this.STATE.in_channel_hw || []) {
				if (hwChannels.includes(hw)) continue
				for (const suffix of INPUT_STATE_SUFFIXES) delete this.STATE[`in_channel_${hw}_${suffix}`]
				this._thumbnails.delete(hw)
				this._noInputShown.delete(hw)
				this._liveNaming.delete(hw)
			}
			this.STATE.in_channel_hw = hwChannels.sort((a, b) => a - b)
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

	/** True once the device has answered on the Videon Supervisor API (newer firmware). */
	hasSupervisor() {
		return this._supervisor === true
	},

	/**
	 * System info from Videon Supervisor: identity, versions, health and temperatures.
	 * Returns false when the device has no Supervisor (older firmware), so the caller
	 * can use the legacy endpoints instead.
	 */
	async refreshSupervisorInfo(api) {
		const now = Date.now()
		if (this._supervisor === false && now - (this._supervisorCheckedAt || 0) < SUPERVISOR_RECHECK_MS) return false

		const info = await api.getSupervisor('/platform/info')
		this._supervisorCheckedAt = now
		if (info.status !== 'success' || !info.response?.data?.platform_info) {
			// A device that has answered keeps Supervisor through brief outages (a reboot, a slow
			// reply); only "not found" or several failures in a row mean it is really gone.
			this._supervisorFailures = (this._supervisorFailures || 0) + 1
			const gone = /\b404\b/.test(String(info.response)) || this._supervisorFailures >= SUPERVISOR_FAILURE_LIMIT
			if (this._supervisor === true && !gone) return true
			if (/\b401\b|\b403\b/.test(String(info.response)) && !this._supervisorAuthWarned) {
				this._supervisorAuthWarned = true
				this.log(
					'warn',
					'Videon Supervisor needs an access token: set Supervisor Access Token in the connection settings.',
				)
			}
			this._supervisor = false
			return false
		}

		if (this._supervisor !== true) this.log('info', 'Using Videon Supervisor for system info and control')
		this._supervisor = true
		this._supervisorFailures = 0
		const platform = info.response.data.platform_info
		const identity = platform.identity || {}
		const isMax = /max/i.test(identity.device_type || '')

		const [instrumentation, health, applications, hardware] = await Promise.all([
			api.getSupervisor('/host/instrumentation'),
			api.getSupervisor('/health'),
			api.getSupervisor('/applications'),
			isMax ? api.getSupervisorHardware('/health') : undefined,
		])

		this.STATE.platform_info = safeJsonString(platform)
		this.STATE.device_name = identity.device_name || ''
		this.STATE.serial_number = identity.serial_number || ''
		this.STATE.mac_address = identity.mac_address || ''
		this.STATE.device_type = identity.device_type || ''
		this.STATE.firmware_version = platform.versions?.daemon_version || ''
		this.STATE.system_version = platform.versions?.system_version_label || platform.versions?.system_version || ''
		if (platform.network) this.STATE.ip_info = safeJsonString(platform.network)

		const readings = instrumentation?.response?.data?.snapshot?.readings || []
		const reading = (id) => readings.find((entry) => entry.id === id)?.value
		const temperatures = Object.fromEntries(
			readings.filter((entry) => entry.kind === 'temperature').map((entry) => [entry.label, entry.value]),
		)
		this.STATE.cpu_temperature = formatFixed(reading('cpu.total.temperature'))
		this.STATE.cpu_percent = formatFixed(reading('cpu.total.utilization'))

		const status = health?.response?.data || {}
		this.STATE.health_status = capitalizeStatus(status.status)
		this.STATE.health_warnings = (status.warnings || []).join(', ')

		// Max hardware health has the SoC temperature and 12 V power; a Node reports its CPU package.
		const hw = hardware?.status === 'success' && typeof hardware.response === 'object' ? hardware.response : {}
		this.STATE.healthInfoSomTemp = formatFixed(hw.som_temp_c ?? reading('cpu.total.temperature'))
		if (hw['12v_w'] !== undefined) this.STATE.healthInfo12vW = formatFixed(hw['12v_w'])
		this.STATE.health_info = safeJsonString({ status: status.status, warnings: status.warnings, temperatures, ...hw })

		const apps = applications?.response?.data
		const list = Array.isArray(apps) ? apps : apps?.applications
		if (Array.isArray(list)) this.STATE.supervisor_apps = list.map((app) => app.slug).filter(Boolean)

		this.warnOnDeviceTypeMismatch(identity.device_type)
		this.setShortDeviceName()
		return true
	},

	/** The Supervisor reports the real product, so a wrong Model setting can be named precisely. */
	warnOnDeviceTypeMismatch(deviceType) {
		const configuredMax = this.getModelCapabilities(this.config?.model).platformSource === 'platformApi'
		const isMax = /max/i.test(deviceType || '')
		const key = `${deviceType}:${this.config?.model}`
		if (deviceType && configuredMax !== isMax && this._typeWarning !== key) {
			this._typeWarning = key
			this.log(
				'warn',
				`Device is a ${deviceType} but Model is set to ${configuredMax ? 'Max' : 'Node'}; please update the Model.`,
			)
		}
	},

	/** One-line form of the device name for monitor keys. */
	setShortDeviceName() {
		this.STATE.device_name_short = String(this.STATE.device_name || '')
			.slice(0, DEVICE_NAME_SHORT_LENGTH)
			.trimEnd()
	},

	async refreshSystemInfo() {
		const api = this.api()
		if (await this.refreshSupervisorInfo(api)) return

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
					? [api.get('/system', { slow: true })]
					: []

		let [healthResponse, platformResponse, networkResponse] = await Promise.all([healthRequest, ...platformRequests])

		// Node firmware 13 dropped the sys_monitor CGI in favour of the Max-style /v1/health.
		if (capabilities.healthSource === 'sysMonit' && /\b404\b/.test(String(healthResponse?.response))) {
			healthResponse = await api.getSystem('/health')
		}

		if (healthResponse?.status === 'success' && healthResponse.response) {
			const info = healthResponse.response
			this.STATE.health_info = safeJsonString(info)
			const temperature = info.som_temp_c ?? info['pm8994_tz_temp(C)']
			if (temperature !== undefined) this.STATE.healthInfoSomTemp = formatFixed(temperature)
			if (info['12v_w'] !== undefined) this.STATE.healthInfo12vW = formatFixed(info['12v_w'])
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
			this.setShortDeviceName()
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
			// Until the next poll says which connector Auto picks, show the new setting.
			const setting = result.config?.video_input?.value
			this.STATE[`in_channel_${hwChannel}_info`] = result.config
			this.STATE[`in_channel_${hwChannel}_active_source`] = setting
			this.STATE[`in_channel_${hwChannel}_video_input`] = this.formatInputTypeLabel(setting)
			this.STATE[`in_channel_${hwChannel}_video_input_setting`] = this.formatInputTypeLabel(setting)
		}

		return result
	},

	updateOutStream(streamId, mutator) {
		if (isBlankId(streamId)) return Promise.resolve(NOTHING_SELECTED('output'))
		return this.updateResource(`/out_streams/${streamId}`, `output stream ${streamId}`, mutator)
	},

	updateVideoEncoder(encoderId, mutator) {
		if (isBlankId(encoderId)) return Promise.resolve(NOTHING_SELECTED('video encoder'))
		return this.updateResource(`/encoders/vid_encoders/${encoderId}`, `video encoder ${encoderId}`, mutator)
	},

	updateAudioEncoder(encoderId, mutator) {
		if (isBlankId(encoderId)) return Promise.resolve(NOTHING_SELECTED('audio encoder'))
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
			inputSources: this.getInputHardwareChannels().map((hw) => [hw, this.getInputTypeChoices(hw)]),
			videoEncoders: this.getVideoEncoderChoices(),
			audioEncoders: this.getAudioEncoderChoices(),
			scte35Encoders: this.getScte35EncoderChoices(),
			supervisor: this.hasSupervisor() ? this.STATE.supervisor_apps || [] : false,
			model: this.config?.model,
		})

		if (this._definitionSignature === signature) return

		this._definitionSignature = signature
		this.updateActions()
		this.updateFeedbacks()
		this.publishPresets()
	},

	/**
	 * Set the presets. Icons whose ID hasn't been drawn yet use Companion's text for the
	 * moment; they are drawn in the background and the presets are then set again.
	 */
	publishPresets() {
		this._badgeMisses = new Set()
		this.setPresetDefinitions(this.presets())
		if (this._badgeMisses.size > 0 && this.connectionOptions?.drawBadges !== false) void this.drawMissingBadges()
	},

	/** An icon with `text` drawn along its top, or null (and noted) when not drawn yet. */
	getBadgedIcon(icon, text) {
		const key = `${icon}|${text}`
		if (badgedIcons.has(key)) return badgedIcons.get(key)
		this._badgeMisses?.add(key)
		return null
	},

	/**
	 * Draw every icon ID that a preset is still showing as text, then set the presets again.
	 * Presets published while drawing (e.g. encoders found mid-draw) add their misses to a
	 * fresh set, so keep going until a pass leaves nothing undrawn.
	 */
	async drawMissingBadges() {
		if (this._drawingBadges) return
		this._drawingBadges = true
		try {
			while (this._badgeMisses?.size > 0 && !this._destroyed) {
				const misses = this._badgeMisses
				this._badgeMisses = new Set()
				for (const key of misses) {
					if (badgedIcons.has(key)) continue
					const [icon, ...rest] = key.split('|')
					// An unknown icon or a character without a glyph is stored as null: text it stays.
					badgedIcons.set(key, ICONS[icon] ? await drawBadge(ICONS[icon], rest.join('|')) : null)
					// Image work is CPU-bound: give polling and actions a turn between icons.
					await new Promise((resolve) => setImmediate(resolve))
				}
				if (this._destroyed) break
				this.setPresetDefinitions(this.presets())
			}
		} catch (error) {
			this.log('warn', `presets: could not draw icon IDs: ${error?.message || error}`)
		} finally {
			this._drawingBadges = false
		}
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
