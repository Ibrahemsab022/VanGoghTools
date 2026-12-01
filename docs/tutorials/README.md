# VanGoghTools tutorials

Learn the AUTOSAR Classic workflow by doing it: model software components, put them on ECUs connected by CAN,
configure and generate the basic software, build virtual ECUs, run them and test them. You need no commercial tool
and no hardware.

| Tutorial | You learn | Milestone |
|---|---|---|
| [01: Model two software components and write their code](01-model-a-swc.md) | data types, interfaces, SWCs, ports, runnables, events, compositions, the contract phase | M1: application code compiles against the generated headers |
| [02: Put the SWCs on ECUs, connect them over CAN, configure the basic software](02-network-and-config.md) | system, ECUs, CAN cluster, signals, PDUs, frames, mappings, ECU extract, BSW configuration, RTE | M2: every file of both ECUs is generated |
| [03: Build the ECUs, run them on the virtual bus, test the reminder](03-build-run-test.md) | build, virtual bus, simulation, panel, trace, record and replay, automated tests with reports | M3: the whole flow, model to test |
| [04: A tour of interior-light](04-interior-light.md) | several signals in one PDU, the car panel, the VS Code extension | — |

Tutorials 01 to 03 build one small project from an empty folder: a **seatbelt reminder** on two ECUs. The finished
project is [`examples/seatbelt/`](../../examples/seatbelt/).

## How to read them

Every step is shown in the **desktop app** first. Under it, **Same from the CLI** gives the `vgt` commands that do
exactly the same thing: they write the same files, byte for byte. Use the app, the terminal, or both.

Each tutorial also makes a few **mistakes on purpose** and shows you the real error message. Every message says
what's wrong and why, and names the rule of the AUTOSAR specification it comes from, like `[constr_1069]` or
`[TPS_SYST_01030]`. You'll make these mistakes yourself sooner or later, and then you'll recognise them.

The commands and error messages in these pages are checked automatically. A test replays every `vgt` block of
tutorials 01 to 03 and compares the result with `examples/seatbelt/`, so the tutorials can't drift from the tool.

VanGoghTools is **based on AUTOSAR Classic R22-11**. It is not a certified AUTOSAR implementation, and it is
written from the public AUTOSAR specifications only.

## Before you start

You need:

- **Node.js 24** or later, and git.
- **gcc and GNU make**, for tutorial 01's compile check and tutorial 03's build. On Linux, `apt install gcc make`
  (or your distribution's equivalent). On Windows, MinGW-w64, for example from MSYS2 or WinLibs (`make` may be called
  `mingw32-make` there, which VanGoghTools finds too).
- **Python 3.10** or later, for the simulator in tutorial 03.

Get VanGoghTools and build it:

```bash
git clone <the VanGoghTools repository> VanGoghTools
cd VanGoghTools
npm install
npm run build
```

Make the `vgt` command available in your terminal. It's the CLI in `packages/cli/dist/main.js`:

```bash
# Linux and macOS (put it in your ~/.bashrc to keep it)
alias vgt="node $PWD/packages/cli/dist/main.js"
```

```powershell
# Windows PowerShell (put it in your $PROFILE to keep it)
function vgt { node C:\path\to\VanGoghTools\packages\cli\dist\main.js @args }
```

Get the AUTOSAR R22-11 schema once (about 9 MB). The app and `vgt` need it to edit and check ARXML:

```bash
vgt schema fetch
```

If that download fails, download
[the zip](https://www.autosar.org/fileadmin/standards/R22-11/FO/AUTOSAR_MMOD_XMLSchema.zip) in a browser and run
`vgt schema fetch --from <downloaded.zip>`.

Install the simulator in a Python virtual environment (for tutorial 03):

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -e "simulator[test]"
```

Start the desktop app with the environment active, so it finds the simulator:

```bash
npm start -w @vangoghtools/desktop
```

Licensed under the Apache License 2.0, like the rest of VanGoghTools.
