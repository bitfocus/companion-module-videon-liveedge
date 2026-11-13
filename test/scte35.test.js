const test = require('node:test')
const assert = require('node:assert/strict')
const { buildSegmentationDescriptor, decodeSegmentationDescriptorHex } = require('../src/scte35')

const LEGACY_START = '021c435545494800008e7fcf00005265c008080000000000000000340200'
const LEGACY_END = '0217435545494800008E7F9F08080000000000000000350200'

test('decodes the legacy PPO blobs', () => {
	const start = decodeSegmentationDescriptorHex(LEGACY_START)
	assert.equal(start.identifier, '43554549')
	assert.equal(start.segmentationEventIdHex, '4800008E')
	assert.equal(start.segmentationTypeId, '34')
	assert.equal(start.durationSeconds, 60)

	const end = decodeSegmentationDescriptorHex(LEGACY_END)
	assert.equal(end.segmentationTypeId, '35')
	assert.equal(end.includeDuration, false)
})

test('build/decode round trip preserves every field', () => {
	const options = {
		segmentationEventIdHex: 'DEADBEEF',
		includeDuration: true,
		durationSeconds: 12.5,
		deliveryNotRestricted: false,
		webDeliveryAllowed: true,
		noRegionalBlackout: false,
		archiveAllowed: true,
		deviceRestrictions: '1',
		segmentationUpidType: '0C',
		segmentationUpidHex: 'a1b2c3',
		segmentationTypeId: '36',
		segmentNum: 4,
		segmentsExpected: 9,
	}
	const decoded = decodeSegmentationDescriptorHex(buildSegmentationDescriptor(options))

	assert.equal(decoded.segmentationEventIdHex, 'DEADBEEF')
	assert.equal(decoded.durationSeconds, 12.5)
	assert.equal(decoded.deliveryNotRestricted, false)
	assert.equal(decoded.webDeliveryAllowed, true)
	assert.equal(decoded.noRegionalBlackout, false)
	assert.equal(decoded.archiveAllowed, true)
	assert.equal(decoded.deviceRestrictions, 1)
	assert.equal(decoded.segmentationUpidType, '0C')
	assert.equal(decoded.segmentationUpidHex, 'A1B2C3')
	assert.equal(decoded.segmentationTypeId, '36')
	assert.equal(decoded.segmentNum, 4)
	assert.equal(decoded.segmentsExpected, 9)
})

test('rejects malformed input', () => {
	assert.throws(() => decodeSegmentationDescriptorHex('03' + LEGACY_START.slice(2)), /tag 0x02/)
	assert.throws(() => decodeSegmentationDescriptorHex(LEGACY_START.slice(0, -2)), /length mismatch|whole bytes/)
	assert.throws(() => decodeSegmentationDescriptorHex(LEGACY_START.replace('c0', 'zz')), /hexadecimal/)
	assert.throws(() => buildSegmentationDescriptor({ segmentationUpidHex: 'ABC' }), /whole bytes/)
	assert.throws(() => buildSegmentationDescriptor({ segmentationEventIdHex: '123456789' }), /8 hex digits/)
})
