const { InstanceStatus } = require('@companion-module/base')

module.exports = {
	async initPolling() {
		if (this.pollingInterval) {
			clearInterval(this.pollingInterval)
			this.pollingInterval = undefined
		}

		if (this._postActionPollTimer) {
			clearTimeout(this._postActionPollTimer)
			this._postActionPollTimer = undefined
		}

		this.pollNow = async () => {
			await this._doPollTick()
		}

		this.requestActionRefresh = async () => {
			await this.pollNow()

			if (this._postActionPollTimer) {
				clearTimeout(this._postActionPollTimer)
			}

			const followupDelayMs = 150
			this._postActionPollTimer = setTimeout(() => {
				this._postActionPollTimer = undefined
				void this._doPollTick()
			}, followupDelayMs)
		}

		if (!this.config.enable_polling || !this.config.host) {
			return
		}

		const failureThreshold = 3
		this.STATE.pollFailures = this.STATE.pollFailures ?? 0
		this.STATE.tickCount = this.STATE.tickCount ?? -1

		const markPollFailure = (label, result) => {
			if (result?.status === 'success') {
				if (this.STATE.pollFailures > 0) {
					this.STATE.pollFailures = 0
					this.updateStatus(InstanceStatus.Ok)
				}
				return false
			}

			this.STATE.pollFailures += 1
			const failureCount = this.STATE.pollFailures
			const message = result?.response || 'Unknown polling failure'
			if (failureCount >= failureThreshold) {
				this.updateStatus(InstanceStatus.ConnectionFailure, `Polling failed at ${label}: ${message}`)
			} else {
				this.updateStatus(
					InstanceStatus.Warning,
					`Transient polling error ${failureCount}/${failureThreshold} at ${label}`
				)
				this.log('warn', `polling: transient failure at ${label}: ${message}`)
			}
			return true
		}

		this._doPollTick = async () => {
			if (this._pollingBusy) {
				this.log('debug', 'polling: skipping tick while previous poll is still running')
				return
			}

			this._pollingBusy = true
			try {
				this.STATE.tickCount += 1

				const { inputsResult, encodersResult, outStreamsResult } = await this.refreshAll()
				if (markPollFailure('/in_channels', inputsResult)) return
				if (markPollFailure('/encoders', encodersResult)) return
				if (markPollFailure('/out_streams', outStreamsResult)) return

				const healthEvery = Number(this.config.health_every_n ?? 10)
				if (this.STATE.tickCount % healthEvery === 0) {
					await this.refreshSystemInfo()
				}

				await this.refreshAudioLevels()

				this.checkVariables()
				this.checkFeedbacks()
				await this.refreshDefinitions()
				this.STATE.NameCounter = ((this.STATE.NameCounter || 0) + 1) % 10
			} catch (error) {
				this.log('error', `polling: unhandled error in tick: ${error?.message || error}`)
			} finally {
				this._pollingBusy = false
			}
		}

		this.log('info', `polling: Polling ${this.config.host} started...`)
		this.pollingInterval = setInterval(() => {
			void this._doPollTick()
		}, Number(this.config.polling_rate))
	},
}
