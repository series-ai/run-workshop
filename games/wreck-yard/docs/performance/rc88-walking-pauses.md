# Walking pauses on rc.88

Test: Local Vite game with one connected browser. Headless Chrome. Touch controls enabled. Low render quality. KeyW held for 20 seconds. No tool input. Syncplay 6.0.0-rc.88.

The test recorded five frame intervals above 300 ms. Each followed a full snapshot encode. Normal frame interval p50 was 16.7 ms. The longest frame interval was 1143.8 ms.

| Snapshot encode (ms) | Next frame interval (ms) |
| ---: | ---: |
| 842.4 | 848.5 |
| 993.5 | 1000.4 |
| 1132.8 | 1143.8 |
| 963.6 | 975.3 |
| 1021.4 | 1037.0 |

Call path: retainConfirmedChecksumAt -> getWireStateChecksum -> wireChecksum -> serializeState -> YardSim.encode -> world.serializeCheckpoint. The default report interval is 120 ticks. At 30 Hz this runs every four seconds. No join request is needed.

Separate test: Create YardSim with four slots. Step neutral input 30 times. Save one checkpoint. Measure serializeCheckpoint, then encodeState. Native serialization took 989.9 ms. Game packet encoding took 13.6 ms. The native packet had 647591 bytes. The game packet had 349857 bytes.

Source: core/src/kinetix-owned-runtime-adapter.mjs wireChecksum calls hooks.serializeState when strongReport is absent. Native world.cpp appendBox3dCanonicalSection decodes the retained image and calls encodeLzma. The CPU profile also showed most active sample time in WASM.

Requests for Syncplay:

1. Provide a wire checksum path that avoids full synchronous snapshot encoding. Keep the checksum contract equal for donors and joiners.
2. Move wire compression off the render thread, or provide a fast wire codec with a versioned format.
3. Add a real stepped-world benchmark for serializeCheckpoint. Include checksum report boundaries during walking. Measure maximum frame interval as well as average step time.

Limits: This was a local development room. It was not the production RUN room. This host had other active processes. Exact durations can differ by device. The call path and timing correlation were measured. No application files or dependency files were changed.

Evidence: [Measured pause records and summaries](rc88-walking-evidence.json).
