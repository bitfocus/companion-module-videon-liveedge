const INPUT_TYPE_LABELS = {
	input_sdi: 'SDI',
	input_hdmi: 'HDMI',
	input_tpg: 'TPG',
	input_auto: 'Auto',
}

const MODEL_CAPABILITIES = {
	V0: {
		label: 'Node',
		healthSource: 'sysMonit',
		platformSource: 'legacySystem',
		// Single-input devices serve /live/CurrentThumb.jpg and /live/audio_levels.json.
		perInputLiveFiles: false,
		inputTypesByHardware: {
			0: ['input_sdi', 'input_hdmi'],
		},
	},
	V1: {
		label: 'Max V1',
		healthSource: 'systemApi',
		platformSource: 'platformApi',
		// Multi-input devices append the in_channel_id: /live/CurrentThumb<id>.jpg, /live/audio_levels<id>.json.
		perInputLiveFiles: true,
		inputTypesByHardware: {
			0: ['input_sdi', 'input_tpg'],
			1: ['input_sdi', 'input_hdmi', 'input_tpg'],
		},
	},
	V2: {
		label: 'Max V2',
		healthSource: 'systemApi',
		platformSource: 'platformApi',
		// Multi-input devices append the in_channel_id: /live/CurrentThumb<id>.jpg, /live/audio_levels<id>.json.
		perInputLiveFiles: true,
		inputTypesByHardware: {
			0: ['input_sdi', 'input_tpg'],
			1: ['input_sdi', 'input_hdmi', 'input_tpg'],
		},
	},
}

const DEFAULT_MODEL = 'V0'

/** Returned by a resource mutator when there is nothing to write. */
const UPDATE_SKIPPED = Symbol('UPDATE_SKIPPED')

module.exports = {
	DEFAULT_MODEL,
	INPUT_TYPE_LABELS,
	MODEL_CAPABILITIES,
	UPDATE_SKIPPED,
}
