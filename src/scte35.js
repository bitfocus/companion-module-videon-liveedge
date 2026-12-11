function parseInteger(value, { base = 10, min = 0, max = Number.MAX_SAFE_INTEGER, fallback = 0 } = {}) {
	let parsed

	if (typeof value === 'number' && Number.isFinite(value)) {
		parsed = Math.trunc(value)
	} else {
		const normalized = String(value ?? '')
			.trim()
			.replace(/^0x/i, '')
		parsed = parseInt(normalized, base)
	}

	if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
		parsed = fallback
	}

	return Math.min(max, Math.max(min, parsed))
}

/** Strip whitespace and an optional 0x prefix, rejecting anything that is not whole hex bytes. */
function strictHex(value, label) {
	const hex = String(value ?? '')
		.replace(/\s+/g, '')
		.replace(/^0x/i, '')
	if (!/^[0-9a-f]*$/i.test(hex)) {
		throw new Error(`${label} must be hexadecimal`)
	}
	if (hex.length % 2 !== 0) {
		throw new Error(`${label} must contain whole bytes (even number of hex digits)`)
	}
	return hex.toUpperCase()
}

function toHexByte(value) {
	return value.toString(16).padStart(2, '0').toUpperCase()
}

function toHexBytes(value, bytes) {
	return value
		.toString(16)
		.padStart(bytes * 2, '0')
		.toUpperCase()
}

function buildDurationHex(seconds) {
	const value = Number(seconds || 0)
	if (!Number.isFinite(value) || value < 0) throw new Error('Segmentation duration must be a number of seconds')
	const ticks = Math.round(value * 90000)
	return toHexBytes(ticks, 5)
}

function buildSegmentationFlags({
	programSegmentation = true,
	includeDuration = false,
	deliveryNotRestricted = true,
	webDeliveryAllowed = false,
	noRegionalBlackout = false,
	archiveAllowed = true,
	deviceRestrictions = 3,
}) {
	let flags = 0

	if (programSegmentation) flags |= 0x80
	if (includeDuration) flags |= 0x40
	if (deliveryNotRestricted) {
		flags |= 0x20
		flags |= 0x1f
	} else {
		if (webDeliveryAllowed) flags |= 0x10
		if (noRegionalBlackout) flags |= 0x08
		if (archiveAllowed) flags |= 0x04
		flags |= parseInteger(deviceRestrictions, { min: 0, max: 3, fallback: 3 })
	}

	return toHexByte(flags)
}

function buildSegmentationDescriptor(options = {}) {
	const rawEventId = String(options.segmentationEventIdHex ?? '')
		.trim()
		.replace(/^0x/i, '')
	if (!/^[0-9a-f]{0,8}$/i.test(rawEventId)) {
		throw new Error('Segmentation event ID must be up to 8 hex digits')
	}
	const eventIdHex = rawEventId.padStart(8, '0').toUpperCase()
	const flags1 = '7F'
	const includeDuration = Boolean(options.includeDuration)
	const flags2 = buildSegmentationFlags({
		programSegmentation: true,
		includeDuration,
		deliveryNotRestricted: options.deliveryNotRestricted !== false,
		webDeliveryAllowed: options.webDeliveryAllowed === true,
		noRegionalBlackout: options.noRegionalBlackout === true,
		archiveAllowed: options.archiveAllowed !== false,
		deviceRestrictions: options.deviceRestrictions,
	})

	const durationHex = includeDuration ? buildDurationHex(options.durationSeconds) : ''
	const upidTypeHex = toHexByte(parseInteger(options.segmentationUpidType, { base: 16, max: 0xff, fallback: 0x08 }))
	const upidHex = strictHex(options.segmentationUpidHex, 'Segmentation UPID')
	if (upidHex.length / 2 > 0xff) {
		throw new Error('Segmentation UPID must be at most 255 bytes')
	}
	const upidLengthHex = toHexByte(upidHex.length / 2)
	const segmentationTypeIdHex = toHexByte(
		parseInteger(options.segmentationTypeId, { base: 16, max: 0xff, fallback: includeDuration ? 0x34 : 0x35 }),
	)
	const segmentNumHex = toHexByte(parseInteger(options.segmentNum, { min: 0, max: 255, fallback: 2 }))
	const segmentsExpectedHex = toHexByte(parseInteger(options.segmentsExpected, { min: 0, max: 255, fallback: 0 }))

	const body = `43554549${eventIdHex}${flags1}${flags2}${durationHex}${upidTypeHex}${upidLengthHex}${upidHex}${segmentationTypeIdHex}${segmentNumHex}${segmentsExpectedHex}`
	const descriptorLengthHex = toHexByte(body.length / 2)

	return `02${descriptorLengthHex}${body}`
}

function decodeSegmentationDescriptorHex(hex) {
	const payload = strictHex(hex, 'Descriptor')
	if (payload.length < 4 || payload.slice(0, 2) !== '02') {
		throw new Error('Descriptor must start with tag 0x02')
	}

	const descriptorLength = parseInt(payload.slice(2, 4), 16)
	const expectedLength = descriptorLength * 2
	const body = payload.slice(4)
	if (body.length !== expectedLength) {
		throw new Error(`Descriptor length mismatch: expected ${descriptorLength} bytes, found ${body.length / 2}`)
	}

	let offset = 0
	const read = (bytes) => {
		const value = body.slice(offset, offset + bytes * 2)
		offset += bytes * 2
		return value
	}

	const identifier = read(4)
	const segmentationEventIdHex = read(4)
	read(1)
	const flagsHex = read(1)
	const flags = parseInt(flagsHex, 16)
	const includeDuration = (flags & 0x40) !== 0
	const deliveryNotRestricted = (flags & 0x20) !== 0
	const durationHex = includeDuration ? read(5) : ''
	const segmentationUpidType = read(1)
	const segmentationUpidLength = parseInt(read(1), 16)
	const segmentationUpidHex = read(segmentationUpidLength)
	const segmentationTypeId = read(1)
	const segmentNum = parseInt(read(1), 16)
	const segmentsExpected = parseInt(read(1), 16)
	if (offset > body.length || Number.isNaN(segmentsExpected)) {
		throw new Error('Descriptor is truncated')
	}

	return {
		descriptorTag: '02',
		descriptorLength,
		identifier,
		segmentationEventIdHex,
		programSegmentationFlag: (flags & 0x80) !== 0,
		includeDuration,
		deliveryNotRestricted,
		webDeliveryAllowed: !deliveryNotRestricted && (flags & 0x10) !== 0,
		noRegionalBlackout: !deliveryNotRestricted && (flags & 0x08) !== 0,
		archiveAllowed: deliveryNotRestricted ? true : (flags & 0x04) !== 0,
		deviceRestrictions: deliveryNotRestricted ? 3 : flags & 0x03,
		durationTicks: includeDuration ? parseInt(durationHex, 16) : null,
		durationSeconds: includeDuration ? parseInt(durationHex, 16) / 90000 : null,
		segmentationUpidType,
		segmentationUpidLength,
		segmentationUpidHex,
		segmentationTypeId,
		segmentNum,
		segmentsExpected,
	}
}

function describeSegmentationType(segmentationTypeId) {
	const normalized = String(segmentationTypeId || '').toUpperCase()
	const descriptions = {
		10: 'Program Start',
		11: 'Program End',
		22: 'Break Start',
		23: 'Break End',
		30: 'Provider Advertisement Start',
		31: 'Provider Advertisement End',
		32: 'Distributor Advertisement Start',
		33: 'Distributor Advertisement End',
		34: 'Provider Placement Opportunity Start',
		35: 'Provider Placement Opportunity End',
		36: 'Distributor Placement Opportunity Start',
		37: 'Distributor Placement Opportunity End',
		38: 'Provider Overlay Placement Opportunity Start',
		39: 'Provider Overlay Placement Opportunity End',
	}

	return descriptions[normalized] || 'Unknown'
}

/** Short form for small displays (button readouts), e.g. '34' -> 'PPO Start'. */
function shortSegmentationType(segmentationTypeId) {
	const normalized = String(segmentationTypeId || '').toUpperCase()
	const short = {
		10: 'Program Start',
		11: 'Program End',
		22: 'Break Start',
		23: 'Break End',
		30: 'Ad Start',
		31: 'Ad End',
		32: 'Dist Ad Start',
		33: 'Dist Ad End',
		34: 'PPO Start',
		35: 'PPO End',
		36: 'DPO Start',
		37: 'DPO End',
		38: 'Overlay Start',
		39: 'Overlay End',
	}
	return short[normalized] || `Type ${normalized}`
}

module.exports = {
	buildSegmentationDescriptor,
	decodeSegmentationDescriptorHex,
	describeSegmentationType,
	shortSegmentationType,
}
