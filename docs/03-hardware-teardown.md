# 03 — Hardware teardown: guides, photos, documented internals

## Disassembly guides / videos

- [How to: Assemble & Disassemble a 7-in-1 weather station (BRESSER Benelux, official)](https://www.youtube.com/watch?v=ST5vqAexLcQ)
- [Disassemble & Assemble of a 7-in-1 T/H Module (Bresser, official)](https://www.youtube.com/watch?v=dAdVykS65Es) — temperature/humidity module replacement
- [How to: Assemble & Disassemble a 5-in-1 (official)](https://www.youtube.com/watch?v=I-MhNdUScgg)
- [Bresser Weather Station – Multiple Faults | Can I Fix It? (Buy it Fix it)](https://www.youtube.com/watch?v=1gDrxvcAfvY) — independent teardown of base + sensor; faults found: supercapacitor and crystal

## What others found inside the outdoor unit

| Item | Finding | Source |
|---|---|---|
| Temperature / humidity sensor | **Sensirion SHTC3**, I²C (fixed address `0x70`), 2x2 mm SMD, mounted **under the louvred cover** beneath the sensor (2 self-tapping screws), behind a removable porous membrane | [Netweather forum](https://community.netweather.tv/topic/101078-bresser-7-in-1-spares/), [mikrocontroller.net #572146](https://www.mikrocontroller.net/topic/572146), [mikrocontroller.net #544989](https://www.mikrocontroller.net/topic/544989) |
| Wind direction | **IR LED + 8 photodiodes** over a coded disk; each direction switches a **10 kΩ pulldown toward ~0 Ω** (documented on the 5-in-1; verify on our 7-in-1) | [mikrocontroller.net #544989](https://www.mikrocontroller.net/topic/544989) |
| Wind speed | **Pulse / frequency output** (not an analog voltage level) | same thread |
| Rain | Tipping bucket with a **simple switch (reed) contact** | same thread |
| Original MCU | **MSP430** (5-in-1 unit) | same thread |
| Power | Battery compartment **3x AA**; solar variants use a rechargeable pack ("Akkupack") rather than plain AAs | Bresser manuals, [AWEKAS thread 20241](https://awekas.at/for2/index.php?thread%2F20241-bresser-7-in-1-au%C3%9Feneinheit-zeigt-er-an%2F=) |
| OEM / compatibility | Bresser units are rebrands of **CCL** hardware; the 7-in-1 combo sensor corresponds to **CCL C3120A**; outdoor sensors are interchangeable between bases (mind lot-number restrictions in Bresser's compatibility lists) | [AWEKAS thread 19686](https://awekas.at/for2/index.php?thread%2F19686-bresser-clear-view-aussensensor-teildefekt-7002586%2F=), Bresser spare-part pages |
| Sensor repair | Replacing the SHTC3 with a small **breakout board worked without changing the I²C address**; pin order differed but was labelled. A non-genuine look-alike sensor ordered from AliExpress **did not work** | [mikrocontroller.net #572146](https://www.mikrocontroller.net/topic/572146) |

The "own PCB" thread (#544989) includes attachments with a **photo of the original PCB, a hand-drawn schematic and the wind-direction IR circuit** — directly relevant if we ever tap the sensor's signals. A [Reddit r/WhatIsThisChip thread](https://www.reddit.com/r/WhatIsThisChip/comments/1j8ollb/temperature_and_humidity_sensor_in_bresser/) also shows photos of the T/H sensor area (Reddit blocked automated reading; open manually).

## Caveats

- The most detailed interface documentation above is for the **5-in-1**; another poster in #572146 judged the differences to the 7-in-1 "marginal", but the 7-in-1 adds UV/light sensing. **Verify against our own unit before soldering anything.**
- Opening the sensor voids the warranty and requires re-sealing (glands, conformal coating) afterwards.
- Tapping analog front-ends (UV/light photodiode) loads the original measurement; dry contacts (reed switches) and high-impedance inputs are safe to parallel.
