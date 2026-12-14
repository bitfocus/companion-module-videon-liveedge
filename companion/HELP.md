## Videon LiveEdge

Control and monitor **Videon LiveEdge Max** and **LiveEdge Node** encoders over their local REST API: start and stop outputs, switch inputs, change encoder settings, send SCTE-35 cues, and show live input thumbnails, audio levels and device health on your buttons.

For firmware and hardware support see the [Videon Support Center](https://support.videonlabs.com/).

### Setup

| Setting                 | Notes                                                                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Device IP Address       | The LiveEdge's IP address. It can be changed at any time, even while the old address is offline.                                                                                    |
| API Port                | Normally `2020`.                                                                                                                                                                    |
| Model                   | **LiveEdge Node**, **Max V1** or **Max V2**. Max units must use a Max model for health data and Input 1 actions.                                                                    |
| Polling                 | How often outputs, inputs, encoders and audio levels are read (default every 10 s). Actions refresh state straight away.                                                            |
| Health Check Every      | How many polls between temperature, power and platform checks.                                                                                                                      |
| Thumbnails              | Downloads the live input picture for the thumbnail and Mosaic feedbacks (default every 2 s).                                                                                        |
| Supervisor Access Token | Optional. Only needed when sign-in is turned on in Videon Supervisor (newer firmware): create a personal access token (operator or admin) on the Supervisor page and paste it here. |

If the device can't be reached, the module keeps retrying in the background and comes online by itself. Three failed polls in a row show a connection failure; the next successful poll clears it.

### Actions

| Action                                                                             | What it does                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Output: Start / Stop / Toggle                                                      | Starts, stops or toggles one output.                                                                                                                                                           |
| Output: Enable / Disable                                                           | Sets one output on or off from a checkbox.                                                                                                                                                     |
| Outputs: Start / Stop All, Toggle All                                              | Acts on every output. Thumbnail outputs, and outputs whose name contains `sKiP`, are left alone.                                                                                               |
| Input 0/1: Set Source, Toggle Source                                               | Selects SDI, HDMI or the test pattern (TPG), or cycles through them.                                                                                                                           |
| Video Encoder: Set / Adjust Bitrate, Bitrate Mode, Latency Mode, Keyframe Interval | Changes the selected video encoder.                                                                                                                                                            |
| Audio Encoder: Set / Adjust Bitrate, Bitrate Mode                                  | Changes the selected audio encoder.                                                                                                                                                            |
| SCTE-35: Send Command                                                              | Splice Insert, Provider Placement Opportunity Start / End, or Cancel. Pick the input or a specific SCTE-35 encoder; Auto uses the encoder on the selected input.                               |
| SCTE-35: Decode Descriptor                                                         | Decodes a segmentation descriptor into the SCTE-35 variables (useful for testing).                                                                                                             |
| Device: Refresh Now                                                                | Reads the device's state immediately.                                                                                                                                                          |
| Device: Reboot                                                                     | Reboots the LiveEdge. All outputs stop until it is back.                                                                                                                                       |
| Device: Restart Application                                                        | Restarts one application without rebooting, e.g. `videon-daemon` (the encoder). Newer firmware only.                                                                                           |
| Device: Reset Settings / Factory Reset / Power Off                                 | Newer firmware only, and only when **I understand** is ticked. Reset Settings keeps the name and network; Factory Reset erases everything; Power Off needs someone on site to turn it back on. |

Text fields that accept variables (bitrates, SCTE-35 fields, thresholds) can use `$(...)` variables.

### Feedbacks

| Feedback                                   | Shows                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| Output: Status                             | True when an output is Off, Pending, Running or in Error.              |
| Output: Error                              | True when an enabled output reports an error.                          |
| Outputs: Any Running                       | True when any output is running ("on air").                            |
| Outputs: Overall Status                    | All Outputs Running, All Outputs Off, Mixed State or No Outputs.       |
| Input: Signal Detected                     | Green with a signal, red without.                                      |
| Input: Source Selected / Source and Format | The selected source and detected format.                               |
| Audio: Level Above Threshold               | True when the chosen channel is above a dB level.                      |
| Thumbnail: Live Image                      | The live picture of the chosen input; NO INPUT while it has no signal. |
| Thumbnail: Mosaic Tile                     | One tile of a 4 x 3 picture wall, with audio meters below the picture. |
| SCTE-35: Last Segmentation Type            | True when the last cue sent or decoded matches the chosen type.        |

On a Max, the thumbnail and audio feedbacks have an **Input** option for each input.

### Variables

Device: `device_ip`, `device_name`, `serial_number`, `mac_address`, `healthInfoSomTemp` (°C), `healthInfo12vW` (W, Max), `module_version`.
System (newer firmware): `device_type`, `firmware_version`, `system_version`, `health_status`, `health_warnings`, `cpu_temperature`, `cpu_percent`.
Inputs: `in_channel_0_format` (e.g. 1080p60), `in_channel_0_detected_format`, `in_channel_0_video_input` (the connector in use; on Auto, the one Auto picked), `in_channel_0_video_input_setting` (the chosen source, e.g. Auto), `in_channel_0_detected` (and `in_channel_1_…` on Max).
Device: `device_name_short` (the name cut to fit one line).
Audio: `audio_levels` (raw JSON), `audio_level_summary`, `audio_level_ch1_db_200ms`, `audio_level_ch2_db_5s` and per input `in_channel_1_audio_levels`, `in_channel_1_audio_level_summary` etc.
SCTE-35: `scte35_cue_short` and `scte35_segment_short` (short forms for buttons, "No cue yet" until the first cue), `scte35_last_command`, `scte35_last_command_detail`, `scte35_segmentation_type_id`, `scte35_segmentation_event_id_hex`, `scte35_duration_seconds` and more.
Outputs and encoders: `out_stream_ids`, `out_streams_info`, `vid_encoder_info`, `aud_encoder_info` (JSON, for advanced use).

### Presets

Presets appear once the module has connected and are rebuilt whenever the device's outputs, inputs or encoders change. Companion lists groups alphabetically, so each group name starts with a number to keep them in working order. Encoder keys show the encoder's name (or its ID if it has none) across the top; input keys show IN 0, IN 1.

- **1. Inputs**: a row per input: a signal key (green with signal, red without; it shows the connector in use and a short format such as 1080p60), a button for every source the input supports (SDI, HDMI, Auto, TPG), a cycle button and a live thumbnail. On Auto, the signal and cycle keys show the connector Auto picked, and the Auto button stays lit.
- **2. Video Encoder N**: 4 to 12 Mbps, ±1 Mbps and ±1 kbps.
- **3. Audio Encoder N**: 96 to 256 kbps, with a speaker and the codec (AAC or OPUS).
- **4. SCTE-35 Encoder N**: PPO Start, PPO End, Splice Insert 15, 30, 60 and 90 s (no pre-roll) and Cancel, aimed at that encoder.
- **5. Outputs**: a toggle for every output (green running, yellow starting, red error), with an icon for its protocol (SRT, ZIXI, RTMP, RTSP, WHIP, HTTP, UDP, REC); long names wrap to two lines. Start All, Stop All and OUTPUTS, an overall status key (green all running, black all off, orange mixed). **5. Outputs: Start / Stop** has separate start and stop buttons.
- **6. Device**: Refresh Now, Reboot (2 second hold), and on newer firmware Restart Encoder (2 second hold) and Reset Settings (5 second hold).
- **7. Monitoring**: device name and IP, temperature, power (Max), CPU load and health (newer firmware), On Air, audio levels per input, and SCTE-35: **LAST CUE** and **SEGMENT** monitors (the last cue sent or decoded from Companion; "No cue yet" until then; cues sent from elsewhere are not shown) and two **DECODE** test buttons that decode a sample PPO Start / End cue into the variables without sending anything to the device.
- **8. Mosaic: Input N (4 x 3)**: twelve keys that together show one live input; place them in a 4 x 3 block.

The input and overall-status feedbacks have a **Show status text** option. Presets turn it off so the icon stays visible and only the colour changes.

### Example layouts

Drag these presets into place to build a working page quickly.

**Stream Deck MK.2 / 15 keys: operator page**

|           | 1                     | 2                   | 3                   | 4                    | 5                    |
| --------- | --------------------- | ------------------- | ------------------- | -------------------- | -------------------- |
| **Row 1** | Overall Output Status | Toggle output 1     | Toggle output 2     | Toggle output 3      | On Air               |
| **Row 2** | Input 0 Signal        | Input 0: Select SDI | Input 0: Select TPG | Thumbnail Input 0    | Audio Levels Input 0 |
| **Row 3** | Splice Insert 30 s    | PPO Start           | PPO End             | Last SCTE-35 Command | Reboot Device        |

**Stream Deck XL / 32 keys: full control page**

|           | 1              | 2            | 3               | 4               | 5                 | 6               | 7                  | 8             |
| --------- | -------------- | ------------ | --------------- | --------------- | ----------------- | --------------- | ------------------ | ------------- |
| **Row 1** | Start All      | Stop All     | Toggle output 1 | Toggle output 2 | Toggle output 3   | Toggle output 4 | Overall Status     | On Air        |
| **Row 2** | Input 0 Signal | Input 0 SDI  | Input 0 TPG     | Input 0 Cycle   | Input 1 Signal    | Input 1 SDI     | Input 1 TPG        | Input 1 Cycle |
| **Row 3** | Video 4 Mbps   | Video 8 Mbps | Video 12 Mbps   | Video -1 Mbps   | Video +1 Mbps     | Audio 96k       | Audio 128k         | Audio 192k    |
| **Row 4** | Splice 30 s    | PPO Start    | PPO End         | SCTE Cancel     | Last SCTE Command | Temperature     | Device Name and IP | Reboot        |

**Stream Deck XL / 32 keys: picture wall (Max)**

Columns 1-4, rows 1-3: the 12 tiles of **Mosaic: Input 0**. Columns 5-8, rows 1-3: the 12 tiles of **Mosaic: Input 1**. Row 4: Input 0 Signal, Audio Levels Input 0, Toggle output 1, Overall Status, Input 1 Signal, Audio Levels Input 1, On Air, Device Name and IP.

On a Node (one input) use the left half only.

### Companion 5 buttons

Buttons placed from presets are ready to use. If you build a thumbnail button by hand on a new Companion 5 button, add an **Image** element in the Style tab (above Background) and, on the thumbnail feedback, a Style Override **Image > Image = PNG**.

### Troubleshooting

- **No health data or Input 1 actions on a Max:** set Model to Max V1 or Max V2. A warning is logged when a two-input device is set to Node.
- **Thumbnail shows NO INPUT:** the input has no signal; check the source and cable. Thumbnail and Mosaic keys show the live picture again as soon as the signal returns.
- **Thumbnail shows "Waiting":** the input has a signal but no picture has arrived; check that the device's thumbnail output is enabled and running.
- **SCTE-35 command fails:** the device needs an SCTE-35 data encoder on the selected input. The log names the encoders that were found.
- **Switching a Max input back to the test pattern:** the Max's API can be unavailable for up to a minute while it reconfigures; the module reconnects by itself.
