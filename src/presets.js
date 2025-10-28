module.exports = function presets() {
	let self = this
	const presets = {}

	const { combineRgb } = require('@companion-module/base')

	const white = combineRgb(255, 255, 255)
	const black = combineRgb(0, 0, 0)
	const red = combineRgb(220, 53, 69)
	const green = combineRgb(0, 204, 0)
	const orange = combineRgb(255, 102, 0)
	const blue = combineRgb(0, 0, 255)

	// Add Enable All Outputs and Disable All Outputs buttons
	presets.enableAllOutputs = {
		type: 'button',
		category: 'Commands',
		name: 'Enable All Outputs',
		style: {
			//text: 'ENABLE\nALL OUTPUTS',
			size: '14',
			color: white,
			bgcolor: green,
		},
		steps: [
			{
				down: [
					{
						actionId: 'SetAllOutputs',
						options: {
							enableAll: true,
						},
					},
				],
				up: [],
			},
		],
		feedbacks: [],
	}

	presets.disableAllOutputs = {
		type: 'button',
		category: 'Commands',
		name: 'Disable All Outputs',
		style: {
			//text: 'DISABLE\nALL OUTPUTS',
			size: '14',
			color: white,
			bgcolor: red,
		},
		steps: [
			{
				down: [
					{
						actionId: 'SetAllOutputs',
						options: {
							enableAll: false,
						},
					},
				],
				up: [],
			},
		],
		feedbacks: [],
	}

	// Health Monitor preset
	presets.healthMonitor = {
		type: 'button',
		category: 'Monitoring',
		name: 'Health Monitor',
		style: {
			text: `$(${self.label}:healthInfoSomTemp) C \n`,
			size: '14',
			color: white,
			bgcolor: blue,
		},
		steps: [],
		feedbacks: [],
	}
	presets.IPMonitor = {
		type: 'button',
		category: 'Monitoring',
		name: 'IP Monitor',
		style: {
			text: `$(${self.label}:device_ip)`,
			size: '10',
			color: white,
			bgcolor: blue,
		},
		steps: [],
		feedbacks: [],
	}


	

	return presets
}
