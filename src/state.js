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
	}
}

module.exports = {
	createInitialState,
}
