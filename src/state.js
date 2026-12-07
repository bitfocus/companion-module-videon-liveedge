/** Device state. Keys that match a variable id are published as Companion variables. */
function createInitialState() {
	return {
		device_ip: '',
		in_channel_ids: [],
		out_stream_ids: [],
		out_streams_info: [],
		vid_encoder_ids: [],
		vid_encoder_info: [],
		aud_encoder_ids: [],
		aud_encoder_info: [],
		data_encoder_ids: [],
		data_encoder_info: [],
		// Shown on the SCTE-35 monitor presets until the first cue is sent or decoded.
		scte35_last_command: 'No cue yet',
		scte35_last_command_detail: '',
		scte35_segmentation_type_id: 'No cue yet',
		scte35_segmentation_event_id_hex: '',
		scte35_cue_short: 'No cue yet',
		scte35_segment_short: 'No cue yet',
	}
}

module.exports = {
	createInitialState,
}
