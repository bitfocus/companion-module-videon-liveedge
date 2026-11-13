const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const moduleDir = path.resolve(__dirname, '..')

test('index.js starts under the Companion 1.12 permission sandbox', () => {
	// Companion runs node22 modules with --permission, readable only within the module folder.
	// Started without Companion, a healthy module gets as far as asking for its manifest.
	const result = spawnSync(
		process.execPath,
		['--permission', `--allow-fs-read=${moduleDir}/*`, path.join(moduleDir, 'index.js')],
		{ cwd: moduleDir, encoding: 'utf8', timeout: 20000 },
	)
	const output = `${result.stdout}\n${result.stderr}`

	assert.doesNotMatch(output, /ERR_ACCESS_DENIED|upgradeScripts must be an array/)
	assert.match(output, /missing MODULE_MANIFEST/)
})

test('upgrade scripts are an array of functions', () => {
	const upgrades = require('../src/upgrades')
	assert.ok(Array.isArray(upgrades))
	for (const script of upgrades) assert.equal(typeof script, 'function')
})
