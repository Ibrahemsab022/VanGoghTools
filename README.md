# VanGoghTools

A free, open-source toolchain for learning AUTOSAR Classic, made for students, recent graduates and researchers who
don't have access to commercial licenses.

You model your software components, put them on ECUs connected by CAN, configure the basic software, generate the C
code, write your application, and then run the ECUs on your own PC and test them. You don't need any hardware or any
paid tool.

> **This is an early trial version (0.0.1).** It works end to end on the examples and the tutorials, but it's young.
> Expect rough edges, and please report anything that breaks or confuses you.

## What you can do with it

1. **Design** data types, interfaces and software components (ports, runnables, events), and wire them together in
   a composition. You can do this in the desktop app or with the `vgt` command line, and both write the same ARXML.
2. **Generate the contract headers** (`Rte_<Swc>.h`), so you can write and compile your SWC code before any ECU
   exists.
3. **Describe the network**: ECUs, a CAN cluster, signals, PDUs and frames, and which SWC runs on which ECU.
4. **Configure the basic software.** VanGoghTools derives a first configuration from your model, and you can then
   edit it field by field. Every value is checked as you type.
5. **Generate the code and build it**: the configuration files, the RTE and a Makefile for each ECU. Each ECU builds
   with gcc into a small program that runs on your PC.
6. **Run and test**: the ECUs talk over a virtual CAN bus on your machine. A Python simulator can play the ECUs you
   haven't built, show a live trace, record and replay traffic, and run automated tests with pytest. A panel shows
   lamps, switches, gauges and a car drawing linked to the signals.

When you make a mistake, the message tells you what's wrong, why, and which rule of the AUTOSAR specification it
comes from (for example `[constr_1069]`), so you can look it up and learn from it.

## Screenshots

The desktop app, with the seatbelt tutorial project and the interior-light example.

**Design**: a composition with two software components and the connector between them.

![The Design tab showing the Seatbelt composition](docs/tutorials/img/01-composition.png)

**Configuration**: the basic software configuration derived from the model, ready to edit field by field.

![The Configuration tab with the derived ClusterEcu configuration](docs/tutorials/img/02-derive.png)

**Simulation**: two ECUs on the virtual CAN bus, with switches and a telltale linked to the signals, and the live trace under them.

![The Simulation tab running the seatbelt example](docs/tutorials/img/03-simulation.png)

The panel can also draw a car: click a door, and the dome light follows.

![The Simulation tab with the interior-light car panel](docs/tutorials/img/04-panel.png)

The `vehicle-speed` example: a sensor ECU sends the speed, the dashboard ECU (the real compiled program) turns the over-speed warning on above 120 km/h.

![The Design tab showing the VehicleSpeed composition](docs/img/vehicle-speed-design.png)

![The Simulation tab with a gauge, display and slider at 130 km/h and the over-speed warning on](docs/img/vehicle-speed-simulation.png)

## What's inside

| Part | What it is |
|---|---|
| `packages/core` | The engine: reads and writes ARXML, checks the model, and has all the generators. TypeScript. |
| `packages/cli` | `vgt`, the command line. Everything the app does, you can also do here. |
| `packages/desktop` | The desktop app (Electron): Design, Configuration and Simulation tabs. |
| `packages/vscode` | A VS Code extension: `Rte_` completion for your SWC code, plus generate, build, run and test commands. Not on the Marketplace yet. |
| `runtime` | The basic software that runs inside each virtual ECU, written from scratch: Os, EcuM, Com, PduR, CanIf, a Can driver, Det and the virtual CAN bus. |
| `simulator` | `vgt-sim`, the Python simulator and test bench (python-can, cantools). |
| `examples` | Three finished projects: `seatbelt` (the one the tutorials build), `interior-light` and `vehicle-speed`. |
| `docs/tutorials` | Step-by-step tutorials, from an empty folder to a tested ECU. |

## Getting started

You need:

- **Node.js 24** or later, and git
- **gcc and GNU make**. On Linux, `apt install gcc make`. On Windows, MinGW-w64 (for example from MSYS2 or WinLibs).
- **Python 3.10** or later, for the simulator

Then:

```bash
git clone https://github.com/Ibrahemsab022/VanGoghTools.git
cd VanGoghTools
npm install
npm run build

# the simulator, in a virtual environment inside the repo
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -e "simulator[test]"
```

Make the `vgt` command available:

```bash
alias vgt="node $PWD/packages/cli/dist/main.js"      # Linux (add it to ~/.bashrc to keep it)
```

```powershell
function vgt { node C:\path\to\VanGoghTools\packages\cli\dist\main.js @args }   # Windows PowerShell ($PROFILE)
```

Download the AUTOSAR R22-11 schema once. You need it to edit and check ARXML, both in the app and with `vgt`:

```bash
vgt schema fetch
```

Then open the app on one of the examples:

```bash
npm start -w @vangoghtools/desktop -- --project ../../examples/interior-light
```

The project path is relative to `packages/desktop`. You can also start the app with `npm start -w @vangoghtools/desktop`
and pick a folder with **Open folder…**.

## Learn with the tutorials

The best place to start is [`docs/tutorials`](docs/tutorials/README.md). Tutorials 01 to 03 build a small seatbelt
reminder on two ECUs, from an empty folder to an automated test. Tutorial 04 takes you through the interior-light
example. Each step shows the app first, with the matching `vgt` commands under it.

## Good to know

- **It's for learning, not for cars.** The ECUs run as programs on your PC, over a virtual CAN bus. Nothing here is
  meant for real vehicles or safety-related use.
- **It covers a small part of AUTOSAR**: sender/receiver communication over CAN, with the modules listed above. More
  will come step by step.
- **Tested on Linux and Windows**: CI builds and tests every change on both. macOS might work, but nobody has tried it yet.
- **Based on AUTOSAR Classic R22-11.** It is written from the public AUTOSAR specifications only. It's not certified,
  and it's not affiliated with or endorsed by the AUTOSAR partnership. AUTOSAR files such as the XML schema aren't
  included; VanGoghTools downloads them from autosar.org for you.

## License

[Apache License 2.0](LICENSE).
