const { InstanceStatus } = require('@companion-module/base')

const FAILURE_THRESHOLD = 3
const POST_ACTION_FOLLOWUP_MS = 150
const RECONNECT_MIN_MS = 2000
const RECONNECT_MAX_MS = 30000
const DEFAULT_THUMBNAIL_RATE_MS = 2000
const THUMBNAIL_FEEDBACKS = ['LiveThumbnailImage', 'LiveThumbnailTileImage']

module.exports = {
	/**
	 * Connect to the device described by the current config. Runs in the
	 * background so Companion can save a new config immediately; any later
	 * reconfiguration replaces `this.connection`, which makes this attempt stale.
	 */
	async connect(connection) {
		if (this.connection !== connection) return

		this.updateStatus(InstanceStatus.Connecting, `Connecting to ${connection.baseUrl}`)
		const { outStreamsResult } = await this.refreshAll()
		if (this.connection !== connection) return

		if (outStreamsResult.status !== 'success') {
			const delay = this.scheduleReconnect(connection)
			this.updateStatus(
				InstanceStatus.ConnectionFailure,
				`Could not connect to ${connection.baseUrl} (${outStreamsResult.response}); retrying in ${Math.round(
					delay / 1000,
				)}s`,
			)
			return
		}

		this._reconnectDelayMs = 0
		this.warnOnModelMismatch()
		await this.refreshSystemInfo()
		if (this.connection !== connection) return

		this.checkVariables()
		this.checkFeedbacks()
		this.refreshDefinitions()
		this.startPolling()
		this.updateStatus(InstanceStatus.Ok)
		this.log('info', `Connected to ${connection.baseUrl}`)
	},

	/** A Node has one input; finding more means the Model setting is probably wrong. */
	warnOnModelMismatch() {
		const inputs = this.STATE.in_channel_ids?.length ?? 0
		if (this.getModelCapabilities(this.config?.model).label === 'Node' && inputs > 1) {
			this.log(
				'warn',
				`Device reports ${inputs} inputs but Model is set to Node. Set Model to Max V1/V2 for health info and Input 1 actions.`,
			)
		}
	},

	scheduleReconnect(connection) {
		clearTimeout(this._reconnectTimer)
		const delay = Math.min(RECONNECT_MAX_MS, Math.max(RECONNECT_MIN_MS, (this._reconnectDelayMs || 0) * 2))
		this._reconnectDelayMs = delay
		this._reconnectTimer = setTimeout(() => {
			this._reconnectTimer = undefined
			this.connect(connection).catch((error) => this.log('error', `connect: ${error?.message || error}`))
		}, delay)
		return delay
	},

	/** Clear every timer owned by the instance. Safe to call repeatedly. */
	stopPolling() {
		clearInterval(this.pollingInterval)
		clearInterval(this.thumbnailInterval)
		clearTimeout(this._postActionPollTimer)
		clearTimeout(this._reconnectTimer)
		this.pollingInterval = undefined
		this.thumbnailInterval = undefined
		this._postActionPollTimer = undefined
		this._reconnectTimer = undefined
	},

	startPolling() {
		this.stopPolling()
		this._pollFailures = 0
		this._tickCount = 0

		if (this.config.enable_polling) {
			this.log('info', `polling: Polling ${this.config.host} every ${this.config.polling_rate}ms`)
			this.pollingInterval = setInterval(() => void this.pollTick(), Number(this.config.polling_rate) || 10000)
		}

		if (this.thumbnailPollingEnabled()) {
			this.log('info', `thumbnail: Refreshing ${this.config.host} thumbnail`)
			void this.refreshThumbnailNow()
			this.thumbnailInterval = setInterval(
				() => void this.refreshThumbnailNow(),
				Number(this.config.thumbnail_update_rate) || DEFAULT_THUMBNAIL_RATE_MS,
			)
		}
	},

	thumbnailPollingEnabled() {
		return this.config?.enable_thumbnail_polling !== false
	},

	/** Returns true when `result` failed, updating connection status either way. */
	markPollFailure(label, result) {
		if (result?.status === 'success') {
			if (this._pollFailures > 0) {
				this._pollFailures = 0
				this.updateStatus(InstanceStatus.Ok)
				this.log('info', 'polling: connection recovered')
			}
			return false
		}

		this._pollFailures = (this._pollFailures || 0) + 1
		const message = result?.response || 'Unknown polling failure'
		if (this._pollFailures >= FAILURE_THRESHOLD) {
			if (this._pollFailures === FAILURE_THRESHOLD)
				this.log('error', `polling: connection lost at ${label}: ${message}`)
			this.updateStatus(InstanceStatus.ConnectionFailure, `Polling failed at ${label}: ${message}`)
		} else {
			this.updateStatus(
				InstanceStatus.Warning,
				`Transient polling error ${this._pollFailures}/${FAILURE_THRESHOLD} at ${label}`,
			)
			this.log('warn', `polling: transient failure at ${label}: ${message}`)
		}
		return true
	},

	/**
	 * One full state refresh. Single-flight: overlapping calls are skipped, except that a
	 * `rerun` call (after a device write) queues one more tick, because the tick already
	 * running may have read the device before the write.
	 */
	async pollTick({ rerun = false } = {}) {
		const connection = this.connection
		if (!connection) return
		if (this._pollingBusy) {
			if (rerun) this._pollAgain = true
			return
		}

		this._pollingBusy = true
		try {
			this._tickCount = (this._tickCount || 0) + 1

			const { inputsResult, encodersResult, outStreamsResult } = await this.refreshAll()
			if (this.connection !== connection) return
			if (this.markPollFailure('/in_channels', inputsResult)) return
			if (this.markPollFailure('/encoders', encodersResult)) return
			if (this.markPollFailure('/out_streams', outStreamsResult)) return

			const healthEvery = Math.max(1, Number(this.config.health_every_n) || 10)
			await Promise.all([
				this._tickCount % healthEvery === 0 ? this.refreshSystemInfo() : undefined,
				this.refreshAudioLevels(),
			])
			if (this.connection !== connection) return

			this.checkVariables()
			this.checkFeedbacks()
			this.refreshDefinitions()
		} catch (error) {
			this.log('error', `polling: unhandled error in tick: ${error?.message || error}`)
		} finally {
			this._pollingBusy = false
			if (this._pollAgain) {
				this._pollAgain = false
				if (this.connection === connection) void this.pollTick()
			}
		}
	},

	pollNow() {
		return this.pollTick()
	},

	/**
	 * Refresh immediately after a device write, then once more shortly after,
	 * because the appliance can acknowledge a write before its status changes.
	 */
	async requestActionRefresh() {
		await this.pollTick({ rerun: true })

		clearTimeout(this._postActionPollTimer)
		this._postActionPollTimer = setTimeout(() => {
			this._postActionPollTimer = undefined
			void this.pollTick({ rerun: true })
		}, POST_ACTION_FOLLOWUP_MS)
	},

	async refreshThumbnailNow() {
		const connection = this.connection
		if (!connection || !this.thumbnailPollingEnabled() || this._thumbnailBusy) return

		this._thumbnailBusy = true
		try {
			const result = await this.refreshThumbnail()
			if (this.connection !== connection) return
			if (result.status !== 'success') {
				this.log('debug', `thumbnail: refresh failed: ${result.response}`)
				return
			}

			if (result.response.changed) {
				this.checkFeedbacks(...THUMBNAIL_FEEDBACKS)
			}
		} catch (error) {
			this.log('error', `thumbnail: unhandled error during refresh: ${error?.message || error}`)
		} finally {
			this._thumbnailBusy = false
		}
	},
}
