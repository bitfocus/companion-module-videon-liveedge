const { Regex } = require('@companion-module/base')
module.exports = {
	getConfigFields() {
		return [
			{
				type: 'static-text',
				id: 'info_module',
				width: 12,
				label: 'Information',
				value:
					'This module controls a Videon LiveEdge Max / Node appliance.  <a href="" target="_new">Max / Node Support</a>',
			},
			{
				type: 'textinput',
				id: 'host',
				width: 8,
				label: 'Target IP (required)',
				regex: Regex.IP,
			},
			{
				type: 'number',
				id: 'port',
				width: 6,
				label: 'Target Port (required)',
				default: '2020',
				regex: Regex.PORT,
			},
			{
				type: 'dropdown',
				id: 'model',
				label: 'Model',
				default: 'V0',
				choices: [
					{ id: 'V0', label: 'Node' },
					{ id: 'V1', label: 'Max V1' },
					{ id: 'V2', label: 'Max V2' },
				],
			},
			{
				type: 'static-text',
				id: 'info_polling',
				width: 12,
				label: 'Polling',
				value:
					'Enable polling for variables / feedback. The module will query the LiveEdge Local REST API periodically for the latest values.',
			},
			{
				type: 'checkbox',
				id: 'enable_polling',
				label: 'Enable Polling?',
				width: 4,
				default: true,
			},
			{
				type: 'dropdown',
				label: 'Polling Rate',
				id: 'polling_rate',
				isVisible: (configValues) => configValues.enable_polling === true,
				width: 8,
				default: 10000,
				choices: [
					{ id: 3000, label: '3000ms'},
					{ id: 5000, label: '5000ms' },
					{ id: 10000, label: '10000ms' },
					{ id: 30000, label: '30000ms' },
				],
			},
      {
        type: 'dropdown',
        label: 'Health Poll Cadence (ticks)',
        id: 'health_every_n',
        isVisible: (configValues) => configValues.enable_polling === true,
        width: 8,
        default: 10,
        choices: [
          { id: 1, label: 'Every tick (1)' },
          { id: 2, label: '2' },
          { id: 5, label: '5' },
          { id: 10, label: '10 (default)' },
          { id: 20, label: '20' },
          { id: 60, label: '60' },
          { id: 120, label: '120' },
        ],
        help: 'Number of polling ticks between health calls. Example: with 500 ms polling, 120 ≈ 60 s.'
      },
		]
	},
}
