# companion-module-videon-liveedge

A [Bitfocus Companion](https://bitfocus.io/companion) connection module for **Videon LiveEdge Max** and **LiveEdge Node** encoders. It uses the device's local REST API to control outputs, inputs, encoders and SCTE-35, and shows live thumbnails, audio levels and health on buttons.

User documentation is in [companion/HELP.md](companion/HELP.md); release notes are in [CHANGELOG.md](CHANGELOG.md).

## Development

Requires Node 22 and Yarn 1.

```bash
yarn install
yarn test        # unit tests (node:test, mocked device)
yarn lint        # ESLint
yarn format:check # verify Prettier formatting
yarn companion-module-check   # Bitfocus manifest and licence checks
yarn package     # builds videon-liveedge-<version>.tgz
```

`yarn live-check <ip> <V0|V1|V2>` exercises every action, feedback, variable and preset against a real device in dry-run mode: reads are real, writes are recorded but never sent.

### Layout

| Path                                                                       | Purpose                                                   |
| -------------------------------------------------------------------------- | --------------------------------------------------------- |
| `index.js`                                                                 | Companion entry point (`runEntrypoint`)                   |
| `src/Max.js`                                                               | HTTP client: timeouts, auth, cancellation on reconfigure  |
| `src/lifecycle.js`, `src/polling.js`                                       | Connect / reconnect, polling, thumbnails                  |
| `src/device.js`, `src/image.js`                                            | Device state, GET-mutate-PUT updates, thumbnail rendering |
| `src/actions.js`, `src/feedbacks.js`, `src/variables.js`, `src/presets.js` | Companion definitions                                     |
| `src/scte35.js`                                                            | SCTE-35 segmentation descriptor encode/decode             |
| `test/`                                                                    | Unit tests                                                |

## License

MIT, see [LICENSE](LICENSE).
