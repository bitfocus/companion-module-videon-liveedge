function createInitialState() {
	return {
		recorder_status_value: 0,
		recorder_status: 'eRRSUninitialized',
		stream_status_value: 0,
		stream_status: 'eRRSUninitialized',
		storage_media_available: 0,
		beer_goggles: 'No Beer...',
		NameCounter: 0,
		RecordingProfileNames: Array.from({ length: 10 }, (_, i) => `${i + 1}`),
		StreamingProfileNames: Array.from({ length: 10 }, (_, i) => `${i + 1}`),
		LayoutNames: Array.from({ length: 10 }, (_, i) => `Layout ${i + 1}`),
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
