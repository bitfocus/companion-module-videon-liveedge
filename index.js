const { InstanceBase, InstanceStatus, runEntrypoint } = require('@companion-module/base')

const config = require('./src/config')
const variables = require('./src/variables')
const polling = require('./src/polling')
const actions = require('./src/actions')
const presets = require('./src/presets')
const feedbacks = require('./src/feedbacks')
const utils = require('./src/util')
const Max = require('./src/Max')
const device = require('./src/device')
const { createInitialState } = require('./src/state')

class MaxInstance extends InstanceBase {
	constructor(internal) {
		super(internal)
		Object.assign(this, {
			...config,
			...variables,
			...polling,
			...actions,
			...presets,
			...feedbacks,
			...utils,
			...device,
		})
	}

	async init(config) {
		this.log('debug', 'Init start')
		this.STATE = createInitialState()
		this.pollingInterval = undefined
		this._pollingBusy = false
		this.config = config
		this.presets = presets.bind(this)

		this.updateVariableDefinitions()
		this.updateFeedbacks()
		this.subscribeFeedbacks()

		await this.configUpdated(config)
	}

	async configUpdated(config) {
		if (config) {
			this.config = config
		}

		if (!this.config.host || !this.config.port) {
			this.updateStatus(InstanceStatus.BadConfig, 'Missing required values')
			this.updateActions()
			return
		}

		this.updateStatus(InstanceStatus.Connecting, 'Config updated')
		this.connection = new Max(this, this.config)
		this.STATE.device_ip = this.config.host

		const startupResult = await this.refreshAll()
		if (startupResult.outStreamsResult.status !== 'success') {
			this.updateStatus(InstanceStatus.ConnectionFailure, `Could not connect to device @ ${this.connection.baseUrl}`)
			this.updateActions()
			return
		}

		await this.refreshSystemInfo()
		this.checkVariables()
		await this.refreshDefinitions()
		this.initPolling()
		this.updateStatus(InstanceStatus.Ok)
	}

	async destroy() {
		if (this.pollingInterval) {
			clearInterval(this.pollingInterval)
		}
		if (this._postActionPollTimer) {
			clearTimeout(this._postActionPollTimer)
		}
		this.log('debug', 'destroy')
	}
}

runEntrypoint(MaxInstance, {
	upgradeScripts: [],
})
