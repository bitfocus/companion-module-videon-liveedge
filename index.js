const { InstanceBase, InstanceStatus, runEntrypoint } = require('@companion-module/base')

const config = require('./src/config')
const variables = require('./src/variables')
const polling = require('./src/polling')
const actions = require('./src/actions')
const presets = require('./src/presets')
const feedbacks = require('./src/feedbacks')
const utils = require('./src/util')
const Max = require('./src/Max')

class MaxInstance extends InstanceBase {
	constructor(internal) {
		super(internal)
		let self = this
		// Assign the methods from the listed files to this class
		Object.assign(self, {
			...config,
			...variables,
			...polling,
			...actions,
			...presets,
			...feedbacks,
			...utils,
			...Max, 
		})
	}

	async init(config) {
		let self = this
		self.log('debug', 'Init Start')
		self.STATE = {
			recorder_status_value: 0,
			recorder_status: 'eRRSUninitialized',
			stream_status_value: 0,
			stream_status: 'eRRSUninitialized',
			storage_media_available: 0,
			beer_goggles: 'No Beer...',
			NameCounter: 0,
			RecordingProfileNames: Array.from(Array(10)).map((e, i) => `${i + 1}`),
			StreamingProfileNames: Array.from(Array(10)).map((e, i) => `${i + 1}`),
			LayoutNames: Array.from(Array(10)).map((e, i) => `Layout ${i + 1}`),
		}

		self.pollingInterval = undefined

		self.config = config

		// Update Variables
		self.updateVariableDefinitions()

		self.updateFeedbacks()
		self.subscribeFeedbacks()

		self.presets = presets.bind(self)

		await self.configUpdated(config)


	}

	async configUpdated(config) {
		let self = this
		self.log('debug', 'boot config start')
		if (config) {
			self.config = config
		}

		// Update the actions
		//self.updateActions() //build actions regardless of connection status
		// Quickly check if certain config values are present and continue setup
		if (self.config.host && self.config.port) {
			self.updateStatus(InstanceStatus.Connecting, 'Config Updated')
			// update our connection in case host has changed
			self.connection = new Max(self, self.config)
			self.log('debug', 'config before confirm connection new')
			self.STATE.device_ip = config.host
			// Test to confirm connection
			// Simply send a request to check the output streams
			let result = await self.connection.sendRequest('/out_streams')
			const outStreamIds = result.response.out_streams.map(s => s.out_stream_id);
			self.STATE.out_stream_ids = outStreamIds;
			self.log('info', 'polling: out_stream_ids → ' + JSON.stringify(outStreamIds));

			// Fetch detailed info for each out stream
			const outStreamsInfo = [];
			for (const id of outStreamIds) {
				const detResult = await self.connection.sendRequest(`/out_streams/${id}`);
				//self.log('debug', `polling: out_stream detail for ${id}: ` + JSON.stringify(detResult));
				if (detResult.status === 'success' && detResult.response) {
					outStreamsInfo.push({
						out_stream_id: id,
						name: detResult.response.name,
						status: { message: detResult.response.status.message },
					});
				}
			}
			self.STATE.out_streams_info = outStreamsInfo;
			self.checkFeedbacks()
			self.log('info', 'index start: out_streams_info → ' + JSON.stringify(outStreamsInfo));
				// Refresh action definitions so dropdowns update
			self.log('debug', 'response: ' + JSON.stringify(result))
			if (result.status != 'success') {
				self.log('debug', 'config after sendRequest')
				self.log('error', 'Confirm connection Failure: ' + JSON.stringify(result))
				self.updateStatus(InstanceStatus.ConnectionFailure, `Could not connect to Max @ ${self.connection.baseUrl}`)
				return
			}

			// MOved to before actions Start polling for settings values
			self.initPolling()

			// Init the presets
			const presets = self.presets()
			if (presets && typeof presets === 'object') {
				self.setPresetDefinitions(presets)
			} else {
				self.log('warn', 'Presets function did not return an object (health check).')
			}

			self.updateStatus(InstanceStatus.Ok)
		} else {
			self.updateStatus(InstanceStatus.BadConfig, 'Missing required values')
		}
		self.updateActions()
		setTimeout(() => {
			self.log('debug', '1 Delayed updateActions to ensure dropdown population')
			self.updateActions()
		}, 1500)
	}

	async destroy() {
		let self = this
		// Cleanup polling
		if (self.pollingInterval) {
			clearInterval(self.pollingInterval)
		}
		self.log('debug', 'destroy')
	}
}

runEntrypoint(MaxInstance, {
  upgradeScripts: [],
})
