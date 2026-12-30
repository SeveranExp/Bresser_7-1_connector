# 07 — Next steps, open questions, decision log

## Bring-up checklist (hands-on session on the PC with the XIAO)

1. Confirm the hardware: **XIAO ESP32-S3** with **Wio-SX1262 868 MHz** kit variant (the ESP32-S3 kit,
   not the separately sold nRF52840 "Wio-SX1262 for XIAO"). Attach the IPEX FPC antenna.
2. Install ESPHome **2026.10 or newer** (validated with 2026.12.3), e.g. `pip install esphome` or the
   ESPHome dashboard add-on.
3. Copy `esphome/bresser-xiao-esp32s3.yaml`, `esphome/secrets.yaml.example`, and the complete
   `esphome/includes/`, `esphome/web/` **and `esphome/vendor/`** directories into the ESPHome config
   directory, preserving relative paths. Rename the example to `secrets.yaml` and fill in Wi-Fi, API,
   OTA, and MQTT values. The decoder and analytics are loaded locally; no GitHub fetch is required.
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
   automatically. MQTT is additionally enabled for the selected pressure input; see step 9 and `12`.
8. Open the **Bresser dashboard** (`http://<device-ip>/`) and the ESPHome dashboard; verify live
   cards, Feels Like, full-window rain totals, the wind compass/rose, absolute/relative pressure,
   timestamped records and reset/offset controls, plausibility flags, raw-frame diagnostics, and real
   browser/XIAO charts. Browser history is local to that browser; XIAO RAM history clears on reboot;
   use openHAB for long-term trends. The exact no-network design specimen is
   `docs/bresser-dashboard-mockup.html`.
9. Configure one pressure source with `openhab/bresser-pressure.items` and
   `openhab/bresser-pressure.rules`, then verify MQTT delivery, freshness, tendency, and the relative
   pressure offset. Use the local BME68x source by default or OpenWeatherMap as the optional fallback.
   Install the calendar items/rules and persistence restore configuration from `13` if you want daily,
   weekly, and monthly reporting. Full instructions are in `12-analytics-and-pressure.md` and
   `13-manual-features-and-mockup.md`. Enable the prepared OLED package later if desired.

## Open questions

- **Answered:** openHAB **5.3** (native ESPHome binding from the Marketplace, 5.3-ready build);
  placement = **indoors, directly below the roof-mounted sensor**, USB power, no outdoor hardening;
  OLED is a **later, optional purchase** (package prepared).
- Wi-Fi coverage and a USB power outlet in the room directly under the roof sensor?
- Exact XIAO kit revision; outdoor sensor **part number** from its label (7803200/7803300/7803210…).
- **Answered in session 10:** rolling rain/wind/RF analytics, bounded device history, and selectable
  BME68x/OpenWeatherMap pressure input are implemented; physical validation is next.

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
- **Session 8:** replaced the stock ESPHome frontend with the **Bresser weather dashboard**
  (`esphome/web/`): live SSE updates with REST fallback, responsive cards, wind compass, UV/RSSI
  gauges, weather indicators, raw diagnostics, and real-data Canvas charts. Charts use browser-local
  history (720 samples maximum); openHAB remains the long-term persistence/alerting layer. Base and
  OLED configs validate; full compile succeeds at 47.0% flash / 31.4% RAM; jsdom SSE/REST smoke tests pass.
- **Session 9:** made the decoder self-contained by vendoring the unchanged `esphome-bresser` v1.0.0
  snapshot under `esphome/vendor/` and switching `external_components` to its local path. Preserved
  the upstream GPL-3.0 license, Christian W. Zuckschwerdt/rtl_433 GPL-2.0-or-later notice, complete
  GPL-2.0 text, tests and attribution in `THIRD_PARTY_NOTICES.md`. All **1556/1556** golden vectors
  pass; local config validation performs no GitHub clone.
- **Session 10:** added a host-tested local C++ analytics engine, native ESPHome entities, bounded
  raw/five-minute history with a same-origin JSON endpoint, and an expanded Bresser dashboard. Pressure
  can come from one selected BME680/BME688/BME690 node or OpenWeatherMap through openHAB and MQTT;
  native API remains enabled. Dashboard assets were renamed `bresser-dashboard.css` and
  `bresser-dashboard.js` for multi-node clarity. Experimental storm watch and openHAB rule templates
  are included, with hardware/broker/openHAB validation explicitly pending.
- **Session 11:** reviewed the supplied 7003200/7803200/7903200 manual without assuming it matches
  product 7002582. Added configurable absolute/relative pressure offset, full-window 10 min/60 min rain
  calculations, since-reset totals, timestamped records and reset, a 5 min sixteen-sector wind rose,
  15 min sustained-offline alerts, valid-domain wind chill/heat index/Feels Like, and non-destructive
  plausibility flags. Added openHAB calendar/daily-extrema templates and an exact shared-asset HTML
  mockup with zero-network mockup mode. Formula references, model caveats, and persistence requirements
  are recorded in `13`.
- **Session 12:** made the shared live/mockup dashboard layout dynamic. Five sections now collapse and
  reorder through pointer/touch dragging or focused-handle arrow keys, with expand/collapse/reset toolbar
  controls. Versioned order and collapsed state persist in browser `localStorage` under
  `bresser-weather-dashboard-layout-v1`, surviving OTA updates on an unchanged origin without ESP32 flash
  writes. Desktop Chromium and mobile touch interaction checks, static/jsdom regressions, both ESPHome
  config validations, full compilation, and byte-for-byte embedded-asset checks pass; physical on-device
  rendering and controls remain pending.
- **Session 13:** added native absolute humidity/dew-point spread and transmitter-change status,
  dual-axis moisture and RF-history dashboard charts, rising/steady/falling pressure labels, and
  read-only Main UI labels for the new entities.
  Existing bounded history is reused; no forecasting, battery prediction, extra sensors or openHAB
  automation was added. Host tests cover moisture reference values, transmitter changes and 0.1 mm
  rain quantization/counter reconciliation. Dashboard and firmware verification results are recorded
  in `README.md` and `05`.
- **Pending:** hardware bring-up (flash, RF reception through the roof, GPIO38/RXEN check), Wi-Fi
  at the spot, base/sensor part numbers, openHAB Rules DSL/persistence validation, physical dashboard
  rendering and dynamic layout controls, and optionally a design for the dedicated DIY node (`11`).
