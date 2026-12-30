# 07 — Next steps, open questions, decision log

## Bring-up checklist (hands-on session on the PC with the XIAO)

1. Confirm the hardware: **XIAO ESP32-S3** with **Wio-SX1262 868 MHz** kit variant (the ESP32-S3 kit,
   not the separately sold nRF52840 "Wio-SX1262 for XIAO"). Attach the IPEX FPC antenna.
2. Install ESPHome **2026.10 or newer** (validated with 2026.12.3), e.g. `pip install esphome` or the
   ESPHome dashboard add-on.
3. Copy `esphome/bresser-xiao-esp32s3.yaml` and `esphome/secrets.yaml.example` into the ESPHome
   config directory; rename the example to `secrets.yaml` and fill in Wi-Fi, API key and OTA password.
4. Flash via USB (`esphome run bresser-xiao-esp32s3.yaml --device /dev/ttyUSBx` or the dashboard).
   **This replaces the Meshtastic firmware** (reflashable later).
5. Watch the logs. Expected: a `radio` hex dump and a decoded Bresser frame roughly **every 12 s**
   with temperature/humidity/wind/rain/UV/light and RSSI.
   - **No packets at all:** check antenna, then `tcxo_voltage: 1_8V`, then uncomment the GPIO38
     RX-enable switch block (see `08-esphome-integration.md`), then SPI wiring/pins.
   - **Packets but no decoded frames:** radio settings (sync word, CRC/whitening must be off).
6. Note the **transmitter_id** entity value (sensor ID; changes when the sensor's batteries are
   replaced). If a neighbour's station appears too, add `sensor_id:` to every entity block.
7. openHAB: install the **ESPHome binding** (requires **openHAB 5.1+**), add the device with its IP,
   port **6053** and the API encryption key; channels are created automatically. Fallback for older
   openHAB: add ESPHome `mqtt:` and use the MQTT binding.
8. Open the **local web page** (`http://<device-ip>/`) and the ESPHome dashboard; verify dew point
   and Beaufort template sensors produce sane values.
9. Optional afterwards: SSD1306 OLED on I²C (GPIO5/GPIO6) via ESPHome `display`, BME280 for pressure
   tendency, alert automations.

## Open questions

- **openHAB version** — is it ≥ 5.1 (native ESPHome binding) or do we use the MQTT fallback?
- Exact XIAO kit revision; outdoor sensor **part number** from its label (7803200/7803300/7803210…).
- Wi-Fi coverage at the base station location (receiver placement).
- Placement confirmation: **indoor USB-powered receiver** (recommended) vs outdoor battery node.
- Screen: SSD1306 OLED indoors — yes/no? Which derived values/alerts to implement first (`06`)?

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
- **Pending:** hardware bring-up (flash, RF reception, GPIO38/RXEN check), openHAB version check,
  placement/screen confirmation. Full `esphome compile` succeeded in the meantime (see `05`).
