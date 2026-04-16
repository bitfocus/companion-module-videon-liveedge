const { InstanceStatus } = require('@companion-module/base')
const http = require('http')

if (!process.__suppressBufferFileWarning) {
	process.__suppressBufferFileWarning = true
	process.on('warning', (warning) => {
		if (warning?.name === 'ExperimentalWarning' && String(warning.message || '').includes('buffer.File')) {
			return
		}

		console.warn(warning)
	})
}

class Max {
	constructor(instance, config) {
		this.instance = instance
		this.session = null
		this.updateConfig(config)
	}

	updateConfig(config) {
		this.config = config
		this.authRequired = Boolean(config.auth_required)
		this.authPassword = config.auth_password
		this.baseUrl = `http://${config.host}:${config.port}/v2`
		this.baseUrlSystem = `http://${config.host}:8091/v1`
		this.baseUrlCgi = `http://${config.host}/cgi-bin`
		this.baseUrlSystemMonitor = `http://${config.host}/cgi-bin/sys_monitor.cgi`
		this.baseUrlLive = `http://${config.host}/live`
	}

	get(path) {
		return this.request('api', path)
	}

	getSystem(path) {
		return this.request('system', path)
	}

	getLive(path) {
		return this.request('live', path)
	}

	getSystemMonitor(path = '') {
		return this.requestSystemMonitor(path)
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

	async authenticate() {
		const response = await fetch(`${this.baseUrl}/authenticator/login`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
			},
			body: new URLSearchParams({
				password_provided: this.authPassword,
			}),
		})

		const result = await response.json()
		if (result.login !== 'success') {
			this.session = null
			this.instance.updateStatus(InstanceStatus.ConnectionFailure, 'Failed to authenticate with password')
			return false
		}

		const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
		if (cookies.length !== 1) {
			this.session = null
			this.instance.log('error', `auth: Unexpected cookie response ${JSON.stringify(cookies)}`)
			return false
		}

		this.session = cookies[0]
		this.instance.log('info', 'auth: Successful authentication')
		return true
	}

	async request(target, path, options = {}) {
		const method = options.method || 'GET'
		const body = options.body
		const baseUrl =
			target === 'system'
				? this.baseUrlSystem
				: target === 'live'
				? this.baseUrlLive
				: target === 'cgi'
				? this.baseUrlCgi
				: this.baseUrl
		const url = `${baseUrl}${path}`

		try {
			let response = await fetch(url, this.buildFetchOptions(method, body))
			if (this.shouldRetryAuth(response.status)) {
				const authenticated = await this.authenticate()
				if (authenticated) {
					response = await fetch(url, this.buildFetchOptions(method, body))
				}
			}

			return await this.parseResponse(response, url)
		} catch (error) {
			this.instance.log('error', `api call failed for ${url}: ${String(error)}`)
			return {
				status: 'failed',
				response: String(error),
			}
		}
	}

	buildFetchOptions(method, body) {
		const headers = {}
		let requestBody

		if (this.session) {
			headers.Cookie = this.session
		}

		if (body !== undefined && body !== null && method !== 'DELETE') {
			headers['Content-Type'] = 'application/json'
			requestBody = JSON.stringify(body)
		}

		return {
			method,
			headers,
			body: requestBody,
		}
	}

	shouldRetryAuth(statusCode) {
		return this.authRequired && [401, 403, 404].includes(statusCode)
	}

	async parseResponse(response, url) {
		if (response.status === 204) {
			return { status: 'success', response: null }
		}

		if (!response.ok) {
			this.instance.log('error', `api call: ${url} returned ${response.status} ${response.statusText}`)
			return {
				status: 'failed',
				response: `Device returned ${response.status} ${response.statusText}`,
			}
		}

		const text = await response.text()
		if (!text) {
			return { status: 'success', response: null }
		}

		try {
			return {
				status: 'success',
				response: JSON.parse(text),
			}
		} catch (error) {
			this.instance.log('warn', `api call: non-JSON response from ${url}`)
			return {
				status: 'success',
				response: text,
			}
		}
	}

	async requestSystemMonitor(path) {
		const targetUrl = `${this.baseUrlSystemMonitor}${path}`

		return new Promise((resolve) => {
			try {
				const urlObj = new URL(targetUrl)
				const req = http.request(
					{
						hostname: urlObj.hostname,
						port: urlObj.port || 80,
						path: urlObj.pathname + urlObj.search,
						method: 'GET',
						insecureHTTPParser: true,
						headers: {
							Accept: '*/*',
						},
					},
					(res) => {
						let raw = ''
						res.setEncoding('utf8')
						res.on('data', (chunk) => {
							raw += chunk
						})
						res.on('end', () => {
							if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
								resolve({
									status: 'failed',
									response: `Device returned ${res.statusCode || 'unknown'} ${res.statusMessage || ''}`.trim(),
								})
								return
							}

							if (!raw) {
								resolve({ status: 'success', response: null })
								return
							}

							try {
								resolve({
									status: 'success',
									response: JSON.parse(raw),
								})
							} catch (error) {
								resolve({
									status: 'success',
									response: raw,
								})
							}
						})
					}
				)

				req.on('error', (error) => {
					resolve({
						status: 'failed',
						response: String(error),
					})
				})

				req.end()
			} catch (error) {
				resolve({
					status: 'failed',
					response: String(error),
				})
			}
		})
	}
}

module.exports = Max
