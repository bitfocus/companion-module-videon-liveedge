const INPUT_TYPE_LABELS = {
	input_sdi: 'SDI',
	input_hdmi: 'HDMI',
	input_tpg: 'TPG',
}

const MODEL_CAPABILITIES = {
	V0: {
		label: 'Node',
		healthSource: 'sysMonit',
		platformSource: 'legacySystem',
		inputTypesByHardware: {
			0: ['input_sdi', 'input_hdmi'],
		},
	},
	V1: {
		label: 'Max V1',
		healthSource: 'systemApi',
		platformSource: 'platformApi',
		inputTypesByHardware: {
			0: ['input_sdi', 'input_tpg'],
			1: ['input_sdi', 'input_hdmi', 'input_tpg'],
		},
	},
	V2: {
		label: 'Max V2',
		healthSource: 'systemApi',
		platformSource: 'platformApi',
		inputTypesByHardware: {
			0: ['input_sdi', 'input_tpg'],
			1: ['input_sdi', 'input_hdmi', 'input_tpg'],
		},
	},
}

const DEFAULT_MODEL = 'V0'

module.exports = {
	DEFAULT_MODEL,
	INPUT_TYPE_LABELS,
	MODEL_CAPABILITIES,
}
