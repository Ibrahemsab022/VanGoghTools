# Tutorial 01: Model two software components and write their code

**Milestone M1, the contract phase.** By the end of this tutorial you'll have modelled a small system of two
software components (SWCs), generated the headers their code is written against, and written that code so it
compiles. That's what a developer does before any ECU, bus or basic software exists.

The project is a **seatbelt reminder**:

- `SeatSensor` sends two things every 10 ms: whether the seat is **occupied**, and whether its belt is **buckled**.
- `SeatbeltReminder` reads both and turns a **reminder** telltale on while someone sits there unbuckled.

Tutorials 02 and 03 put these two SWCs on two ECUs, connect them over CAN, and run and test them. The finished
project is [`examples/seatbelt/`](../../examples/seatbelt/) in the repository, if you get lost.

Every step is shown in the desktop app first. Under it, **Same from the CLI** gives the `vgt` commands that do
exactly the same, byte for byte. Use whichever you like, or mix them: they read and write the same files.

Before you start, set things up as [the index](README.md#before-you-start) says.

---

## 1. Open an empty folder

Make a new, empty folder, for example `seatbelt`, and open it in the app with **Open folder…**. The status bar says
*No problems*, and the folder's name shows at the top right.

A VanGoghTools project is just a folder of `.arxml` files, AUTOSAR's XML format. The app and `vgt` load every
`.arxml` in the folder together, so it doesn't matter which file an element is in. We'll keep one file per topic,
like the examples do. In the terminal, `cd` into the same folder: every command below runs there.

## 2. The data types

Open the **Design** tab. The left side lists what's in the model (nothing yet), the right side has the forms that
add to it, each folded to its name. Unfold **New data type** and add three types:

| Path | Type of |
|---|---|
| `/DataTypes/boolean` | (leave empty) |
| `/DataTypes/SeatState_T` | `/DataTypes/boolean` |
| `/DataTypes/Reminder_T` | `/DataTypes/boolean` |

The path is the element's *package* and *short name*, like a file path. AUTOSAR refers to everything by such a path.

`boolean` with no "type of" is a *primitive* type: the generator takes it from `Platform_Types.h` (`boolean`,
`TRUE`, `FALSE`). `SeatState_T` and `Reminder_T` are new names for it. Your code reads better with them, and the
configurator still knows they're booleans: in tutorial 02 the CAN signals become 1-bit `BOOLEAN` signals because of
this.

The file field stays empty: new types go into `DataTypes.arxml`, the default the form shows.

![The Design tab with the three data types on the left](img/01-data-types.png)

**Same from the CLI**

```sh
vgt datatype new DataTypes.arxml /DataTypes/boolean
vgt datatype new DataTypes.arxml /DataTypes/SeatState_T --type-of /DataTypes/boolean
vgt datatype new DataTypes.arxml /DataTypes/Reminder_T --type-of /DataTypes/boolean
```

## 3. The interfaces

An *interface* says what travels between two SWCs. A **sender/receiver interface** carries data elements: values
that one side writes and the other reads, here every 10 ms.

Unfold **New interface**. The seat sends both its states together, so one interface gets two data elements (press
**Add data element** for the second row):

- Path `/Interfaces/Seat_If`, data `Occupied` of type `/DataTypes/SeatState_T` and `Buckled` of type `/DataTypes/SeatState_T`
- Path `/Interfaces/Reminder_If`, data `Reminder` of type `/DataTypes/Reminder_T`

**Same from the CLI**

```sh
vgt interface new Interfaces.arxml /Interfaces/Seat_If --data Occupied:/DataTypes/SeatState_T --data Buckled:/DataTypes/SeatState_T
vgt interface new Interfaces.arxml /Interfaces/Reminder_If --data Reminder:/DataTypes/Reminder_T
```

## 4. The seat sensor SWC

A SWC is a piece of application software with **ports** (where data goes in and out), **runnables** (its C
functions) and **events** (what makes the RTE call a runnable).

1. Unfold **New component**, path `/Swcs/SeatSensor`. It goes into its own file, `SeatSensor.arxml`.
2. Click **SeatSensor** in the list on the left. Its details open, with forms for its ports, runnables and events.
3. **Add port**: name `SeatOut`, direction *provides (P-port)*, interface `/Interfaces/Seat_If`. A *provided* port
   sends; a *required* port receives.
4. **Add runnable**: name `SeatSensor_Run`. Press **Add data access** twice and pick *sends* `SeatOut/Occupied` and
   *sends* `SeatOut/Buckled`. Declaring what a runnable sends is what makes the generator give it exactly those RTE
   calls, and no others.
5. **Add event**: name `Ev_10ms`, trigger *timing*, period `0.01` (seconds), starts `SeatSensor_Run`. The RTE will
   call `SeatSensor_Run()` every 10 ms.

![SeatSensor's details: its port, runnable and event](img/01-seat-sensor.png)

**Same from the CLI**

```sh
vgt swc new SeatSensor.arxml /Swcs/SeatSensor
vgt port add SeatSensor.arxml /Swcs/SeatSensor SeatOut --provides /Interfaces/Seat_If
vgt runnable add SeatSensor.arxml /Swcs/SeatSensor SeatSensor_Run --sends SeatOut/Occupied --sends SeatOut/Buckled
vgt event add SeatSensor.arxml /Swcs/SeatSensor Ev_10ms --timing 0.01 --starts SeatSensor_Run
```

## 5. The seatbelt reminder SWC

The same again, for `/Swcs/SeatbeltReminder` (in `SeatbeltReminder.arxml`), with two ports:

- `SeatIn`, *requires (R-port)*, `/Interfaces/Seat_If`: the seat comes in here.
- `ReminderOut`, *provides (P-port)*, `/Interfaces/Reminder_If`: the reminder goes out here.

```sh
vgt swc new SeatbeltReminder.arxml /Swcs/SeatbeltReminder
vgt port add SeatbeltReminder.arxml /Swcs/SeatbeltReminder SeatIn --requires /Interfaces/Seat_If
vgt port add SeatbeltReminder.arxml /Swcs/SeatbeltReminder ReminderOut --provides /Interfaces/Reminder_If
```

### Mistake: sending through a port that receives

Now add the runnable `SeatbeltReminder_Run` with three data accesses, but get the first one wrong on purpose: pick
*sends* `SeatIn/Occupied` (it should be *receives*), *receives* `SeatIn/Buckled` and *sends* `ReminderOut/Reminder`.
The app refuses, and the file stays as it was:

```sh mistake
vgt runnable add SeatbeltReminder.arxml /Swcs/SeatbeltReminder SeatbeltReminder_Run --sends SeatIn/Occupied --receives SeatIn/Buckled --sends ReminderOut/Reminder
```

```text
error: SeatbeltReminder.arxml was not changed, this edit would break the model:
SeatbeltReminder.arxml:46:27: error: "Send_Occupied" is a send point but "SeatIn" is a R port. A send point needs a P or PR port [constr_2004].
```

Every error names the rule it comes from. `constr_2004` is a constraint of the AUTOSAR *Software Component
Template*: a runnable can only send through a port that provides. Look the ID up in that document when a message
isn't clear enough. `Send_Occupied` is the name VanGoghTools gives the send point it would have written.

![The app refusing the runnable, with the constr_2004 message](img/01-mistake-send-point.png)

Fix the first access to *receives* `SeatIn/Occupied`, add the runnable, then its event:

```sh
vgt runnable add SeatbeltReminder.arxml /Swcs/SeatbeltReminder SeatbeltReminder_Run --receives SeatIn/Occupied --receives SeatIn/Buckled --sends ReminderOut/Reminder
vgt event add SeatbeltReminder.arxml /Swcs/SeatbeltReminder Ev_10ms --timing 0.01 --starts SeatbeltReminder_Run
```

The reminder reads the seat every 10 ms rather than when new data arrives. Both data elements arrive in one CAN
frame (tutorial 02), so a *data received* event per element would run it twice per frame.

## 6. The composition

A **composition** puts SWCs together and wires their ports. Each use of a SWC in it is a *component* (an instance,
with its own name), and each wire is an *assembly connector*.

1. Unfold **New composition**, path `/Compositions/Seatbelt` (into `Composition.arxml`), and click it on the left.
   The right side shows its diagram.
2. **Add component** twice: `Seat` of type `/Swcs/SeatSensor`, and `Warning` of type `/Swcs/SeatbeltReminder`.

```sh
vgt composition new Composition.arxml /Compositions/Seatbelt
vgt component add Composition.arxml /Compositions/Seatbelt Seat --type /Swcs/SeatSensor
vgt component add Composition.arxml /Compositions/Seatbelt Warning --type /Swcs/SeatbeltReminder
```

### Mistake: wiring two different interfaces

Open **Add connector**, name it `SeatState`, and pick the wrong provider on purpose: `Warning/ReminderOut` to the
requester `Warning/SeatIn`.

```sh mistake
vgt connector add Composition.arxml /Compositions/Seatbelt SeatState --provider Warning/ReminderOut --requester Warning/SeatIn
```

```text
error: Composition.arxml was not changed, this edit would break the model:
Composition.arxml:23:13: error: "SeatState" connects "/Interfaces/Reminder_If" to "/Interfaces/Seat_If", but "/Interfaces/Reminder_If" has no data element "Occupied". Different interfaces only fit when every data element the receiver needs exists with the same short name on the sender's side [constr_1069].
Composition.arxml:23:13: error: "SeatState" connects "/Interfaces/Reminder_If" to "/Interfaces/Seat_If", but "/Interfaces/Reminder_If" has no data element "Buckled". Different interfaces only fit when every data element the receiver needs exists with the same short name on the sender's side [constr_1069].
```

Two ports may have different interfaces, but then the sender must have every data element the receiver needs
(`constr_1069`). `SeatIn` needs `Occupied` and `Buckled`, and the reminder has neither.

![The app refusing the connector, with the constr_1069 messages](img/01-mistake-connector.png)

Pick the right provider, `Seat/SeatOut`. You can also draw the connector in the diagram: drag from the `SeatOut`
port of `Seat` to the `SeatIn` port of `Warning`, and the form fills itself in.

```sh
vgt connector add Composition.arxml /Compositions/Seatbelt SeatState --provider Seat/SeatOut --requester Warning/SeatIn
```

![The Seatbelt composition with the SeatState connector](img/01-composition.png)

## 7. Generate the contract headers

Your code talks to other SWCs only through the RTE, the generated layer between them. In the **contract phase**
the generator writes, per SWC, the header with exactly the RTE calls that SWC may make, before any ECU exists.

Under **Contract phase**, press **Generate**. The app writes `gen/`:

- `Rte_SeatSensor.h`: `Rte_Write_SeatOut_Occupied()`, `Rte_Write_SeatOut_Buckled()` and the prototype of
  `SeatSensor_Run()`. Nothing else, because that's all the model lets `SeatSensor` do.
- `Rte_SeatbeltReminder.h`: `Rte_Read_SeatIn_Occupied()`, `Rte_Read_SeatIn_Buckled()` and
  `Rte_Write_ReminderOut_Reminder()`.
- `Rte_<Swc>_Type.h`, `Rte_Type.h`, `Std_Types.h`, `Platform_Types.h` and the `<Swc>_MemMap.h` headers they need.

Open `gen/Rte_SeatbeltReminder.h`: each function has a comment with the requirement IDs of the RTE specification it
implements (`SWS_Rte_...`).

![The contract headers generated into gen/](img/01-contract.png)

```sh
vgt generate contract . --out gen
```

## 8. Write the code

The generator writes only the headers. You write the `.c` files yourself: make a folder `src` with one C file per
SWC, named after it. Each file:

- includes its SWC's header, `Rte_<Swc>.h`,
- defines one function per runnable, with the runnable's name (the RTE calls it by that name),
- talks to other SWCs only through the calls in that header:
  - `Rte_Write_<Port>_<Data>(value)` sends a value,
  - `Rte_Read_<Port>_<Data>(&value)` gets the last value received, and returns `RTE_E_OK` when it's valid.

`src/SeatSensor.c`, the part that matters:

```c
#include "Rte_SeatSensor.h"

void SeatSensor_Run(void)
{
	(void)Rte_Write_SeatOut_Occupied(0u);
	(void)Rte_Write_SeatOut_Buckled(0u);
}
```

It always sends "empty, unbuckled": a virtual ECU has no seat mat or belt switch. In tutorial 03 the simulator sends
the seat's values instead.

`src/SeatbeltReminder.c`, the part that matters:

```c
#include "Rte_SeatbeltReminder.h"

void SeatbeltReminder_Run(void)
{
	SeatState_T Local_bOccupied = 0u;
	SeatState_T Local_bBuckled = 0u;
	Reminder_T Local_bReminder = 0u;

	Std_ReturnType Local_u8OccupiedState = Rte_Read_SeatIn_Occupied(&Local_bOccupied);
	Std_ReturnType Local_u8BuckledState = Rte_Read_SeatIn_Buckled(&Local_bBuckled);

	/*only a seat the RTE confirmed as occupied counts, and only a belt it confirmed as buckled silences the reminder*/
	if ((Local_u8OccupiedState == RTE_E_OK) && (Local_bOccupied == 1u))
	{
		if ((Local_u8BuckledState != RTE_E_OK) || (Local_bBuckled != 1u))
		{
			Local_bReminder = 1u;
		}
	}

	(void)Rte_Write_ReminderOut_Reminder(Local_bReminder);
}
```

The full files in [`examples/seatbelt/src/`](../../examples/seatbelt/src/) also have a file header and two
memory-mapping blocks (`#define SeatSensor_START_SEC_CODE` + `#include "SeatSensor_MemMap.h"`) around the runnable,
which put its code in the SWC's memory section. Copy both files from there.

If you use VS Code, the VanGoghTools extension completes `Rte_` with exactly the calls in your SWC's header, and
shows their documentation on hover (see [tutorial 04](04-interior-light.md#vs-code)).

Now compile both against the contract headers alone. This is milestone M1:

```bash
gcc -std=c99 -pedantic -Wall -Wextra -Werror -I gen -c src/SeatSensor.c -o SeatSensor.o
gcc -std=c99 -pedantic -Wall -Wextra -Werror -I gen -c src/SeatbeltReminder.c -o SeatbeltReminder.o
```

No output means it compiled. If gcc says `implicit declaration of function 'Rte_Read_SeatIn_Buckled'`, the
runnable is missing that data access, so its header has no such call. Fix the runnable (step 5), generate again and
recompile.

Try calling something that isn't in your contract, like
`Rte_Write_SeatOut_Occupied(1u)` from `SeatbeltReminder.c`, and gcc stops you: that SWC has no such port. The
contract is the model, enforced by the compiler.

You can delete the two `.o` files: the real build comes in tutorial 03.

**Next:** [Tutorial 02, the network and the configuration](02-network-and-config.md).
