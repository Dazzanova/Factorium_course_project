# Live Algorithm Race Simulation

Open the **Live Simulation** tab while serving the frontend with `python3 server.py`. The tab starts one Web Worker per algorithm and sends the same decimal input to all three.

The workers use BigInt arithmetic and follow the C backend's search loops and defaults: Fermat's difference-of-squares checks, Floyd Pollard Rho with seed 1 and up to 8 attempts, and Pollard p−1 stage one with up to 5 bases. This is a browser trace implementation, not a stream from the native C binary; the C CLI, Factorizer, benchmark race, and CSV benchmarks remain independent.

## Controls and limits

- **Start Race** begins a new run; **Pause** holds workers at their next event and **Resume** continues them.
- **Next Trace Event** advances each active worker by one actual trace event. For p−1, an event is one base check, prime-power exponentiation, or stage-one GCD; it is not necessarily one algorithm iteration.
- **Previous Event** and the timeline select retained events for inspection; they do not rewind algorithm execution. Up to 1,500 events are retained. Iteration counts are algorithm-specific and are not equal-work measures.
- **Stop** cancels active workers; **Reset** clears the current trace.
- Playback choices (1x, 2x, 5x, 10x) control the delay between worker advances. They do not change the algorithms' arithmetic or iteration values.
- Inputs support 2–256 decimal digits. The iteration cap is 1–300,000; the p−1 bound is 2–100,000. Fermat and Rho stop at the iteration cap, Rho also stops after 8 attempts, and p−1 stops after 5 bases or its modular-multiplication work limit.
- A 30-second active-compute budget protects each worker. A limit or timeout means no factor was found within that run; it is not a primality proof. The C factor-search functions require N ≥ 4, so inputs 2 and 3 are reported as outside their search domain.

## Timing and ranking

Each worker accumulates unrounded `performance.now()` measurements around its computation steps. Worker startup, event transport, and deliberate pause/playback waits are excluded. The UI reports measurements below the observed timer resolution rather than substituting a made-up duration. Successful algorithms are ranked by measured active compute time; when times are indistinguishable within clock resolution, fewer actual iterations break the tie, and equal iteration counts share first place.
