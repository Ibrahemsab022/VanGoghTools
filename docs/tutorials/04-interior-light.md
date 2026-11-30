# Tutorial 04: A tour of interior-light

[`examples/interior-light/`](../../examples/interior-light/) is a bigger project built the same way as the
seatbelt reminder. **DoorEcu** sends the state of the four doors, and **BodyEcu** turns the interior lamp on while
any door is open. This tour shows what it adds, and the two tools you haven't used yet: the car panel and the VS
Code extension.

Its [`commands.txt`](../../examples/interior-light/commands.txt) builds it with `vgt` commands, numbered like the
steps of tutorials 01 to 03. Read it next to this page.

---

## Several signals in one PDU

The seat sent two signals in one byte. Here, `DoorPdu` carries four: `FrontLeft`, `FrontRight`, `RearLeft` and
`RearRight`, 1 bit each, at bits 0 to 3. Open the folder in the app and look at the **Network** list of the
**Design** tab: `DoorFrame` (id 0x100) holds `DoorPdu`, with the four doors at their start bits.

`vgt config derive` gives Com four `BOOLEAN` signals of 1 bit, at `ComBitPosition` 0 to 3. When one door changes,
Com packs it into the right bit without touching the others. Look at `/BodyEcu_Bsw/Com/ComConfig` in the
**Configuration** tab to see all four.

The interior light reads the four doors every 10 ms, like the seatbelt reminder. A *data received* event per door
would run it four times per frame. And like `SeatbeltReminder.c`, `src/InteriorLight.c` reads each door into its
own variable before using it. The comment there explains why (MISRA C:2012 Rule 13.2).

## The car panel

Build BodyEcu (**Configuration** → **Generate** `/BodyEcu_Bsw` with **Build with make**), then open the
**Simulation** tab, set BodyEcu to *run built* and DoorEcu to *simulate*, and press **Start**.

![interior-light's panel: the front left door open, the cabin lamp and the dome light on](img/04-panel.png)

The panel comes from [`sim/panel.json`](../../examples/interior-light/sim/panel.json). It uses every kind of widget:

| Widget | In this panel | What it does |
|---|---|---|
| `vehicle` | the car seen from above | Click a door to open or close it (it sets that door's signal). The cabin glows while `LampState` is 1. Doors can only be clicked while their ECU is simulated. |
| `switch` | Front left door | Sets a signal to 1 or 0. |
| `button` | Rear right door (hold) | Holds a signal at 1 while pressed, like a door switch you keep pushed. |
| `telltale` | Door open | Lights while its signal is 1. The icons are `door`, `speed`, `warning` and `headlight`. |
| `image` | Dome light | Shows one picture per value of a signal, here [`sim/images/`](../../examples/interior-light/sim/images/). Use your own pictures. |

[`examples/vehicle-speed/sim/panel.json`](../../examples/vehicle-speed/sim/panel.json) shows the remaining two:
a `gauge` (a speedometer) and a `slider` that sets a speed.

Every widget names its signal as `sim/bus.json` does. A widget naming a signal the bus doesn't have is refused
when the panel is read, and the message lists the signals it has. If you just renamed one in the model, export the
bus again.

## VS Code

The VanGoghTools extension for VS Code (in [`packages/vscode`](../../packages/vscode/), not on the Marketplace yet)
helps while you write the application code. Start it from the repository on interior-light:

```bash
code --extensionDevelopmentPath=packages/vscode examples/interior-light
```

Open `src/InteriorLight.c` and type `Rte_`:

- **Completion** offers exactly the RTE calls `gen/Rte_InteriorLight.h` gives this SWC: the four `Rte_Read_DoorsIn_...`
  and `Rte_Write_LampOut_LampState`. It doesn't offer DoorSensor's calls, which this SWC may not make.
- **Hover** over a call shows its documentation from the generated header, with the `SWS_Rte` requirement IDs.
- **Signature help** shows the parameters while you type the call.

The same list comes from the CLI with `vgt rte apis . --swc InteriorLight`.

The command palette (Ctrl+Shift+P) has **VanGoghTools: Generate**, **Build**, **Run** and **Test**. Each one types
the matching lines of the example's `commands.txt` into a terminal, so you see exactly what runs. The setting
`vangoghtools.vgt` says how to start `vgt`. In the repository that's `node <repo>/packages/cli/dist/main.js`, the
same as the alias from [the index](README.md#before-you-start).

## Test it

[`tests/test_interior_light.py`](../../examples/interior-light/tests/test_interior_light.py) opens and closes
doors from the simulated DoorEcu and checks the lamp, each reaction within 100 ms. Compare it with the seatbelt's
test: the same bench, more cases. One case checks that the lamp stays on while one of two open doors closes.

```bash
pytest examples/interior-light/tests --html=reports/interior-light.html --self-contained-html
```

From here, try your own project: start from an empty folder like in tutorial 01. When something is refused, the
message names the rule. The examples' `commands.txt` files show a working version of every step.
