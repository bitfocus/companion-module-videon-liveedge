import { generateEslintConfig } from '@companion-module/tools/eslint/config.mjs'

const baseConfig = await generateEslintConfig({
	ignores: ['pkg/**'],
})

export default [
	...baseConfig,
	{
		files: ['**/*.js'],
		languageOptions: { sourceType: 'commonjs' },
	},
	{
		files: ['**/*.mjs'],
		languageOptions: { sourceType: 'module' },
	},
	{
		// Tests and the live-check tool are developer utilities, not shipped code.
		files: ['test/**/*.js', 'testing/**/*.js', 'scripts/**/*.mjs'],
		rules: { 'n/no-unpublished-require': 'off', 'n/no-unpublished-import': 'off', 'n/no-process-exit': 'off' },
	},
]
