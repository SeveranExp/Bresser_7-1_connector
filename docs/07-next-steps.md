# 07 — Next steps, open questions, decision log

## Bring-up checklist (hands-on session on the PC with the XIAO)

1. Confirm the hardware: **XIAO ESP32-S3** with **Wio-SX1262 868 MHz** kit variant (the ESP32-S3 kit,
   not the separately sold nRF52840 "Wio-SX1262 for XIAO"). Attach the IPEX FPC antenna.
2. Install ESPHome **2026.10 or newer** (validated with 2026.12.3), e.g. `pip install esphome` or the
   ESPHome dashboard add-on.
3. Copy `esphome/bresser-xiao-esp32s3.yaml`, `esphome/secrets.yaml.example`, and the complete
   `esphome/web/` **and `esphome/vendor/`** directories into the ESPHome config directory, preserving
   the relative paths. Rename the example to `secrets.yaml` and fill in Wi-Fi, API key and OTA
   password. The decoder is loaded locally; no GitHub component fetch is required.
4. Flash via USB (`esphome run bresser-xiao-esp32s3.yaml --device /dev/ttyUSBx` or the dashboard).
   **This replaces the Meshtastic firmware** (reflashable later).
5. Watch the logs. Expected: a `radio` hex dump and a decoded Bresser frame roughly **every 12 s**
   with temperature/humidity/wind/rain/UV/light and RSSI.
   - **No packets at all:** check antenna, then `tcxo_voltage: 1_8V`, then uncomment the GPIO38
     RX-enable switch block (see `08-esphome-integration.md`), then SPI wiring/pins.
   - **Packets but no decoded frames:** radio settings (sync word, CRC/whitening must be off).
6. Note the **transmitter_id** entity value (sensor ID; changes when the sensor's batteries are
   replaced). If a neighbour's station appears too, add `sensor_id:` to every entity block.
7. openHAB **5.3**: install/update the **ESPHome binding from the Community Marketplace** — use a
   build compiled for 5.3 (runtime is now Karaf 4.5 / Jetty 12 / Jakarta EE 10, Java 21; see `08`).
   Add the device with its IP, port **6053** and the API encryption key; channels are created
   automatically. Fallback for older openHAB: add ESPHome `mqtt:` and use the MQTT binding.
8. Open the **custom local dashboard** (`http://<device-ip>/`) and the ESPHome dashboard; verify live
   cards, dew point/Beaufort values, the wind compass, raw-frame diagnostics, and that the charts
   begin recording real samples. Browser history is local to that browser; use openHAB for long-term
   trends.
9. Optional afterwards: enable the prepared OLED package (`esphome/optional/oled-ssd1306.yaml`)
   once the display arrives; alert automations and dashboards (see `09`/`10`). Pressure/tendency
   comes from your existing BME680 nodes in openHAB — no extra hardware on the XIAO.

## Open questions

- **Answered:** openHAB **5.3** (native ESPHome binding from the Marketplace, 5.3-ready build);
  placement = **indoors, directly below the roof-mounted sensor**, USB power, no outdoor hardening;
  OLED is a **later, optional purchase** (package prepared).
- Wi-Fi coverage and a USB power outlet in the room directly under the roof sensor?
- Exact XIAO kit revision; outdoor sensor **part number** from its label (7803200/7803300/7803210…).
- Which brainstormed features to implement first (see `06` and the session-3 feature brainstorm)?

## Decision log

- **Session 1 (research):** openHAB + Zigbee2MQTT target setup; XIAO ESP32-S3 + Wio-SX1262 chosen as
  receiver; repo created; architecture recommendation = indoor 868.3 MHz receiver, no sensor
  modification; Arduino path compile-tested successfully; PR #1 merged.
- **Session 2 (ESPHome pivot):** user runs ESPHome at home and wants the device in the ESPHome
  dashboard + openHAB ESPHome binding. Research found ESPHome's official `sx126x` FSK component and
  the mature `elemakil/esphome-bresser` decoder component → **decision: ESPHome firmware reusing that
  component** (pinned v1.0.0) instead of writing a new decoder. Tailored XIAO YAML written;
  `esphome config` validated on 2026.12.3 (one schema fix: HA sub-devices removed). Pin mapping
  verified against Meshtastic's `seeed_xiao_s3` variant (incl. TCXO 1.8 V and the GPIO38 RXEN caveat).
  README redesigned with diagram, badges and a station photo.
- **Session 3:** openHAB **5.3** release notes reviewed (Karaf 4.5 / Jetty 12 / Jakarta EE 10,
  Java 21; Marketplace bindings need 5.3 builds; the ESPHome binding is 5.3-ready). Placement
  clarified: **indoors directly below the roof sensor** — no outdoor hardening. OLED deferred
  (optional package prepared).
- **Session 4:** BME280 add-on removed (user has several BME680 nodes; pressure via openHAB).
  Focus shifted to the value of 868 MHz sniffing: raw-frame hex + frame-counter entities added,
  visualization guide (`09`), feature brainstorm (`10`).
- **Session 5:** Grafana/InfluxDB removed per user decision — visualization = **ESPHome web page +
  openHAB Main UI widgets** (template `openhab/mainui-bresser-widget.yaml`, built-in persistence).
  USB power confirmed. New evaluation `11`: additional Bresser sensors (protocol/decoder support
  matrix) and bigger solar panel options.
- **Session 6:** uploaded AWEKAS/PWS-Weather PDFs reviewed: generic cloud-setup guides, no model
  numbers; PWS guide mentions the WS-Link app (hints at a Wi-Fi base — to confirm via label).
- **Session 7:** user chose a **dedicated DIY node**; the outdoor station remains closed and
  unmodified. The earlier detector evaluation and internal-PCB comparison were removed from the
  repo at the user's request; sensor/solar guidance remains in `11`.
- **Session 8:** replaced the stock ESPHome frontend with a **custom local weather dashboard**
  (`esphome/web/`): live SSE updates with REST fallback, responsive cards, wind compass, UV/RSSI
  gauges, weather indicators, raw diagnostics, and real-data Canvas charts. Charts use browser-local
  history (720 samples maximum); openHAB remains the long-term persistence/alerting layer. Base and
  OLED configs validate; full compile succeeds at 47.0% flash / 31.4% RAM; jsdom SSE/REST smoke tests pass.
- **Session 9:** made the decoder self-contained by vendoring the unchanged `esphome-bresser` v1.0.0
  snapshot under `esphome/vendor/` and switching `external_components` to its local path. Preserved
  the upstream GPL-3.0 license, Christian W. Zuckschwerdt/rtl_433 GPL-2.0-or-later notice, complete
  GPL-2.0 text, tests and attribution in `THIRD_PARTY_NOTICES.md`. All **1556/1556** golden vectors
  pass; local config validation performs no GitHub clone.
- **Pending:** hardware bring-up (flash, RF reception through the roof, GPIO38/RXEN check), Wi-Fi
  at the spot, base/sensor part numbers, and optionally a design for the dedicated DIY node (`11`).
