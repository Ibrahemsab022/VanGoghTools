# Contributing to VanGoghTools

Thanks for helping make AUTOSAR tooling accessible to students and researchers.

## License
VanGoghTools is licensed under the [Apache License 2.0](LICENSE). By contributing, you agree that your contributions are licensed under the same terms.

## Clean-room policy (mandatory)
- Do **not** contribute anything derived from Vector, Elektrobit, ETAS or other commercial tools or stacks: source code, generated code, documentation, UI designs, file formats or product names.
- If you have access to such material through your employer or university, don't use it as a reference for your contribution. Use the AUTOSAR specifications only.
- By opening a pull request you confirm that your contribution is your own work and complies with this policy.

## Spec adherence
- Cite the AUTOSAR requirement ID (e.g. `[SWS_Com_00123]`) for every rule, generator output or API you implement, in both the code and the test.
- Target release: AUTOSAR Classic **R22-11**.
- Don't describe the project as "AUTOSAR compliant" or "certified".

## How we work
- **Think first:** state your assumptions in the PR description; open an issue if something is unclear.
- **Keep it simple:** write the minimum code that solves the problem, with no speculative features.
- **Keep changes surgical:** every changed line should relate to the PR's purpose. No drive-by refactors.
- **Make it verifiable:** each PR states its success criteria and includes tests that prove them.

## Technical requirements
- The core library must not depend on Electron or VS Code. Every GUI feature must also be available from the CLI.
- Generated C code must be deterministic, MISRA C:2012-oriented and free of dynamic memory.
- Generators need golden-file tests.
- Strict TypeScript; lint and CI must pass on Windows and Linux.
- Error messages should explain *why* and reference the relevant spec section.

## Coding style
All source files follow the maintainer's style: a standard file header with `@author`, section banners, a function doc block (Description / Parameters / Returns / Preconditions / Side effects / Post Conditions / Synch/Asynch / Reentrancy), short human comments, Allman braces and tabs (spaces in Python). In C, AUTOSAR names are used for public APIs, and `Copy_`/`Local_` prefixes for parameters and locals.

## Desktop app
`npm run build`, then `npm start -w @vangoghtools/desktop -- --project ../../examples/interior-light` (the folder is relative to `packages/desktop`). Its UI test: `npm run e2e`, on Linux without a screen `xvfb-run -a npm run e2e`.

The Design tab adds and removes data types, interfaces, components (with ports, runnables and events), compositions (with components and connectors) and the network (system, ECUs, CAN cluster, signals, PDUs, frames, and the SWC-to-ECU and data mappings). Its Generate contract headers writes `gen/` like `vgt generate contract`, before any ECU exists. Every edit goes through the core's `author()`, the same as the matching vgt command (`datatype new`, `port add`, ..., `element remove`), so both write the same files. An edit that would break the model is refused with what it would break, and nothing is written. Editing needs the cached schema (`vgt schema fetch`), and so does its UI test (`e2e/design.e2e.ts`, which builds interior-light's model and network in an empty folder and compares it with the example's files). A folder without .arxml files opens empty, so a model can be started in the app. A selected composition is drawn with React Flow (its layout is computed each time, ARXML has no place for positions): drag from a provided port to a required one to fill the connector form, select a connector or component and press Delete to remove it.

The Configuration tab shows each package's module configurations as a tree. Selecting a container shows a field for every parameter and reference its definition allows, with the definition's spec ID, description, multiplicity and range (read by the core's `readEcucConfig`). While you type, the edit is checked by the core without being written, and its message (with the spec ID) shows under the field. Enter saves it like `vgt config set`, and a pick from a list is saved right away. Containers and modules are added and removed like `vgt config add/remove`. Derive runs `vgt config derive` into `<Ecu>_Bsw.arxml`. Generate runs `vgt generate contract/config/rte/build` for one package in the examples' layout (`gen/`, `bsw/<Ecu>`, `rte/<Ecu>`, `build/<Ecu>` with `--src src`). With Build with make it then runs make in the build folder like `vgt build` (the core's `makeBuild`, with `mingw32-make` as the fallback), and shows its output. Its UI test (`e2e/config.e2e.ts`) derives and generates interior-light in a folder with only its model and compares the result with the example's files.

The Simulation tab runs the project's `sim/bus.json` on the virtual bus: each ECU is run from its `vgt build` output (`build/<Ecu>/<Ecu>`), simulated by vgt-sim, or left off (a replay plays the frames of the ECUs that are off). The trace shows each frame's time, ID, DLC, name, sender (from bus.json), data, signals and cycle (the time since the previous frame with the same ID), either fixed (one row per ID, with a count) or scrolling (every frame in order, the last 1000). Export bus writes `sim/bus.json` like `vgt export bus`, and is offered when the file is missing. It runs `vgt-sim` from the repo's `.venv` (`pip install -e simulator` there), or from PATH when there's no `.venv`. Its UI test needs that too, and a built BodyEcu: build it as `examples/interior-light/commands.txt` says, otherwise the test is skipped.

A project's `sim/panel.json` (written by hand, our own format) adds a panel above the trace, with widgets bound to bus signals by name (raw values): `vehicle` (a top view with four door signals and a cabin lamp), `lamp`, `gauge` (`min`/`max`, optional `unit`), `slider` (`min`/`max`), `switch` and `button` (optional `on` value, off is 0; a button sends `on` only while held), `telltale` (`icon`: `door`, `speed`, `warning` or `headlight`), `display` (seven segments, optional `unit`) and `image` (your own pictures: `images` maps raw values to `.svg`/`.png`/`.jpg` files under `sim/`). The doors, sliders, switches and buttons set their signal only while the ECU that sends it is simulated. The app checks the file against `sim/bus.json` and says what to fix. See both examples' `sim/panel.json`. Its UI test (`e2e/panel.e2e.ts`) also needs a built DashboardEcu (`examples/vehicle-speed/commands.txt`).

## Tutorials
`docs/tutorials/` teaches the workflow on the `examples/seatbelt` project, app first with the matching `vgt` commands. Two tests keep them honest. `packages/cli/test/tutorial.real.test.ts` replays the `vgt` lines of tutorials 01-03: their ```` ```sh ```` blocks must be exactly `examples/seatbelt/commands.txt`, in its order, and give the committed example. A ```` ```sh mistake ```` block holds one command that must be refused with the output in the ```` ```text ```` block after it. `packages/desktop/e2e/tutorial.e2e.ts` does the same steps in the app, mistakes included, and compares the folder with the example. The pictures in `docs/tutorials/img/` come from that test: retake them on Linux after a UI change with `VGT_SCREENSHOTS=1 npx playwright test -c packages/desktop/playwright.config.ts tutorial` (light theme, 1280 × 800, with the venv active and make installed, so the build and simulation pictures are taken too; tutorial 04's needs interior-light's BodyEcu built).

## VS Code extension
`packages/vscode`, not published yet: `npm run build`, then `code --extensionDevelopmentPath=packages/vscode examples/interior-light`. In `src/<Swc>.c`, typing `Rte_` offers the Rte APIs that SWC may call (the same list as `vgt rte apis <folder> --swc <Swc>`), with hover and signature help showing the doc block of `gen/Rte_<Swc>.h`. The commands VanGoghTools: Generate, Build, Run and Test type the matching `vgt`, `vgt-sim` and `pytest` lines of the example's `commands.txt` into a terminal. The `vangoghtools.vgt` setting says how to start vgt (in the repo: `node <repo>/packages/cli/dist/main.js`). `vgt-sim` and `pytest` come from PATH. Its smoke test downloads VS Code 1.100.0 (the oldest the extension supports) into `packages/vscode/.vscode-test`: `npm run e2e:vscode`, on Linux without a screen `xvfb-run -a npm run e2e:vscode`.
