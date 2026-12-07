const http = require('http')

const DEFAULT_TIMEOUT_MS = 5000
/** System and health endpoints can be slow (about 4.5 s on Node firmware 13) and are polled rarely. */
const SLOW_TIMEOUT_MS = 15000
const SYSTEM_API_PORT = 8091
/** Videon Supervisor (newer firmware): system control and health on port 8080. */
const SUPERVISOR_PORT = 8080
const AUTH_RETRY_STATUSES = [401, 403, 404]

function failed(response) {
	return { status: 'failed', response: String(response) }
}

function describeError(error) {
	if (error?.name === 'TimeoutError') return 'Request timed out'
	if (error?.name === 'AbortError') return 'Request aborted'
	const cause = error?.cause?.code || error?.cause?.message
	return cause ? `${error.message} (${cause})` : String(error?.message || error)
}

/**
 * LiveEdge HTTP client. Every request resolves (never rejects) to
 * `{ status: 'success' | 'failed', response }`, is bounded by a timeout and is
 * aborted when the client is destroyed, so a dead host can never block a
 * reconfiguration.
 */
class Max {
	constructor(instance, config, options = {}) {
		this.instance = instance
		this.session = null
		this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
		this.slowTimeoutMs = Math.max(this.timeoutMs, options.slowTimeoutMs ?? SLOW_TIMEOUT_MS)
		this.supervisorPort = options.supervisorPort ?? SUPERVISOR_PORT
		this._abortController = new AbortController()
		this._authPromise = null
		this.updateConfig(config)
	}

	updateConfig(config) {
		const host = String(config.host || '').trim()
		this.config = config
		this.authRequired = Boolean(config.auth_required)
		this.authPassword = config.auth_password
		this.supervisorToken = String(config.supervisor_token || '').trim()
		this.baseUrls = {
			api: `http://${host}:${config.port}/v2`,
			system: `http://${host}:${SYSTEM_API_PORT}/v1`,
			supervisor: `http://${host}:${this.supervisorPort}/api/v1`,
			supervisorHardware: `http://${host}:${this.supervisorPort}/v1`,
			cgi: `http://${host}/cgi-bin`,
			live: `http://${host}/live`,
			sysMonitor: `http://${host}/cgi-bin/sys_monitor.cgi`,
		}
		this.baseUrl = this.baseUrls.api
	}

	/** Abort all in-flight requests. The client must not be used afterwards. */
	destroy() {
		this._abortController.abort()
	}

	get destroyed() {
		return this._abortController.signal.aborted
	}

	get(path, options = {}) {
		return this.request('api', path, options)
	}

	getSystem(path) {
		return this.request('system', path, { slow: true })
	}

	getLive(path) {
		return this.request('live', path)
	}

	getLiveBinary(path) {
		return this.request('live', path, { binary: true })
	}

	getSystemMonitor(path = '') {
		return this.requestSystemMonitor(path)
	}

	/** Videon Supervisor REST (`/api/v1`). Responses are `{ data, result }` envelopes. */
	getSupervisor(path) {
		return this.request('supervisor', path)
	}

	postSupervisor(path, body = {}) {
		return this.request('supervisor', path, { method: 'POST', body })
	}

	/** Supervisor's hardware health (`/v1/health`), which on a Max carries SoC temperature and power. */
	getSupervisorHardware(path) {
		return this.request('supervisorHardware', path)
	}

	getCgi(path) {
		return this.request('cgi', path)
	}

	put(path, body) {
		return this.request('api', path, { method: 'PUT', body })
	}

	post(path, body) {
		return this.request('api', path, { method: 'POST', body })
	}

	delete(path) {
		return this.request('api', path, { method: 'DELETE' })
	}

	/**
	 * Run `fn(signal)` with a signal that fires on timeout or when the client is
	 * destroyed (AbortSignal.any is not available on Node 18).
	 */
	async _withSignal(fn, timeoutMs = this.timeoutMs) {
		const parent = this._abortController.signal
		const controller = new AbortController()
		const onAbort = () => controller.abort(parent.reason)
		const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs)
		parent.addEventListener('abort', onAbort, { once: true })

		try {
			return await fn(controller.signal)
		} finally {
			clearTimeout(timer)
			parent.removeEventListener('abort', onAbort)
		}
	}

	/** Concurrent requests that hit an auth failure share one login attempt. */
	authenticate() {
		if (!this._authPromise) {
			this._authPromise = this._login().finally(() => {
				this._authPromise = null
			})
		}
		return this._authPromise
	}

	async _login() {
		try {
			const { response, result } = await this._withSignal(async (signal) => {
				const response = await fetch(`${this.baseUrl}/authenticator/login`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
					body: new URLSearchParams({ password_provided: this.authPassword || '' }),
					signal,
				})
				return { response, result: await response.json().catch(() => ({})) }
			})

			if (result.login !== 'success') {
				this.session = null
				this.instance.log('error', 'auth: Failed to authenticate with password')
				return false
			}

			const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
			if (cookies.length !== 1) {
				this.session = null
				this.instance.log('error', `auth: Unexpected cookie response (${cookies.length} cookies)`)
				return false
			}

			this.session = cookies[0]
			this.instance.log('info', 'auth: Successful authentication')
			return true
		} catch (error) {
			this.session = null
			if (!this.destroyed) this.instance.log('error', `auth: login failed: ${describeError(error)}`)
			return false
		}
	}

	async request(target, path, options = {}) {
		const method = options.method || 'GET'
		const url = `${this.baseUrls[target] ?? this.baseUrls.api}${path}`

		if (this.destroyed) {
			return failed('Connection closed')
		}

		const send = () =>
			this._withSignal(
				async (signal) => {
					const response = await fetch(url, this.buildFetchOptions(method, options.body, signal, target))
					if (this.shouldRetryAuth(response.status)) {
						await response.body?.cancel().catch(() => {})
						return { retryAuth: true }
					}
					return options.binary ? this.parseBinaryResponse(response, url) : this.parseResponse(response, url)
				},
				options.slow ? this.slowTimeoutMs : this.timeoutMs,
			)

		try {
			let result = await send()
			if (result.retryAuth) {
				result = (await this.authenticate()) ? await send() : failed('Authentication failed')
			}
			return result.retryAuth ? failed('Authentication rejected by device') : result
		} catch (error) {
			const message = describeError(error)
			if (!this.destroyed) this.instance.log('debug', `api call failed for ${method} ${url}: ${message}`)
			return failed(message)
		}
	}

	buildFetchOptions(method, body, signal, target = 'api') {
		const headers = {}
		let requestBody

		if (this.session) {
			headers.Cookie = this.session
		}

		if (this.supervisorToken && target.startsWith('supervisor')) {
			headers.Authorization = `Bearer ${this.supervisorToken}`
		}

		if (body !== undefined && body !== null && method !== 'DELETE') {
			headers['Content-Type'] = 'application/json'
			requestBody = JSON.stringify(body)
		}

		return {
			method,
			headers,
			body: requestBody,
			signal,
		}
	}

	shouldRetryAuth(statusCode) {
		return this.authRequired && AUTH_RETRY_STATUSES.includes(statusCode)
	}

	httpFailure(response, url) {
		this.instance.log('debug', `api call: ${url} returned ${response.status} ${response.statusText}`)
		return failed(`Device returned ${response.status} ${response.statusText}`.trim())
	}

	async parseBinaryResponse(response, url) {
		if (!response.ok) {
			return this.httpFailure(response, url)
		}

		return { status: 'success', response: Buffer.from(await response.arrayBuffer()) }
	}

	async parseResponse(response, url) {
		if (response.status === 204) {
			return { status: 'success', response: null }
		}

		if (!response.ok) {
			return this.httpFailure(response, url)
		}

		const text = await response.text()
		return { status: 'success', response: parseBody(text) }
	}

	/**
	 * The Node sys_monitor CGI emits headers that fetch rejects, so it is read with
	 * the tolerant legacy HTTP parser.
	 */
	requestSystemMonitor(path) {
		if (this.destroyed) {
			return Promise.resolve(failed('Connection closed'))
		}

		return new Promise((resolve) => {
			let settled = false
			const finish = (result) => {
				if (!settled) {
					settled = true
					resolve(result)
				}
			}

			try {
				const urlObj = new URL(`${this.baseUrls.sysMonitor}${path}`)
				const req = http.request(
					{
						hostname: urlObj.hostname,
						port: urlObj.port || 80,
						path: urlObj.pathname + urlObj.search,
						method: 'GET',
						insecureHTTPParser: true,
						headers: { Accept: '*/*' },
						timeout: this.slowTimeoutMs,
						signal: this._abortController.signal,
					},
					(res) => {
						let raw = ''
						res.setEncoding('utf8')
						res.on('data', (chunk) => {
							raw += chunk
						})
						res.on('error', (error) => finish(failed(describeError(error))))
						res.on('end', () => {
							if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
								finish(failed(`Device returned ${res.statusCode || 'unknown'} ${res.statusMessage || ''}`.trim()))
								return
							}

							finish({ status: 'success', response: parseBody(raw) })
						})
					},
				)

				req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { name: 'TimeoutError' })))
				req.on('error', (error) => finish(failed(describeError(error))))
				req.end()
			} catch (error) {
				finish(failed(describeError(error)))
			}
		})
	}
}

function parseBody(text) {
	if (!text) return null

	try {
		return JSON.parse(text)
	} catch {
		return text
	}
}

module.exports = Max
