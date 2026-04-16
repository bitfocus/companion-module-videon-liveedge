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
				name: `Platform Info`,
				variableId: `platform_info`,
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
			{
				name: `SCTE35 Decoded Raw`,
				variableId: `scte35_decoded_raw`,
			},
			{
				name: `SCTE35 Identifier`,
				variableId: `scte35_identifier`,
			},
			{
				name: `SCTE35 Last Command`,
				variableId: `scte35_last_command`,
			},
			{
				name: `SCTE35 Last Command Detail`,
				variableId: `scte35_last_command_detail`,
			},
			{
				name: `SCTE35 Event ID Hex`,
				variableId: `scte35_segmentation_event_id_hex`,
			},
			{
				name: `SCTE35 Segmentation Type ID`,
				variableId: `scte35_segmentation_type_id`,
			},
			{
				name: `SCTE35 Duration Seconds`,
				variableId: `scte35_duration_seconds`,
			},
			{
				name: `SCTE35 UPID Type`,
				variableId: `scte35_upid_type`,
			},
			{
				name: `SCTE35 UPID Hex`,
				variableId: `scte35_upid_hex`,
			},
			{
				name: `SCTE35 Segment Number`,
				variableId: `scte35_segment_num`,
			},
			{
				name: `SCTE35 Segments Expected`,
				variableId: `scte35_segments_expected`,
			},
			{
				name: `SCTE35 Delivery Not Restricted`,
				variableId: `scte35_delivery_not_restricted`,
			},
			{
				name: `SCTE35 Web Delivery Allowed`,
				variableId: `scte35_web_delivery_allowed`,
			},
			{
				name: `SCTE35 No Regional Blackout`,
				variableId: `scte35_no_regional_blackout`,
			},
			{
				name: `SCTE35 Archive Allowed`,
				variableId: `scte35_archive_allowed`,
			},
			{
				name: `SCTE35 Device Restrictions`,
				variableId: `scte35_device_restrictions`,
			},
			{
				name: `Audio Levels Raw`,
				variableId: `audio_levels`,
			},
			{
				name: `Audio Level Summary`,
				variableId: `audio_level_summary`,
			},
			{
				name: `Audio Level CH1 200ms dB`,
				variableId: `audio_level_ch1_db_200ms`,
			},
			{
				name: `Audio Level CH2 200ms dB`,
				variableId: `audio_level_ch2_db_200ms`,
			},
			{
				name: `Audio Level CH1 5s dB`,
				variableId: `audio_level_ch1_db_5s`,
			},
			{
				name: `Audio Level CH2 5s dB`,
				variableId: `audio_level_ch2_db_5s`,
			},
		])
	},

	checkVariables() {
		let self = this
		self.setVariableValues(self.STATE)
	},
}
