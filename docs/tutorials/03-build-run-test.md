# Tutorial 03: Build the ECUs, run them on the virtual bus, test the reminder

**Milestone M3, the first complete flow.** In [tutorial 02](02-network-and-config.md) you generated everything
each ECU needs. Here you compile each one into a program (a *virtual ECU*) that runs on your PC. You watch the
virtual CAN bus while the simulator plays the seat, and write an automated test that a CI server can run.

You need gcc and make, and the simulator installed in your Python environment
([before you start](README.md#before-you-start)). Start from the folder you finished tutorial 02 with.

---

## 1. Build both ECUs

Each ECU gets a self-contained **build folder** `build/<Ecu>/`: the generated files, the VanGoghTools runtime (our
own Can driver, CanIf, PduR, Com, OS and EcuM, written from the AUTOSAR specifications) and a `Makefile` that
compiles them with your `src/` code.

Open the **Configuration** tab. In **Generate**, pick `/SeatEcu_Bsw`, tick **Build with make** and press
**Generate**. Under the generator lines you'll see make's output: the gcc call, then
`Built …/build/SeatEcu/SeatEcu.`. Do the same for `/ClusterEcu_Bsw`.

The build uses `-Werror`, so a warning in your code stops it. The message shows exactly where.

![Generate with Build with make: make's output and the built ClusterEcu](img/03-build.png)

```sh
vgt generate build . --package /SeatEcu_Bsw --src src --out build/SeatEcu
vgt generate build . --package /ClusterEcu_Bsw --src src --out build/ClusterEcu
```

`vgt generate build` writes the build folder. `vgt build`, with the same arguments, also runs make:

```bash
vgt build . --package /SeatEcu_Bsw --src src --out build/SeatEcu
vgt build . --package /ClusterEcu_Bsw --src src --out build/ClusterEcu
```

`build/ClusterEcu/ClusterEcu` (`ClusterEcu.exe` on Windows) is now a program. Started on its own, it boots through
EcuM, starts the OS, and from then on runs `SeatbeltReminder_Run()` every 10 ms and sends `ReminderFrame` on the
virtual bus. The virtual bus is a local UDP channel, so any number of ECUs and the simulator can share it on one
PC.

## 2. A panel

The Simulation tab can show a **panel**: widgets bound to signals, so you click instead of typing values. It's a
small file you write yourself, `sim/panel.json`:

```json
{
	"format": 1,
	"widgets": [
		{ "type": "switch", "signal": "Occupied", "label": "Seat occupied" },
		{ "type": "switch", "signal": "Buckled", "label": "Belt buckled" },
		{ "type": "telltale", "signal": "Reminder", "label": "Fasten seatbelt", "icon": "warning" }
	]
}
```

Switches set a signal that a simulated ECU sends, a telltale lights up while its signal is 1. The app reads the file
in the next step. [Tutorial 04](04-interior-light.md) shows the other widgets.

## 3. Export the bus

The simulator doesn't read ARXML: it gets the bus as a small JSON file, with frames, ids, signals, bit positions and
senders. Open the **Simulation** tab. It says there's no `sim/bus.json` yet. Press **Export bus**.

```sh
vgt export bus . --out sim/bus.json
```

The ECUs of the bus appear, and the panel under them. Export again whenever you change the network, since the file
is a copy of it.

## 4. Run it

Each ECU of the bus has a role:

- **run built**: its program from `build/` runs, your code included.
- **simulate**: the simulator sends its frames, with values you set.
- **off**: nobody plays it.

Set **ClusterEcu** to *run built* and **SeatEcu** to *simulate*, then press **Start**. The dot turns to *Bus
running* and the trace fills: `SeatFrame` from the simulator every 10 ms, and `ReminderFrame` from your ECU with
`Reminder=0`.

Now flip **Seat occupied**. Within a few milliseconds `Reminder` turns 1 and the **Fasten seatbelt** telltale lights.
Flip **Belt buckled** and it goes off again. That is your C code running in a real AUTOSAR stack, and the round trip
is: simulator → bus → Can → CanIf → PduR → Com → RTE → `SeatbeltReminder_Run()` → RTE → Com → … → bus → app.

![The simulation running: Seat occupied on, the Fasten seatbelt telltale lit, Reminder=1 in the trace](img/03-simulation.png)

The trace has two modes. *Fixed* keeps one row per frame id with its latest data, its count, and its **cycle** (the
time since the last frame with that id, about 10 ms here). *Scrolling* lists every frame in order. **Record…** saves
the bus to a log file (the common candump format), and **Replay…** plays one back for the ECUs set to *off*.

The same from a terminal: start the ECU, then the simulator in a second terminal.

```bash
./build/ClusterEcu/ClusterEcu
vgt-sim run sim/bus.json --simulate SeatEcu --set Occupied=1
```

## 5. An automated test

Clicking proves it once. A test proves it every time you change something. VanGoghTools' simulator comes with a
pytest plugin: the `vgt_bench` fixture starts a bench on the bus, simulates the ECUs you name, starts your ECU, and
waits for signals with a deadline.

Make `tests/test_seatbelt.py`:

```python
def test_the_reminder_is_on_only_for_an_occupied_seat_without_a_buckled_belt(vgt_bench):
    bench = vgt_bench(BUS_JSON, simulate=["SeatEcu"])
    bench.start_ecu(str(CLUSTER))

    # booted, nobody there: off
    bench.wait_for("Reminder", 0, within_ms=STARTUP_MS)

    # someone sits down without buckling up: on
    bench.set("Occupied", 1)
    bench.wait_for("Reminder", 1, within_ms=REACTION_MS)

    # the belt is buckled: off
    bench.set("Buckled", 1)
    bench.wait_for("Reminder", 0, within_ms=REACTION_MS)
```

The full file, with `BUS_JSON`, `CLUSTER` and the timing constants, and two more cases, is
[`examples/seatbelt/tests/test_seatbelt.py`](../../examples/seatbelt/tests/test_seatbelt.py). Copy it. Then:

```bash
pytest tests --html=reports/seatbelt.html --self-contained-html --junitxml=reports/seatbelt.xml
```

`1 passed`. `reports/seatbelt.html` is a report you can open in a browser. It holds the trace of the bus during
the test. `reports/seatbelt.xml` is the JUnit format CI servers read.

### Mistake: a bug the test catches

Make a typical slip in `src/SeatbeltReminder.c`: test the belt the wrong way round, `(Local_bBuckled == 1u)`
instead of `(Local_bBuckled != 1u)`. It compiles fine. Build ClusterEcu again (**Generate** with **Build with
make**), and run pytest:

```text
>       bench.wait_for("Reminder", 1, within_ms=REACTION_MS)
E       AssertionError: Reminder never became 1 within 100 ms: 10 ReminderFrame frames came, Reminder was 0, 0, 0, 0, 0 (the last ones). ClusterEcu sends it: did it get the stimulus, and is the expected value right?
E       The last frames on the bus:
E           0.075  100        [1] 01                       SeatFrame  Occupied=1  Buckled=0
E           0.083  200        [1] 00                       ReminderFrame  Reminder=0
```

Read it from the bottom up. The bus shows the stimulus arrived (`Occupied=1 Buckled=0` in every SeatFrame). Your
ECU kept answering (`ReminderFrame` every 10 ms), but with `Reminder=0`. So the inputs are right and the frames
flow: the logic is wrong. The failure message asks exactly these two questions. Fix the comparison, build again,
and the test passes.

## Where you are

Model → configure → generate → build → run → test, all from your own model, on your own PC. That's the whole flow
of an AUTOSAR Classic project, at a small scale.

To go further:

- **Add a signal.** Give the seat a third state, say `Child` (a child seat is detected, no reminder), all the way
  through: interface, runnable, signal, PDU (bit 2), mapping, derive (into a new file, or delete the old
  `_Bsw.arxml` first), generate, code, test.
- **Change the timing.** Make the reminder's event `0.02` and watch the cycle column of `ReminderFrame`.
- **Read the generated code.** `rte/ClusterEcu/Rte.c` and `bsw/ClusterEcu/Com_Cfg.c` are written to be read, with
  the specification IDs they implement.

**Next:** [Tutorial 04, a tour of interior-light](04-interior-light.md), a bigger example with several signals in
one PDU, the car panel and the VS Code extension.
