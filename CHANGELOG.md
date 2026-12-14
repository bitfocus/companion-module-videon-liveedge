# Changelog

## 2.4.0

- Videon Supervisor support (newer Node and Max firmware, port 8080): device name, serial, MAC, device type and firmware versions come from one fast call, and health from Supervisor's sensors.
- Node temperature now comes from the CPU package sensor, so Nodes on firmware 13 show a temperature again; a Max keeps its SoC temperature and power reading.
- New variables: device type, firmware and system version, health status and warnings, CPU temperature and CPU load.
- Reboot uses Supervisor where available. New actions: Restart Application (e.g. the encoder, without a reboot), Reset Settings, Factory Reset and Power Off; the last three only run when "I understand" is ticked.
- New presets: Restart Encoder (2 s hold), Reset Settings (5 s hold), CPU load and health status monitors.
- Optional Supervisor access token setting for units with sign-in turned on.
- A warning names the real device type when the Model setting doesn't match it.
- Older firmware without Supervisor keeps working through the previous endpoints.
- Preset groups now list in working order (1. Inputs, 2. Video, 3. Audio, 4. SCTE-35, 5. Outputs, 6. Device, 7. Monitoring, 8. Mosaic); Companion sorts groups A-Z, so each name starts with a number.
- Inputs: each input has a headed row with its signal, source buttons and live thumbnail. The signal key shows the selected connector (SDI, HDMI or test pattern) and a short format such as 1080p60.
- Audio encoder presets show a speaker with the codec (AAC or OPUS) and the encoder name at the top, like the video presets; the ±64 kbps presets are removed.
- Video encoders get +1 / −1 kbps presets alongside ±1 Mbps, and their keys show the encoder name (one line, in capitals) instead of its ID.
- Audio and SCTE-35 encoder keys also show the encoder name instead of its ID (the ID is used when an encoder has no name).
- Output names on keys wrap to at most two lines; the overall OUTPUTS key has its label in the icon.
- Monitoring: SCTE-35 monitors and decode tests move here; the device name fits on one line, CPU and health readouts sit higher and larger, health status is capitalised, and the audio monitor uses a speaker icon.
- Refresh shows REFRESH and Reset Settings shows HOLD FOR 5s.
- SCTE-35 Splice Insert presets for 15 s and 90 s, alongside 30 s and 60 s.
- Cycle Source shows small HDMI and SDI connectors joined by two matching curved arrows, and its text stays on one line under the icon.
- On Auto, an input shows the connector Auto picked (e.g. SDI) on the Cycle Source and Signal keys; the Auto source button stays lit. The input's video_input variable now names the connector in use.
- Thumbnails and Mosaic tiles show a NO INPUT card while an input has no signal, instead of freezing on the last picture; the live picture returns with the signal.
- SRT and Zixi output keys show "SRT" and "ZIXI" as lettering instead of the protocol logos, so nothing runs into the output name. Output names on output keys are top-justified: a one-line name starts on the same line as a two-line one.
- The module is listed in Companion as "Videon LiveEdge" (its display name was the module id).
- New variables: device_name_short, in_channel_N_format, in_channel_N_video_input_setting (the chosen source, e.g. Auto) and in_channel_N_audio_levels (each input's raw audio levels, which were stored but not published).
- A reboot or reset that the device doesn't answer (it goes down mid-request) is reported as requested, not as a failure.
- Encoder and output actions with nothing selected say so, instead of a misleading "does not expose bitrate" error.
- Encoder and input IDs (and HOLD) are drawn into the preset icons, centred at the top with space below the icon's outline, so they look the same in every Companion version; Companion's top-centred text is used until they're drawn.
- SCTE-35 monitor presets are labelled LAST CUE and SEGMENT, read "No cue yet" until the first cue, and show short readouts from the new `scte35_cue_short` / `scte35_segment_short` variables; the test buttons are labelled PPO START / PPO END. Long drawn labels shrink to fit. The monitor artwork is compact (label, small cue marker) so the readout has the lower part of the key. Drawn labels sit a little lower under the outline, readouts sit clear of the bottom edge, and Splice Insert no longer repeats its duration.
- A device with Supervisor stays on Supervisor through a reboot or a slow reply; only a "not found" or three failed checks in a row switch it to the older endpoints (previously one timeout did, for 10 minutes).
- Encoder and input IDs found while icons are still being drawn are drawn too, instead of staying as text.
- A refresh asked for by an action while a poll is running now runs as soon as that poll ends, so buttons update straight away.
- Inputs the device stops reporting are forgotten: no more thumbnail and audio requests or stale values for them.
- SCTE-35 Cancel also clears SEGMENT and the segmentation-type feedback.
- Options that accept variables no longer have a digits-only pattern, so a `$(variable)` isn't shown as invalid.
- List and object variables (input, output and encoder IDs and info) are published as JSON text.
- Removed unused password-login code.

## 2.3.0

- Configurable live-thumbnail refresh interval (default: 2 seconds), plus a 4 x 3 Mosaic feedback that renders a continuous input image, horizontal left/right audio meters and a subtle internal button-grid mask.
- Presets are built from what the device reports: every output (named or not), every video and audio encoder, and the inputs and sources each input supports (including Auto).
- A set of SCTE-35 presets per SCTE-35 encoder: PPO Start, PPO End, Splice Insert 30 s and 60 s (no pre-roll) and Cancel. No cue presets on devices without an SCTE-35 encoder.
- Glass-style icons on all control presets, with Videon, SRT and Zixi marks and the encoder or input number in the corner.
- Input actions follow the inputs and sources the device reports.
- Input and overall-status feedbacks gain a "Show status text" option.
- Node firmware 13: system info allows 15 s (the endpoint takes about 4.5 s), and health falls back to `/v1/health` now that the sys_monitor page is gone (that firmware reports no temperature).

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
