const { Regex } = require('@companion-module/base')

// Field ids are stored in users' configs: rename only with an upgrade script.
module.exports = {
	getConfigFields() {
		return [
			{
				type: 'static-text',
				id: 'info_module',
				width: 12,
				label: 'Information',
				value:
					'Controls a Videon LiveEdge Max or Node over its local REST API. <a href="https://support.videonlabs.com/hc/en-us" target="_blank">Videon Support</a>',
			},
			{
				type: 'textinput',
				id: 'host',
				width: 8,
				label: 'Device IP Address',
				tooltip: 'Can be changed at any time; the module reconnects to the new address immediately.',
				regex: Regex.IP,
			},
			{
				type: 'number',
				id: 'port',
				width: 4,
				label: 'API Port',
				tooltip: 'Port of the LiveEdge REST API (default 2020).',
				default: 2020,
				min: 1,
				max: 65535,
			},
			{
				type: 'dropdown',
				id: 'model',
				width: 6,
				label: 'Model',
				tooltip: 'Max units with two inputs need Max V1 or Max V2 for health data and Input 1 actions.',
				default: 'V0',
				choices: [
					{ id: 'V0', label: 'LiveEdge Node' },
					{ id: 'V1', label: 'LiveEdge Max V1' },
					{ id: 'V2', label: 'LiveEdge Max V2' },
				],
			},
			{
				type: 'textinput',
				id: 'supervisor_token',
				width: 12,
				label: 'Supervisor Access Token (optional)',
				tooltip:
					'Only needed when sign-in is turned on in Videon Supervisor (newer firmware). Create a personal access token with the operator or admin role in the Supervisor web page and paste it here.',
				default: '',
			},
			{
				type: 'static-text',
				id: 'info_polling',
				width: 12,
				label: 'Polling',
				value: 'Polls the device for variables and feedbacks. Actions always refresh state immediately afterwards.',
			},
			{
				type: 'checkbox',
				id: 'enable_polling',
				label: 'Enable Polling',
				width: 4,
				default: true,
			},
			{
				type: 'dropdown',
				label: 'Polling Interval',
				id: 'polling_rate',
				isVisible: (configValues) => configValues.enable_polling === true,
				width: 8,
				default: 10000,
				choices: [
					{ id: 3000, label: '3 seconds' },
					{ id: 5000, label: '5 seconds' },
					{ id: 10000, label: '10 seconds (default)' },
					{ id: 30000, label: '30 seconds' },
				],
			},
			{
				type: 'dropdown',
				label: 'Health Check Every',
				id: 'health_every_n',
				isVisible: (configValues) => configValues.enable_polling === true,
				width: 8,
				default: 10,
				tooltip:
					'How many polls between temperature, power and platform checks. 10 polls at 10 seconds = every 100 seconds.',
				choices: [
					{ id: 1, label: 'Every poll' },
					{ id: 2, label: '2 polls' },
					{ id: 5, label: '5 polls' },
					{ id: 10, label: '10 polls (default)' },
					{ id: 20, label: '20 polls' },
					{ id: 60, label: '60 polls' },
					{ id: 120, label: '120 polls' },
				],
			},
			{
				type: 'static-text',
				id: 'info_thumbnail',
				width: 12,
				label: 'Thumbnails',
				value: 'Downloads the live input thumbnail for the thumbnail and Mosaic feedbacks.',
			},
			{
				type: 'checkbox',
				id: 'enable_thumbnail_polling',
				label: 'Enable Thumbnails',
				width: 4,
				default: true,
			},
			{
				type: 'dropdown',
				label: 'Thumbnail Interval',
				id: 'thumbnail_update_rate',
				isVisible: (configValues) => configValues.enable_thumbnail_polling === true,
				width: 8,
				default: 2000,
				choices: [
					{ id: 1000, label: '1 second' },
					{ id: 2000, label: '2 seconds (default)' },
					{ id: 5000, label: '5 seconds' },
					{ id: 10000, label: '10 seconds' },
					{ id: 30000, label: '30 seconds' },
				],
			},
		]
	},
}
