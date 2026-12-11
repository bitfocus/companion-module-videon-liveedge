const { InstanceStatus } = require('@companion-module/base')
const Max = require('./Max')
const { createInitialState } = require('./state')
const { version: MODULE_VERSION } = require('../package.json')

module.exports = {
	/** Forget everything learned from the previous device/config. */
	resetState() {
		this.STATE = createInitialState()
		this.STATE.module_version = MODULE_VERSION
		this._pollFailures = 0
		this._tickCount = 0
		this._pollAgain = false
		this._reconnectDelayMs = 0
		this._lastVariableValues = null
		this._definitionSignature = undefined
		this._supervisor = undefined
		this._supervisorCheckedAt = 0
		this._supervisorFailures = 0
		this._supervisorAuthWarned = false
		this._typeWarning = undefined
		this.resetThumbnailCache()
	},

	/**
	 * Tear down the current connection and start a fresh one. This never waits on
	 * the network, so a new IP can always be applied while the old one is
	 * unreachable; the connection attempt (and its retries) runs in the background.
	 */
	applyConfig(config) {
		if (config) {
			this.config = config
		}

		this.closeConnection()
		this.resetState()

		const host = String(this.config.host || '').trim()
		this.STATE.device_ip = host
		this.checkVariables()

		if (!host || !this.config.port) {
			this.updateStatus(InstanceStatus.BadConfig, 'Missing required values')
			this.refreshDefinitions()
			return null
		}

		this.log('info', `Videon LiveEdge module v${MODULE_VERSION}: connecting to ${host}`)
		const connection = new Max(this, this.config, this.connectionOptions)
		this.connection = connection
		this.refreshDefinitions()
		const ready = this.connect(connection).catch((error) => this.log('error', `connect: ${error?.message || error}`))
		return ready
	},

	/** Stop all timers and abort every in-flight request. */
	closeConnection() {
		this.stopPolling()
		this.connection?.destroy()
		this.connection = null
	},
}
