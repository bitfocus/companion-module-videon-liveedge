/** [variableId, name] pairs. Ids are a public contract: do not rename without an upgrade script. */
const VARIABLES = [
	['module_version', 'Module Version'],
	['device_ip', 'Max / Node IP'],
	['in_channel_ids', 'Input Channels (IDs)'],
	['in_channel_0_detected_format', 'Channel 0 Detected Format'],
	['in_channel_1_detected_format', 'Channel 1 Detected Format'],
	['in_channel_0_format', 'Channel 0 Format (short, e.g. 1080p60)'],
	['in_channel_1_format', 'Channel 1 Format (short, e.g. 1080p60)'],
	['in_channel_0_ID', 'Channel 0 ID'],
	['in_channel_1_ID', 'Channel 1 ID'],
	['in_channel_0_info', 'In Channel 0 Info'],
	['in_channel_1_info', 'In Channel 1 Info'],
	['in_channel_0_video_input', 'In Channel 0 Video Input (in use; on Auto, the one Auto picked)'],
	['in_channel_1_video_input', 'In Channel 1 Video Input (in use; on Auto, the one Auto picked)'],
	['in_channel_0_video_input_setting', 'In Channel 0 Video Input Setting (e.g. Auto)'],
	['in_channel_1_video_input_setting', 'In Channel 1 Video Input Setting (e.g. Auto)'],
	['in_channel_0_detected', 'Channel 0 Detected'],
	['in_channel_1_detected', 'Channel 1 Detected'],
	['vid_encoder_ids', 'Video Encoders ID'],
	['vid_encoder_info', 'Video Encoders Info'],
	['aud_encoder_ids', 'Audio Encoders ID'],
	['aud_encoder_info', 'Audio Encoders Info'],
	['data_encoder_ids', 'Data Encoder ID'],
	['data_encoder_info', 'Data Encoders Info'],
	['out_stream_ids', 'Output Streams ID'],
	['out_streams_info', 'Out Streams Info'],
	['health_info', 'Health Info'],
	['healthInfoSomTemp', 'Health Temp'],
	['healthInfo12vW', 'Health Power'],
	['ip_info', 'IP Info'],
	['platform_info', 'Platform Info'],
	['mac_address', 'MAC Address'],
	['device_name', 'Device Name'],
	['device_name_short', 'Device Name (short, one line)'],
	['serial_number', 'Serial Number'],
	['device_type', 'Device Type'],
	['firmware_version', 'Firmware (Daemon) Version'],
	['system_version', 'System Version'],
	['health_status', 'Health Status'],
	['health_warnings', 'Health Warnings'],
	['cpu_temperature', 'CPU Temperature (°C)'],
	['cpu_percent', 'CPU Load (%)'],
	['scte35_decoded_raw', 'SCTE35 Decoded Raw'],
	['scte35_identifier', 'SCTE35 Identifier'],
	['scte35_last_command', 'SCTE35 Last Command'],
	['scte35_cue_short', 'SCTE35 Last Cue (short)'],
	['scte35_segment_short', 'SCTE35 Last Segmentation Type (short)'],
	['scte35_last_command_detail', 'SCTE35 Last Command Detail'],
	['scte35_segmentation_event_id_hex', 'SCTE35 Event ID Hex'],
	['scte35_segmentation_type_id', 'SCTE35 Segmentation Type ID'],
	['scte35_duration_seconds', 'SCTE35 Duration Seconds'],
	['scte35_upid_type', 'SCTE35 UPID Type'],
	['scte35_upid_hex', 'SCTE35 UPID Hex'],
	['scte35_segment_num', 'SCTE35 Segment Number'],
	['scte35_segments_expected', 'SCTE35 Segments Expected'],
	['scte35_delivery_not_restricted', 'SCTE35 Delivery Not Restricted'],
	['scte35_web_delivery_allowed', 'SCTE35 Web Delivery Allowed'],
	['scte35_no_regional_blackout', 'SCTE35 No Regional Blackout'],
	['scte35_archive_allowed', 'SCTE35 Archive Allowed'],
	['scte35_device_restrictions', 'SCTE35 Device Restrictions'],
	['audio_levels', 'Audio Levels Raw'],
	['audio_level_summary', 'Audio Level Summary'],
	['audio_level_ch1_db_200ms', 'Audio Level CH1 200ms dB'],
	['audio_level_ch2_db_200ms', 'Audio Level CH2 200ms dB'],
	['audio_level_ch1_db_5s', 'Audio Level CH1 5s dB'],
	['audio_level_ch2_db_5s', 'Audio Level CH2 5s dB'],
	['in_channel_0_audio_levels', 'Input 0 Audio Levels Raw'],
	['in_channel_0_audio_level_summary', 'Input 0 Audio Level Summary'],
	['in_channel_0_audio_level_ch1_db_200ms', 'Input 0 Audio Level CH1 200ms dB'],
	['in_channel_0_audio_level_ch2_db_200ms', 'Input 0 Audio Level CH2 200ms dB'],
	['in_channel_0_audio_level_ch1_db_5s', 'Input 0 Audio Level CH1 5s dB'],
	['in_channel_0_audio_level_ch2_db_5s', 'Input 0 Audio Level CH2 5s dB'],
	['in_channel_1_audio_levels', 'Input 1 Audio Levels Raw'],
	['in_channel_1_audio_level_summary', 'Input 1 Audio Level Summary'],
	['in_channel_1_audio_level_ch1_db_200ms', 'Input 1 Audio Level CH1 200ms dB'],
	['in_channel_1_audio_level_ch2_db_200ms', 'Input 1 Audio Level CH2 200ms dB'],
	['in_channel_1_audio_level_ch1_db_5s', 'Input 1 Audio Level CH1 5s dB'],
	['in_channel_1_audio_level_ch2_db_5s', 'Input 1 Audio Level CH2 5s dB'],
]

const VARIABLE_DEFINITIONS = VARIABLES.map(([variableId, name]) => ({ variableId, name }))

/** Variable values must be string, number or boolean: lists and objects are published as JSON text. */
function toVariableValue(value) {
	if (value === undefined || value === null) return undefined
	if (typeof value === 'object') return JSON.stringify(value)
	return value
}

module.exports = {
	updateVariableDefinitions() {
		this.setVariableDefinitions(VARIABLE_DEFINITIONS)
	},

	/** Publish only variables whose value changed since the last call (all of them after a reset). */
	checkVariables() {
		const last = this._lastVariableValues
		const changes = {}
		let changed = false

		for (const { variableId } of VARIABLE_DEFINITIONS) {
			const value = toVariableValue(this.STATE[variableId])
			if (last && last[variableId] === value) continue
			changes[variableId] = value
			changed = true
		}

		this._lastVariableValues = { ...last, ...changes }
		if (changed) this.setVariableValues(changes)
	},
}
