# Changelog

## 2.2.0

- Presets reorganised into logical groups (Outputs, Inputs, Video/Audio Encoder, SCTE-35, Monitoring, Thumbnails, Mosaic, Device) using Bitfocus standard colours, with status feedbacks on output and input buttons.
- New **Output: Toggle** action and per-output toggle presets; SCTE-35 Cancel, power, On Air and Refresh presets.
- Reboot preset only fires after a 2 second hold.
- Actions and feedbacks renamed to a consistent "Area: Action" style (ids unchanged, existing buttons keep working).
- Outputs named with `sKiP` are now only excluded from the all-outputs actions, not when picked explicitly.
- Configuration labels and help text clarified; support link fixed.
- Help rewritten with example layouts; Node 22 runtime; removed unused dependencies.

## 2.1.5

- Companion 5: live thumbnails and Mosaic tiles show on new buttons. Companion 5 only sends the button size to buttons with the deprecated Image Buffers override, so the module now renders at a default size when none is given.

## 2.1.4

- Fixes SCTE-35 commands, which failed since 2.1.0 ("No SCTE35 encoder found"). Restores the input selector on the SCTE-35 action and adds an SCTE-35 Encoder selector (Auto picks the encoder on the selected input). With no input selected, the device's only SCTE-35 encoder is used.

## 2.1.3

- Actions that wouldn't change anything (for example starting an output that is already running) no longer re-send its configuration, which could restart it.
- A warning is logged when a device with two inputs is configured with the Node model.

## 2.1.2

- Max thumbnails and audio levels no longer depend on the Model setting: the module detects whether the device serves one shared file or one per input.

## 2.1.1

- Thumbnails, the Mosaic and audio levels work on Max (one file per input). Thumbnail and audio-threshold feedbacks gain an Input option; per-input audio variables and Input 1 presets added.

## 2.1.0

- IP/port changes apply immediately even when the old device is offline; automatic reconnect; request timeouts.
- Variables in action options are resolved; faster thumbnail tile rendering; stricter SCTE-35 validation before anything is sent.
