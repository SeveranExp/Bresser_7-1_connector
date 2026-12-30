# 11 — Upgrading the station: additional Bresser sensors & solar panel (session 5)

Goal: evaluate which extra Bresser sensors make sense and whether a bigger solar panel is viable.

## Key insight: sniffing decouples sensor choice from the base station

Our XIAO receiver decodes the 868 MHz frames **itself**. A sensor therefore only needs to be
**radio-protocol compatible with our decoder** to appear in openHAB — it does **not** need to be
supported by your Bresser base station. Base-station compatibility only matters if you also want the
value on the Bresser display / its cloud uploads.

## Lightning detector (7009976) — priority evaluation (session 6)

User priority: **lightning**.

Specs: 868 MHz, range up to 100 m, 2x AA, adjustable sensitivity
(high/medium/low), LED on strike, 58x125x19 mm, ~€29–45. Base-station compatibility is
model-specific (check the product page list) — **irrelevant for openHAB**, since our receiver
decodes independently.

### Over-the-air format (from rtl_433 `bresser_lightning.c`, PN 7009976)

| Property | Lightning | Your 7-in-1 weather frame | Same radio config? |
|---|---|---|---|
| Preamble / sync | `AA AA 2D D4` | `AA AA AA AA 2D D4` | ✅ our `sync_value: [0xAA,0xAA,0x2D,0xD4]` matches both |
| Frequency / modulation / bitrate / deviation | 868.3 MHz FSK, 8210 bd, 57.1 kHz | same | ✅ identical profile |
| **Message length** | **10 bytes** | ~25 bytes | ⚠️ **different** — see below |
| Digest | LFSR-16 gen `0x8810`, key **`0xABF9`**, final XOR **`0x899E`** | key `0xBA95`, XOR `0x6DF1` | ❌ decoder must use the lightning constants |
| Sensor type / channel | STYPE **9**, channel always 0 | STYPE 1, channel 0–7 | decoder routes by type/length |
| Payload | strike **count** (BCD, max 1599), **distance km** (msg[7]), battery, startup | temp/RH/wind/rain/UV/lux | new entities: `strike_count`, `storm_dist_km` |

### The one real radio obstacle: payload length

ESPHome's `sx126x` uses **fixed-length** reception when `payload_length > 0` (our weather config: 32).
The driver source (`radio_profile.h` / `sx126x_radio.cpp`) shows that **`payload_length: 0` switches to
variable-length reception with max 255 bytes** — which could hear **both** frame types with one radio.
This must be **validated on hardware**: the component author chose fixed 32 deliberately, and variable
mode may change noise/trigger behaviour for weather frames.

### Integration options

| Option | Effort | What it takes | Risk |
|---|---|---|---|
| **A. Fork `esphome-bresser`, add `bresser_lightning`** + set `payload_length: 0` | M | Port the ~50-line decoder from rtl_433 (digest key `0xABF9`/XOR `0x899E`, BCD count, distance); verify weather frames still decode in variable-length mode | Medium — radio behaviour change needs hardware testing; GPL fork |
| **B. Second receiver → MQTT** (RTL-SDR + `rtl_433`, which has a maintained Bresser-Lightning decoder, or a second ESP32 with the matthias-bs Arduino library) | S–M | ~30 € RTL-SDR or spare ESP32+radio; independent of the weather receiver's config | Low — proven decoders, no fork; extra always-on device |
| **C. Bresser display only** | S | Buy only if your base is on the compatibility list | No openHAB integration |

**Recommendation:** try **A on the existing XIAO** first (no new hardware): fork the component, add the
lightning model, switch to variable-length RX, and verify weather frames still decode. If variable-length
reception degrades the weather data, fall back to **B**. I can prepare the fork and a test plan —
hardware validation is required either way.

## Accessory sensor evaluation

Protocol facts from [rtl_433 `bresser_6in1.c`](https://github.com/merbanan/rtl_433/blob/master/src/devices/bresser_6in1.c),
[`bresser_7in1.c`](https://github.com/merbanan/rtl_433/blob/master/src/devices/bresser_7in1.c) and
[matthias-bs/BresserWeatherSensorReceiver](https://github.com/matthias-bs/BresserWeatherSensorReceiver);
decoder support from [elemakil/esphome-bresser](https://github.com/elemakil/esphome-bresser) (our component).

| Sensor | PN | Measures | RF protocol | Our ESPHome component | rtl_433 / matthias-bs | Bresser base compatibility |
|---|---|---|---|---|---|---|
| Thermo-Hygro (7 ch) | 7009999 | temp + RH | 6-in-1 | ❌ not decoded | ✅ | many stations (check list) |
| High Precision Thermo-Hygro | 7009971 | temp + RH | 6-in-1 | ❌ | ✅ | check list |
| Soil temperature & moisture | 7009972 | soil temp + moisture | 6-in-1 | ❌ | ✅ | many 7-in-1 stations |
| Spa / pool thermometer | 7009973 | water temp | 6-in-1 (STYPE 3) | ❌ | ✅ | many 7-in-1 stations |
| **PM2.5/PM10 air quality** | 7009970 | particulates | 7-in-1 family | ✅ `bresser_air_pm` | ✅ | model-specific (e.g. 7003210/20/30, 7110300); standalone display |
| **CO₂** | 7009977 | CO₂ ppm | 7-in-1 family | ✅ `bresser_co2` | ✅ | model-specific |
| **HCHO/VOC** | 7009978 | formaldehyde + VOC level | 7-in-1 family | ✅ `bresser_hchovoc` | ✅ | model-specific |
| Lightning detector | 7009976 | strike count + distance | 7-in-1 family, **10-byte** frame, STYPE 9 | ❌ (fork evaluated above) | ✅ rtl_433 + matthias-bs | model-specific; our receiver is independent |
| Water leakage | 7009975 | leak alarm | own format | ❌ | ✅ (matthias-bs) | check list |

### Recommendations

- **Zero firmware work:** choose **air-quality sensors (7009970 / 7009977 / 7009978)**. They use the
  same protocol family as your 7-in-1 and are already decoded — integration is just new entity blocks
  (`model: bresser_air_pm` / `bresser_co2` / `bresser_hchovoc`). Even if your base station doesn't
  list them, openHAB still gets the data via our receiver; base compatibility only affects the
  Bresser display.
- **Soil / pool / extra thermo-hygro** use the **6-in-1 protocol**, which our component does **not**
  decode (its issue tracker has no such support today). Options:
  1. **Fork/extend the component** — port rtl_433's `bresser_6in1.c` decoder (GPL, moderate effort);
  2. **Second receiver** with rtl_433 or the matthias-bs Arduino library, bridged via MQTT;
  3. Buy them only for the **Bresser display**, accepting no openHAB integration for now.
- **Lightning / leakage** need the same kind of decoder extension as 6-in-1.
- Practical notes for any addition: set a **different channel (1–7)** per sensor, expect the
  **sensor ID to change after battery replacement** (then set `sensor_id:` in the entity blocks), and
  check **lot-number restrictions** in Bresser's compatibility lists.

## Bigger solar panel — evaluation

### What matters first: identify your sensor's power design

- Solar Bresser sensors use a **Ni-MH rechargeable battery pack with a dedicated charge socket**;
  the manual for the solar 4CAST PRO describes connecting the Ni-MH pack and a red LED that flashes
  every 12 s while charging ([manual 7003220](https://device.report/manual/4899505)).
- **Do not** simply attach a larger panel to a sensor that was designed for plain AA batteries:
  without a charge controller you can overcharge/destroy the cells. Bresser solar product pages carry
  explicit **"Risk of voltage damage!"** warnings. First read the **exact sensor part number** on its
  label and check which battery type it uses.

### Options

| Option | Pros | Cons / risks | Verdict |
|---|---|---|---|
| **Official sensor with large adjustable panel** — 7803210 (7-in-1, spare for 4CAST PRO 7003210/20/30/7003510), 15657 (8-in-1, adds globe temperature/WBGT), or 9-in-1 (large panel + WBGT + pressure) | Engineered panel/charge matching, **adjustable tilt** (big winter win), warranty, known protocol (7-in-1 ✅, 8-in-1 ✅ in our component) | Cost of a whole sensor; new sensor ID; base compatibility + lot numbers to check; 9-in-1 protocol support unverified | **Safest upgrade** if winter energy is the problem |
| **Third-party bigger panel on the existing sensor** | Cheap, keeps your sensor | Charge circuit is undocumented; voltage/current mismatch can damage batteries/electronics | Only after **measuring** the existing panel (open-circuit voltage, short-circuit current) and battery pack, and only with same voltage + a proper charge controller |
| **Optimize what you have** (tilt/orientation toward the sun, avoid shading, clean panel, fresh Ni-MH cells) | Free | Limited gain in dark winters | Always worth doing first |

### Recommended next steps

1. Note the **outdoor sensor part number** and **base station part number** (labels) — needed for all
   compatibility checks above.
2. Check the sensor's **battery type** (Ni-MH pack vs AA) and, if solar, measure the existing panel's
   **open-circuit voltage** and **short-circuit current** before considering any third-party panel.
3. Decide which new measurements you actually want (air quality vs soil/pool vs lightning) — that
   determines whether the purchase works with our current decoder or needs a decoder extension.

## Open questions back to the user

- **Lightning is the priority** (session 6): implement the **component fork** (option A) or set up a
  **second receiver** (option B)?
- Exact **base station** and **outdoor sensor** part numbers (label or photo). Note: the uploaded
  AWEKAS/PWS-Weather documents are **generic cloud-setup guides without model numbers**; the PWS guide
  references the **WS-Link app**, which hints at a Wi-Fi-capable base — please confirm from the label.
- Which other measurements are interesting: **air quality**, **soil/pool**?
- Is the motivation for the bigger panel **winter runtime**, or a shaded location?
