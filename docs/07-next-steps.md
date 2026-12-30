# 07 — Next steps, open questions, decision log

## Bring-up checklist (hands-on session on the PC with the XIAO)

1. Confirm the exact board: **XIAO ESP32-S3** with **Wio-SX1262 868 MHz** (not 915 MHz) on the board-to-board connector; note the revision.
2. Attach the 868 MHz antenna (the flexible paper/PCB antenna is fine indoors).
3. Arduino IDE: install the `esp32` board package, select **XIAO_ESP32_S3**, install libraries **RadioLib** and **BresserWeatherSensorReceiver**.
4. Flash example **`BresserWeatherSensorBasic`**, open serial monitor at **115200 baud**.
   - Expect a decoded packet roughly **every 12 s**: sensor ID, type, channel, battery flag, RSSI, then temperature/humidity/wind/rain/UV/light.
   - **Record the sensor ID** — needed for MQTT topics and openHAB items.
5. If nothing decodes: run **`BresserWeatherSensorFreqTest`** to find the carrier offset, check antenna connection/orientation and distance to the sensor, and try near the base station first.
6. Flash **`BresserWeatherSensorMQTT`** with `secrets.h` (Wi-Fi credentials + MQTT broker) and verify the JSON topics (`<base_topic>/<ID>/data`, `/combined`, `/extra`, `/rssi`, `/radio`, `/status`).
7. openHAB: create a **Generic MQTT Thing** on the existing broker subscribing to the sensor's `data` topic; capture one real payload first and map the actual JSON keys with JSONPath transformations.
8. Optional afterwards: SSD1306 OLED (`...OLED` example) and/or the local web page (`...CanvasGauges` as the base, see `06-local-web-page.md`).

Note: flashing **replaces the Meshtastic firmware**; Meshtastic can be reflashed later if needed.

## Open questions

- Exact XIAO board/revision and Wio-SX1262 variant (868 vs 915 MHz)?
- Outdoor sensor **part number** from its label (e.g. 7803200 / 7803300 / 7803210) — confirms protocol variant and spare-part compatibility.
- Wi-Fi coverage at the base station location? MQTT broker host/port/credentials and desired base topic?
- Placement confirmation: **indoor USB-powered receiver** (recommended) vs an outdoor battery node (see power arguments in `04` and `05`).
- Screen: small OLED indoors — yes/no?
- Web page: which derived values/alerts to implement first (backlog in `06`)?

## Decision log

- **Session 1 (research):** openHAB + Zigbee2MQTT confirmed as the target setup; XIAO ESP32-S3 + Wio-SX1262 868 MHz chosen as receiver hardware; repository created for documentation.
- **Session 1:** architecture recommendation = indoor 868.3 MHz → MQTT bridge (option A), no modification of the outdoor sensor; firmware = Arduino `BresserWeatherSensorReceiver` (ESPHome has no SX1262/Bresser component); local web page + optional OLED as additions on top of MQTT.
- **Pending:** user confirmation of placement/power and screen; hands-on bring-up.
