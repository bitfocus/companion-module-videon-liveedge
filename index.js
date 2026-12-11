const { InstanceBase, runEntrypoint } = require('@companion-module/base')

const config = require('./src/config')
const variables = require('./src/variables')
const polling = require('./src/polling')
const actions = require('./src/actions')
const presets = require('./src/presets')
const feedbacks = require('./src/feedbacks')
const device = require('./src/device')
const lifecycle = require('./src/lifecycle')
const UpgradeScripts = require('./src/upgrades')

class MaxInstance extends InstanceBase {
	constructor(internal) {
		super(internal)
		Object.assign(this, {
			...config,
			...variables,
			...polling,
			...actions,
			...feedbacks,
			...device,
			...lifecycle,
		})
		this.presets = presets.bind(this)
		this.connection = null
		this._pollingBusy = false
		this._thumbnailBusy = false
		this.resetState()
	}

	async init(config) {
		this.log('info', `Videon LiveEdge module v${require('./package.json').version} starting`)
		this.config = config

		this.updateVariableDefinitions()
		this.updateFeedbacks()

		await this.configUpdated(config)
	}

	async configUpdated(config) {
		// Deliberately not awaiting the connection: an unreachable host must not block saving a new config.
		this.applyConfig(config)
	}

	async destroy() {
		this._destroyed = true
		this.closeConnection()
		this.log('debug', 'destroy')
	}
}

runEntrypoint(MaxInstance, UpgradeScripts)
