# Bresser_7-1_connector

Research & build log for integrating a **Bresser 7-in-1 RF weather station** (868 MHz outdoor sensor, 3x AA + small solar panel) into **openHAB + Zigbee2MQTT**, using a **Seeed XIAO ESP32-S3 + Wio-SX1262 (868 MHz)** node.

Setup: openHAB with Zigbee2MQTT, older RF-only base station, outdoor 7-in-1 sensor.

## Status

- [x] Research: protocol, decoders, teardown information, upgrade options (see `docs/`)
- [x] Firmware compile test for XIAO ESP32-S3 + Wio-SX1262 (see `docs/05-xiao-receiver-plan.md`)
- [ ] Hands-on bring-up on the XIAO (flash, serial decode test)
- [ ] MQTT integration into openHAB
- [ ] Optional: local web page and/or small OLED on the receiver

## Current recommendation

**Indoor, USB-powered XIAO receiver next to the existing base station**, running Arduino firmware ([BresserWeatherSensorReceiver](https://github.com/matthias-bs/BresserWeatherSensorReceiver)) that decodes the sensor's 868.3 MHz FSK packets and publishes JSON via MQTT to openHAB. Optional local web page and/or small OLED. **No modification of the outdoor sensor.**

Rationale and alternatives: `docs/04-options-analysis.md`.

## Documents

| File | Contents |
|---|---|
| [01-system-architecture.md](docs/01-system-architecture.md) | How the Bresser 7-in-1 radio link works; implications for upgrades |
| [02-protocol-and-decoders.md](docs/02-protocol-and-decoders.md) | 868.3 MHz FSK air interface, packet format, existing decoders |
| [03-hardware-teardown.md](docs/03-hardware-teardown.md) | Disassembly guides, internal photos, sensor interfaces documented by others |
| [04-options-analysis.md](docs/04-options-analysis.md) | Upgrade options compared, power budgets, ESPHome/Zigbee notes |
| [05-xiao-receiver-plan.md](docs/05-xiao-receiver-plan.md) | The chosen XIAO build: pins, firmware, power, antenna, screen, compile test |
| [06-local-web-page.md](docs/06-local-web-page.md) | Local web UI on the receiver + ideas for derived/computed values |
| [07-next-steps.md](docs/07-next-steps.md) | Bring-up checklist, open questions, decision log |
