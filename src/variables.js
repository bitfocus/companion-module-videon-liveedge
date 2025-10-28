module.exports = {
	updateVariableDefinitions() {
		this.setVariableDefinitions([
			{
				name: `Max / Node IP`,
				variableId: `device_ip`,
			},
			{
				name: `Input Channels (IDs)`,
				variableId: `in_channel_ids`,
			},
			{
				name: `Channel 0 Detected Format`,
				variableId: `in_channel_0_detected_format`,
			},
			{
				name: `Channel 1 Detected Format`,
				variableId: `in_channel_1_detected_format`,
			},
			{
				name: `Channel 0 ID`,
				variableId: `in_channel_0_ID`,
			},
			{
				name: `Channel 1 ID`,
				variableId: `in_channel_1_ID`,
			},
			{
				name: `In Channel 0 Info`,
				variableId: `in_channel_0_info`,
			},
			{
				name: `In Channel 1 Info`,
				variableId: `in_channel_1_info`,
			},
			{
				name: `In Channel 0 Video Input`,
				variableId: `in_channel_0_video_input`,
			},
			{
				name: `In Channel 1 Video Input`,
				variableId: `in_channel_1_video_input`,
			},
			{
				name: `Channel 0 Detected`,
				variableId: `in_channel_0_detected`,
			},
			{
				name: `Channel 1 Detected`,
				variableId: `in_channel_1_detected`,
			},
			{
				name: `Video Encoders ID`,
				variableId: `vid_encoder_ids`,
			},
			{
				name: `Video Encoders Info`,
				variableId: `vid_encoder_info`,
			},
			{
				name: `Audio Encoders ID`,
				variableId: `aud_encoder_ids`,
			},
			{
				name: `Audio EncodersInfo`,
				variableId: `aud_encoder_info`,
			},
			{
				name: `Data Encoder ID`,
				variableId: `data_encoder_ids`,
			},
			{
				name: `Data Encoders Info`,
				variableId: `data_encoder_info`,
			},
			{
				name: `Output Streams ID`,
				variableId: `out_stream_ids`,
			},
			{
				name: `Out Streams Info`,
				variableId: `out_streams_info`,
			},
			{
				name: `Health Info`,
				variableId: `health_info`,
			},
			{
				name: `Health Temp`,
				variableId: `healthInfoSomTemp`,
			},
			{
				name: `Health Power`,
				variableId: `healthInfo12vW`,
			},
			{
				name: `IP Info`,
				variableId: `ip_info`,
			},
			{
				name: `MAC Address`,
				variableId: `mac_address`,
			},
			{
				name: `Device Name`,
				variableId: `device_name`,
			},
			{
				name: `Serial Number`,
				variableId: `serial_number`,
			},


		])
	},

	checkVariables() {
		let self = this
		self.setVariableValues(self.STATE)
	},
}
