# 02 — Protocol and existing decoders

## Air interface (7-in-1 weather sensor, EU)

| Parameter | Value | Source |
|---|---|---|
| Carrier frequency | 868.300 MHz (+ per-unit offset, adjustable in software) | `WeatherSensor.cpp` (`uint32_t frequency = 868300000 + frequency_offset;`) |
| Modulation | FSK / GFSK ( **not** LoRa ) | `WeatherSensor.cpp` (`ConfigFSK_t`) |
| Bit rate | 8210 baud (measured 8207.32) | `WeatherSensor.cpp` |
| Frequency deviation | 57.136 kHz | `WeatherSensor.cpp` |
| RX bandwidth | ~203 kHz (double-side band) | `WeatherSensor.cpp` comment: "Freq: 868.300 MHz, Bandwidth: 203 KHz, rAmpl: 33 dB, sens: 8 dB, DataRate: 8207.32 Baud" |
| Preamble | `AA AA AA 2D D4` (32 bit preamble config) | `bresser_7in1.c`, `WeatherSensor.cpp` |
| Payload whitening | XOR with `0xAA` per byte | `bresser_7in1.c` |
| Integrity | LFSR-16 digest, generator `0x8810`, key `0xBA95`, final XOR `0x6DF1` | `bresser_7in1.c` |
| Message length | ~25 bytes after preamble | `bresser_7in1.c` |
| Transmit interval | ~12 s (observed 14:33:49 → 14:34:01 → 14:34:13 → 14:34:25 → 14:34:37) | [rtl_433 issue #1492](https://github.com/merbanan/rtl_433/issues/1492) |

## Payload fields (weather sensor types 1 / 12 / 13)

BCD-encoded nibbles after de-whitening: 16-bit sensor ID, sensor type (1 = 7-in-1 weather, 8 = PM2.5/PM10, 10 = CO2, 11 = HCHO/VOC, 12 = 3-in-1, 13 = 8-in-1), channel (3 bit) + startup flag, wind direction (degrees), wind gust and average (0.1 m/s), rain counter (0.1 mm), temperature (0.1 °C, negative via offset), humidity (%), light intensity (lux), UV index (0.1), battery-low flag. 8-in-1 adds a globe thermometer temperature.

Source: [rtl_433 `src/devices/bresser_7in1.c`](https://github.com/merbanan/rtl_433/blob/master/src/devices/bresser_7in1.c).

Note: 6-in-1-protocol sensors send **two alternating message types** (temp/hum/wind/battery, then wind/rain); the 7-in-1 sends **one complete message** per transmission.

## Existing decoders / projects

- **[rtl_433](https://github.com/merbanan/rtl_433)** — decoder `Bresser-7in1` (protocol for 7-in-1, 3-in-1, 8-in-1 and air-quality sensors). Runs on a PC/Raspberry Pi with any RTL-SDR; can output MQTT directly. Quick way to validate reception before any ESP32 work.
- **[matthias-bs/BresserWeatherSensorReceiver](https://github.com/matthias-bs/BresserWeatherSensorReceiver)** — Arduino library (RadioLib based) for ESP32/ESP8266/RP2040 + **CC1101, SX1276/RFM95W, SX1262 or LR1121**. Decoders cover several Bresser sensor families (7-in-1, 6-in-1, 5-in-1, and more). Examples include `BresserWeatherSensorBasic` (serial), `...MQTT` (JSON + Home Assistant discovery), `...OLED`, `...CanvasGauges` (local web page with live gauges via SSE), `...FreqTest` (find the exact carrier offset), `...SDCard`. Its radio settings are a reference for this project; the active ESPHome decoder is the upstream `esphome-bresser` component fetched from GitHub at build time.
- **[elemakil/esphome-bresser](https://github.com/elemakil/esphome-bresser)** — the active ESPHome decoder, vendored unchanged at `esphome/vendor/esphome-bresser/` (v1.0.0, commit `a415909a4973306ce429d46db9863c211161a778`, GPL-3.0). Its decoder preserves Christian W. Zuckschwerdt's 2019 rtl_433 notice (GPL-2.0-or-later); see `THIRD_PARTY_NOTICES.md` for full attribution and license paths.
- **[Hackster.io: Bresser 7in1 → Wunderground/APRS](https://www.hackster.io/marcozonca/weather-station-bresser-to-wunderground-and-or-aprs-e95618)** — proof that a LilyGO LoRa32 (SX1276) receives this sensor and republishes the data.
- Older, deprecated variants by the same author: `Bresser_Weather_Sensor_CC1101_MQTT`, `Bresser_Weather_Sensor_CC1101_TTN`.

## Practical radio notes

- Both the sensor and the receiver module can be off the nominal 868.300 MHz; the `FreqTest` example measures the offset and `frequency_offset` compensates it.
- Receive-only operation is license-free. EU 868 MHz **duty-cycle limits only matter if we later transmit** (e.g. LoRa/Meshtastic reuse of the same module).
