const { InstanceStatus } = require('@companion-module/base')
const fs = require('fs')
module.exports = {
	/**
	 * Inits the polling logic
	 */
	async initPolling() {
		let self = this
		if (self.pollingInterval) return // prevent double init

		let pollingErrorMsg = 'Failed to sconnect to device during polling'

		// --- transient failure handling ---
		const FAILURE_THRESHOLD = 3 // number of consecutive polling failures before hard error
		self.STATE = self.STATE || {}
		self.STATE.pollFailures = self.STATE.pollFailures ?? 0

		const checkPollOk = (result, ctxLabel) => {
			// success path
			if (result && result.status !== 'failed') {
				if (self.STATE.pollFailures > 0) {
					self.STATE.pollFailures = 0
					// restore OK status after transient errors clear
					self.updateStatus(InstanceStatus.Ok)
				}
				return true
			}

			// failure path
			self.STATE.pollFailures = (self.STATE.pollFailures || 0) + 1
			const n = self.STATE.pollFailures
			if (n >= FAILURE_THRESHOLD) {
				self.updateStatus(InstanceStatus.ConnectionFailure, `${pollingErrorMsg} (${ctxLabel})`)
			} else {
				self.updateStatus(InstanceStatus.Warning, `Transient polling error ${n}/${FAILURE_THRESHOLD} (${ctxLabel})`)
				self.log('error', `polling: Transient polling error ${n}/${FAILURE_THRESHOLD} (${ctxLabel})`)
			}
			return false
		}
		// --- end transient failure handling ---

		// Expose method to trigger polling immediately
		self.pollNow = async () => {
  			if (self.pollingInterval) {
    			clearInterval(self.pollingInterval)
    			self.pollingInterval = null
  			}
  			// run one immediate tick
  			if (typeof self._doPollTick === 'function') {
    			await self._doPollTick()
  			}
			this.log('debug', `Polling Reset Inside`)

  			// then restart the interval
  			await self.initPolling()
		}

		// Cleanup old interval
		if (self.pollingInterval) {
			clearInterval(self.pollingInterval)
			self.log('info', `polling: Polling ${self.config.host} stopped...`)
		}

		// Setup polling if enabled and host is set
		if (self.config.enable_polling && self.config.host) {
			self._pollingBusy = self._pollingBusy || false
			self.log('info', `polling: Polling ${self.config.host} started...`)
      self._doPollTick = async () => {
        if (self._pollingBusy) {
          self.log('debug', 'polling: skip — previous tick still running')
          return
        }
        self._pollingBusy = true
        try {
          let updated = false
          // tick counter & health cadence
          if (typeof self.STATE.tickCount !== 'number') self.STATE.tickCount = -1
          self.STATE.tickCount += 1
          const healthEvery = Number(self.config.health_every_n ?? 10)
          if (typeof self.STATE.NameCounter !== 'number') self.STATE.NameCounter = 0
        // Inputs
        let result = await self.connection.sendRequest('/in_channels')
        self.log('debug', 'polling: Inputs result: ' + JSON.stringify(result))

        if (!checkPollOk(result, '/in_channels')) return
        // Extract and store all in_channel_ids
        const channelIds = result.response.in_channels.map(ch => ch.in_channel_id);
        self.STATE.in_channel_ids = channelIds;
        updated = true;
        //self.log('info', 'polling: in_channel_ids → ' + JSON.stringify(channelIds));

        // Fetch and store detailed info for in_channel hw_channel 0 and 1 for Max based devices
        
        for (const id of channelIds) {
          const detailResult = await self.connection.sendRequest(`/in_channels/${id}`);
          if (
            detailResult.status === 'success' &&
            detailResult.response?.input_type?.hardware?.hw_channel !== undefined
          ) {
            const hwChannel = detailResult.response.input_type.hardware.hw_channel;
            const fmt = detailResult.response.video_input.detected_format.value;
            const detectedFlag = fmt !== 'FORMAT_UNDEFINED';
            const video_input_current = detailResult.response.video_input.value;

            if (hwChannel === 0) {
              self.STATE.in_channel_0_info = detailResult.response;
              updated = true;
              if (detailResult.response.video_input.value === 'input_sdi') {
                self.STATE.in_channel_0_video_input = 'SDI';
              }
              else if (detailResult.response.video_input.value === 'input_hdmi') {
                self.STATE.in_channel_0_video_input = 'HDMI';
              }
              else if (detailResult.response.video_input.value === 'input_tpg') {
                self.STATE.in_channel_0_video_input = 'TPG';
              }
              self.STATE[`in_channel_0_detected_format`] = fmt;
              self.STATE[`in_channel_0_detected`] = detectedFlag;
              self.STATE[`in_channel_0_ID`] = id;
              updated = true;
            } 
            else if (hwChannel === 1) {
              self.STATE.in_channel_1_info = detailResult.response;
              updated = true;
              if (detailResult.response.video_input.value === 'input_sdi') {
                self.STATE.in_channel_1_video_input = 'SDI';
              }
              else if (detailResult.response.video_input.value === 'input_tpg') {
                self.STATE.in_channel_1_video_input = 'TPG';
              }
              else if (detailResult.response.video_input.value === 'input_hdmi') {
                self.STATE.in_channel_1_video_input = 'HDMI';
              }
              self.STATE[`in_channel_1_detected_format`] = fmt;
              self.STATE[`in_channel_1_detected`] = detectedFlag;
              self.STATE[`in_channel_1_ID`] = id;
              updated = true;
            }
          }
          self.log('debug', `polling: detail for channel ${id}: ` + JSON.stringify(detailResult));            
        }
        
        //Encoders
        // Encoders
        result = await self.connection.sendRequest('/encoders');
        //self.log('debug', 'polling: Encoders result: ' + JSON.stringify(result));
        if (!checkPollOk(result, '/encoders')) return

        // Extract and store all encoder IDs
        const vidEncoderIds = result.response.vid_encoders.map(ch => ch.vid_encoder_id);
        self.STATE.vid_encoder_ids = vidEncoderIds;
        updated = true;
        //self.log('info', 'polling: vid_encoder_ids → ' + JSON.stringify(vidEncoderIds));

        const audEncoderIds = result.response.aud_encoders.map(ch => ch.aud_encoder_id);
        self.STATE.aud_encoder_ids = audEncoderIds;
        updated = true;
        //self.log('info', 'polling: aud_encoder_ids → ' + JSON.stringify(audEncoderIds));

        const dataEncoderIds = result.response.data_encoders.map(ch => ch.data_encoder_id);
        self.STATE.data_encoder_ids = dataEncoderIds;
        updated = true;
        //self.log('info', 'polling: data_encoder_ids → ' + JSON.stringify(dataEncoderIds));

        // Fetch detailed info for each video encoder
        const vidEncodersInfo = [];
        for (const id of vidEncoderIds) {
          const detResult = await self.connection.sendRequest(`/encoders/vid_encoders/${id}`);
          //self.log('debug', `polling: vid_encoder detail for ${id}: ` + JSON.stringify(detResult));
          if (detResult.status === 'success' && detResult.response) {
            vidEncodersInfo.push({
              vid_encoder_id: id,
              name: detResult.response.name,
              status: detResult.response.status,
              current_bitrate: detResult.response.current_bitrate,
            });
          }
        }
        self.STATE.vid_encoders_info = vidEncodersInfo;
        updated = true;
        self.log('info', 'polling: vid_encoders_info → ' + JSON.stringify(vidEncodersInfo));
        // Mirror plural info into singular variables
        self.STATE.vid_encoder_info = vidEncodersInfo;

        // Fetch detailed info for each audio encoder
        const audEncodersInfo = [];
        for (const id of audEncoderIds) {
          const detResult = await self.connection.sendRequest(`/encoders/aud_encoders/${id}`);
          //self.log('debug', `polling: aud_encoder detail for ${id}: ` + JSON.stringify(detResult));
          if (detResult.status === 'success' && detResult.response) {
            audEncodersInfo.push({
              aud_encoder_id: id,
              name: detResult.response.name,
              status: detResult.response.status,
            });
          }
        }
        self.STATE.aud_encoders_info = audEncodersInfo;
        updated = true;
        self.log('info', 'polling: aud_encoders_info → ' + JSON.stringify(audEncodersInfo));
        // Mirror plural info into singular variables
        self.STATE.aud_encoder_info = audEncodersInfo;

        // Fetch detailed info for each data encoder
        const dataEncodersInfo = [];
        for (const id of dataEncoderIds) {
          const detResult = await self.connection.sendRequest(`/encoders/data_encoders/${id}`);
          //self.log('debug', `polling: data_encoder detail for ${id}: ` + JSON.stringify(detResult));
          if (detResult.status === 'success' && detResult.response) {
            dataEncodersInfo.push({
              data_encoder_id: id,
              name: detResult.response.name,
              status: detResult.response.status,
            });
          }
        }
        self.STATE.data_encoders_info = dataEncodersInfo;
        updated = true;
        self.log('info', 'polling: data_encoders_info → ' + JSON.stringify(dataEncodersInfo));
        // Mirror plural info into singular variables
        self.STATE.data_encoder_info = dataEncodersInfo;

        // Out Streams
        result = await self.connection.sendRequest('/out_streams');
        //self.log('debug', 'polling: Out Streams result: ' + JSON.stringify(result));
        if (!checkPollOk(result, '/out_streams')) return
        // Extract and store all out_stream_ids
        const outStreamIds = result.response.out_streams.map(s => s.out_stream_id);
        self.STATE.out_stream_ids = outStreamIds;
        updated = true;
        //self.log('debug', 'STATE.out_stream_ids = ' + JSON.stringify(self.STATE.out_stream_ids))
        //self.log('info', 'polling: out_stream_ids → ' + JSON.stringify(outStreamIds));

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
        updated = true;
        self.log('info', 'polling: out_streams_info → ' + JSON.stringify(outStreamsInfo));
        // Refresh action definitions so dropdowns update
        self.updateActions()
        self.updateFeedbacks()

        //Health for Max V1 (polled every n ticks)
        if (this.config.model === 'V1') {
          if (self.STATE.tickCount % healthEvery === 0) {
            const healthInfo = []
            const healthResponse = await self.connection.sendSysRequest('/health')
            self.log('debug', `polling: Health: ` + JSON.stringify(healthResponse))
            if (healthResponse.status === 'success' && healthResponse.response) {
              const info = healthResponse.response
              self.STATE.health_info = JSON.stringify(info)
              updated = true
              self.setVariableValues({
                healthInfoSomTemp: info.som_temp_c.toFixed(1),
                healthInfo12vW: info['12v_w'].toFixed(1),
              })
            } else {
              self.STATE.health_info = JSON.stringify({ error: 'Health query failed' })
              updated = true
            }
          } else {
            self.log('debug', `polling: skip /health this tick (tick=${self.STATE.tickCount}, every=${healthEvery})`)
          }
        }
        //Health for Node V0 (polled every n ticks)
        if (this.config.model === 'V0') {
          if (self.STATE.tickCount % healthEvery === 0) {
            const healthInfo = []
            const healthResponse = await self.connection.sendSysMonit('')
            self.log('debug', `polling: Health: ` + JSON.stringify(healthResponse))
            if (healthResponse.status === 'success' && healthResponse.response) {
              const info = healthResponse.response
              self.STATE.health_info = JSON.stringify(info)
              updated = true
              const v0Som = typeof info['pm8994_tz_temp(C)'] === 'number' ? info['pm8994_tz_temp(C)'] : undefined
              self.setVariableValues({
                healthInfoSomTemp: v0Som.toFixed(1),
              })
            } else {
              self.STATE.health_info = JSON.stringify({ error: 'Health query failed' })
              updated = true
            }
          } else {
            self.log('debug', `polling: skip health (V0) this tick (tick=${self.STATE.tickCount}, every=${healthEvery})`)
          }
        }
        //IP for Max V1
        if (this.config.model === 'V1') {
          const IPInfo = [];
          const IPResponse = await self.connection.sendSysRequest('/network-interfaces');
          
          //self.log('debug', `polling: IP Interfaces: ` + JSON.stringify(IPResponse));
          if (IPResponse.status === 'success' && IPResponse.response) {
            const info = IPResponse.response
            self.STATE.ip_info = JSON.stringify(info)
            updated = true;
            const eth0 = info.interfaces.find((iface) => iface.name === 'eth0')
            if (eth0) {
              //self.STATE.ipv4_address = eth0.ipv4_address
              self.STATE.mac_address = eth0.mac_address
              updated = true;
              self.setVariableValues({
                //ipv4_address: eth0.ipv4_address,
                mac_address: eth0.mac_address,
              })
            }

          } else {
            self.STATE.ip_info = JSON.stringify({ error: 'Health query failed' })
            updated = true;
          }
        }
        //Device Name and Serial Numberfor Max V1
        if (this.config.model === 'V1') {
          const PlatformInfo = [];
          const PlatformResponse = await self.connection.sendSysRequest('/platform');
          
          //self.log('debug', `polling: IP Interfaces: ` + JSON.stringify(PlatformResponse));
          if (PlatformResponse.status === 'success' && PlatformResponse.response) {
            const info = PlatformResponse.response
            self.STATE.platform_info = JSON.stringify(info)
            updated = true;
            self.STATE.serial_number = info.serial_number
            self.STATE.mac_address = info.mac_address
            updated = true;
            self.setVariableValues({
              ipv4_address: info.serial_number,
              device_name: info.device_name,
            })

          } else {
            self.STATE.platform_info = JSON.stringify({ error: 'Health query failed' })
            updated = true;
          }
        }
		//Device Name for Node V0
        if (this.config.model === 'V0') {
          const PlatformInfo = [];
          const PlatformResponse = await self.connection.sendRequest('/system');
          
          //self.log('debug', `polling: IP Interfaces: ` + JSON.stringify(PlatformResponse));
          if (PlatformResponse.status === 'success' && PlatformResponse.response) {
            const info = PlatformResponse.response
            self.STATE.platform_info = JSON.stringify(info)
            updated = true;
            //self.STATE.serial_number = info.serial_number
            self.STATE.mac_address = info.mac_address
            updated = true;
            self.setVariableValues({
              // ipv4_address: info.serial_number,
              device_name: info.device_name,
            })

          } else {
            self.STATE.platform_info = JSON.stringify({ error: 'Health query failed' })
            updated = true;
          }
        }
        self.checkVariables()
        if (updated) {
          self.checkFeedbacks()
        }
        // Incrememnt counter
        self.STATE.NameCounter += 1
        self.STATE.NameCounter %= 10
        } catch (e) {
          // ensure any thrown error doesn't leave us stuck in busy state
          self.log('error', `polling: unhandled error in tick: ${e?.message || e}`)
        } finally {
          self._pollingBusy = false
        }
      }

			self.pollingInterval = setInterval(async () => {
        await self._doPollTick()
      }, self.config.polling_rate)
		}
	},
}
