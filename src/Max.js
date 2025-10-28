const { InstanceStatus } = require('@companion-module/base')
const http = require('http')

// Suppress Node v18 ExperimentalWarning for buffer.File (triggered by undici FormData when adding filename)
if (!process.__suppressBufferFileWarning) {
	process.__suppressBufferFileWarning = true
	process.on('warning', (w) => {
		if (w && w.name === 'ExperimentalWarning' && String(w.message || '').includes('buffer.File')) {
			return // swallow just this specific experimental warning
		}
		// forward any other warnings to stderr
		console.warn(w)
	})
}

class Max {
	constructor(instance, config) {
		this.instance = instance

		const apiHost = config.host
		const apiPort = config.port
		const sysAPIPort = 8091

		this.baseUrl = `http://${apiHost}:${apiPort}/v2`
		this.baseUrlSys = `http://${apiHost}:${sysAPIPort}/v1`
		this.baseUrlNodeSysMonit = `http://${apiHost}/cgi-bin/sys_monitor.cgi`
		this.auth_required = config.auth_required
		this.auth_password = config.auth_password
		this.session = null
	}

	async authenticate() {
		let requestUrl = this.baseUrl + '/authenticator/login'

		let requestOptions = {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
			},
			body: new URLSearchParams({
				password_provided: this.auth_password,
			}),
		}

		const response = await fetch(requestUrl, requestOptions)
		let result = await response.json()

		if (result.login == 'success') {
			let cookies = response.headers.getSetCookie()
			if (cookies.length == 1) {
				this.session = cookies[0]
				this.instance.log('info', 'auth: Successful Authentication')
			} else {
				this.instance.log('error', 'auth: Bad Cookies: ' + JSON.stringify(cookies))
			}
		} else {
			this.session = null
			this.instance.updateStatus(InstanceStatus.ConnectionFailure, 'Failed to authenticate with password')
		}
	}
	async sendRequest(cmd) {
		let requestUrl = this.baseUrl + cmd
		let requestOptions = {
			method: 'GET',
		}

		//this.instance.log('debug', 'url: ' + requestUrl)
		try {
			let response = await fetch(requestUrl, requestOptions)
			if (response.status == 404 && this.auth_required) {
				// in the case of a 404 with auth required most likely case is session expiry
				// reauthenticate and try again
				await this.authenticate()
				response = await fetch(requestUrl, requestOptions)
			}
			if (!response.ok) {
				this.instance.log('error', 'api call: bad response from device: ' + JSON.stringify(response))
				return {
					status: 'failed',
					response: 'Device returned a bad response: ' + response.statusText,
				}
			}
			// Handle empty or non-JSON responses
			const text = await response.text()
			let data = null
			if (text) {
				try {
					data = JSON.parse(text)
				} catch (e) {
					this.instance.log('warn', 'api call: response is not valid JSON: ' + text)
					data = text
				}
			}
			return {
				status: 'success',
				response: data,
			}
		} catch (err) {
			this.instance.log('error', 'api call: An error occured: ' + JSON.stringify(err))
			return {
				status: 'failed',
				response: String(err),
			}
		}
	}
	async sendSysRequest(cmd) {
		let requestUrl = this.baseUrlSys + cmd
		let requestOptions = {
			method: 'GET',
		}

		//this.instance.log('debug', 'url: ' + requestUrl)
		try {
			let response = await fetch(requestUrl, requestOptions)
			if (response.status == 404 && this.auth_required) {
				// in the case of a 404 with auth required most likely case is session expiry
				// reauthenticate and try again
				await this.authenticate()
				response = await fetch(requestUrl, requestOptions)
			}
			if (!response.ok) {
				this.instance.log('error', 'api call: bad response from device: ' + JSON.stringify(response))
				return {
					status: 'failed',
					response: 'Device returned a bad response: ' + response.statusText,
				}
			}
			// Handle empty or non-JSON responses
			const text = await response.text()
			let data = null
			if (text) {
				try {
					data = JSON.parse(text)
				} catch (e) {
					this.instance.log('warn', 'api call: response is not valid JSON: ' + text)
					data = text
				}
			}
			return {
				status: 'success',
				response: data,
			}
		} catch (err) {
			this.instance.log('error', 'api call: An error occured: ' + JSON.stringify(err))
			return {
				status: 'failed',
				response: String(err),
			}
		}
	}
	async sendSysMonit(cmd) {
		const targetUrl = this.baseUrlNodeSysMonit + cmd
		this.instance.log('debug', 'url: ' + targetUrl)

		return await new Promise((resolve) => {
			try {
				const urlObj = new URL(targetUrl)
				const options = {
					hostname: urlObj.hostname,
					port: urlObj.port || 80,
					path: urlObj.pathname + urlObj.search,
					method: 'GET',
					// Tolerate non‑RFC compliant headers from CGI
					insecureHTTPParser: true,
					headers: {
						'Accept': '*/*',
					},
				}

				const req = http.request(options, (res) => {
					let raw = ''
					res.setEncoding('utf8')
					res.on('data', (chunk) => (raw += chunk))
					res.on('end', () => {
						if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
							let data = null
							if (raw) {
								try {
									data = JSON.parse(raw)
								} catch (e) {
									this.instance.log('warn', 'api call: response is not valid JSON: ' + raw)
									data = raw
								}
							}
							return resolve({ status: 'success', response: data })
						} else {
							this.instance.log('error', 'api call: bad response from device: ' + res.statusCode)
							return resolve({
								status: 'failed',
								response: 'Device returned a bad response: ' + (res.statusMessage || res.statusCode),
							})
						}
					})
				})

				req.on('error', (err) => {
					this.instance.log('error', 'api call: An error occured: ' + String(err))
					return resolve({ status: 'failed', response: String(err) })
				})

				req.end()
			} catch (err) {
				this.instance.log('error', 'api call: An error occured: ' + String(err))
				return resolve({ status: 'failed', response: String(err) })
			}
		})
	}
	async sendCustomRequest(url, cmd, body, method) {
		let requestUrl = this.baseUrl + url + cmd

		/*var formBody = [];
		for (var property in body) {
			var encodedKey = encodeURIComponent(property);
			var encodedValue = encodeURIComponent(details[property]);
			formBody.push(encodedKey + "=" + encodedValue);
		}
		formBody = formBody.join("&");*/

		const bodyString = JSON.stringify(body)
		const contentLength = Buffer.byteLength(bodyString, 'utf8')
		let requestOptions = {
			method: method,
			headers: {
				'Content-Type': 'application/json',
				'Content-Length': contentLength,
			},
			body: bodyString,
		}


		try {
			//this.instance.log('info', 'url: ' + requestUrl)
			//this.instance.log('info', 'Options: ' + JSON.stringify(requestOptions, null, 2))
			//this.instance.log('info', 'Raw JSON body →\n' + requestOptions.body);
			let response = await fetch(requestUrl, requestOptions)
			if (response.status == 404 && this.auth_required) {
				// in the case of a 404 with auth required most likely case is session expiry
				// reauthenticate and try again
				await this.authenticate()
				response = await fetch(requestUrl, requestOptions)
			}
			// Handle 204 No Content as a successful empty response
			if (response.status === 204) {
				this.instance.log('info', 'api call: No Content (204), treating as success');
				return {
					status: 'success',
					response: null,
				};
			}
			if (!response.ok) {
				this.instance.log('error', 'api call: bad response from device: ' + JSON.stringify(response))
				return {
					status: 'failed',
					response: 'Device returned a bad response: ' + response.statusText,
				}
			}
			this.instance.log('info', `api call: response status ${response.status}`);
			const text = await response.text();
			this.instance.log('debug', 'api call: raw response text: ' + text);

			let data = null;
			if (text) {
				try {
					data = JSON.parse(text);
				} catch (e) {
					this.instance.log('warn', 'api call: response is not valid JSON: ' + text);
					data = text;
				}
			}

			return {
				status: 'success',
				response: data,
			};
		} catch (err) {
			this.instance.log('error', 'api call: An error occured: ' + JSON.stringify(err))
			return {
				status: 'failed',
				response: String(err),
			}
		}
	}
	async sendPost(url, jsonData = null, files = null) {
		// ensure available in both try/catch
  		let requestUrl = ''
		try {
			requestUrl = (typeof url === 'string' && /^https?:\/\//i.test(url)) ? url : (this.baseUrl + url)
			//this.instance.log('info', 'CPOST url: ' + requestUrl)

			let requestOptions = { method: 'POST' }
			if (files) {
				// Python-like behavior: accept Buffer/Blob/string; wrap Buffer into Blob and include filename & contentType
				const formData = new FormData()
				for (const key in files) {
					const f = files[key]
					if (f && typeof f === 'object' && 'value' in f) {
						const filename = f.filename || 'upload.bin'
						const contentType = f.contentType || 'application/octet-stream'

						let blob = null
						// Already a Blob/File
						if (typeof Blob !== 'undefined' && f.value instanceof Blob) {
							blob = f.value
						}
						// Buffer/Uint8Array -> Blob
						else if (Buffer.isBuffer(f.value) || f.value instanceof Uint8Array) {
							blob = new Blob([f.value], { type: contentType })
						}
						// String -> treat as text field
						else if (typeof f.value === 'string') {
							formData.append(key, f.value)
							continue
						}
						else {
							// Fallback: stringify unknown types
							formData.append(key, String(f.value))
							continue
						}

						// WHATWG FormData: value must be Blob/File/string; filename provided as 3rd arg
						formData.append(key, blob, filename)
					} else {
						// Backward-compat for simple scalar fields
						formData.append(key, String(files[key]))
					}
				}
				if (jsonData) {
					formData.append('json', JSON.stringify(jsonData))
				}
				requestOptions.body = formData
			} else if (jsonData) {
				const bodyString = JSON.stringify(jsonData)
				requestOptions.headers = { 'Content-Type': 'application/json' }
				requestOptions.body = bodyString
			}

			//this.instance.log('info', 'POST url: ' + requestUrl)
			let response = await fetch(requestUrl, requestOptions)
			if (!response.ok) {
				this.instance.log('error', 'HTTP POST request to ' + requestUrl + ' returned error: ' + response.status + ' ' + response.statusText)
				return { status: 'failed', response }
			}
			let data = null
			const text = await response.text()
			if (text) {
				try {
					data = JSON.parse(text)
				} catch (e) {
					data = text
				}
			}
			return { status: 'success', response: data }
		} catch (err) {
			this.instance.log('error', 'HTTP POST request to ' + requestUrl + ' failed: ' + String(err))
			return null
		}
	}
}

module.exports = Max
