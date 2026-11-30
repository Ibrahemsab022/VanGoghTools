# Tutorial 02: Put the SWCs on ECUs, connect them over CAN, configure the basic software

**Milestone M2.** In [tutorial 01](01-model-a-swc.md) the two SWCs talk through a connector, as if they ran
side by side. Here they get their own ECUs: `SeatSensor` runs on **SeatEcu** (in the seat), `SeatbeltReminder` on
**ClusterEcu** (the instrument cluster). The connector now crosses a CAN bus, so we describe the bus, its frames and
its signals. Then we derive and generate the **basic software (BSW)** that moves the data: Com, PduR, CanIf, Can, the
OS and the RTE of each ECU.

Start from the folder you finished tutorial 01 with, open in the app.

---

## 1. The system and its ECUs

The **system** is the top of the description: which composition it's about (its *root*), and what's on the
network. Open the **Design** tab and scroll to **Network**.

1. **New system**: path `/System/SeatbeltSystem`, root composition `/Compositions/Seatbelt`. Network elements go into
   `Network.arxml`.
2. **New ECU** twice: `/Ecus/SeatEcu` and `/Ecus/ClusterEcu`.
3. **New CAN cluster**: path `/Network/CarCan`, baudrate `500000` (bit/s). Press **Add ECU** for a second row and
   pick both ECUs. This gives each ECU a CAN controller and connects it to the cluster's channel.

The baudrate field only takes a whole number. Type `fast` and the app tells you so before writing anything.

```sh
vgt system new Network.arxml /System/SeatbeltSystem --root /Compositions/Seatbelt
vgt ecu new Network.arxml /Ecus/SeatEcu
vgt ecu new Network.arxml /Ecus/ClusterEcu
vgt can new Network.arxml /Network/CarCan --baudrate 500000 --ecus /Ecus/SeatEcu,/Ecus/ClusterEcu
```

## 2. Signals, PDUs and frames

What crosses the bus is built in three layers:

- A **signal** is one value on the bus, with a length in bits. `Occupied` and `Buckled` need 1 bit each. For each
  signal, VanGoghTools also makes a **system signal** (`Occupied_System`): the value independent of any bus, which
  step 3 maps the SWC's data onto.
- A **PDU** (protocol data unit) packs signals at their start bits. `SeatPdu` is 1 byte: `Occupied` at bit 0,
  `Buckled` at bit 1.
- A **frame** carries a PDU on the CAN cluster, with a CAN id, one sender and its receivers.

Add, in this order:

1. **New signal** `/Signals/Occupied`, length `1`, then `/Signals/Buckled`, length `1`.
2. **New PDU** `/Pdus/SeatPdu`, length `1` (byte). Press **Add signal** for a second row: `/Signals/Occupied` at start
   bit `0`, `/Signals/Buckled` at start bit `1`.
3. **New frame** `/Frames/SeatFrame`: CAN cluster `/Network/CarCan`, id `0x100`, PDU `/Pdus/SeatPdu`, sender
   `/Ecus/SeatEcu`, receiver `/Ecus/ClusterEcu`.
4. The reminder the same way: signal `/Signals/Reminder` (1 bit), PDU `/Pdus/ReminderPdu` (1 byte, `Reminder` at bit
   0), frame `/Frames/ReminderFrame` with id `0x200` from `ClusterEcu` to `SeatEcu`.

A frame needs at least one receiver, and no SWC on SeatEcu reads the reminder, but a real seat module might, to
light a small lamp in the seat. That's why SeatEcu receives it.

```sh
vgt signal new Network.arxml /Signals/Occupied --length 1
vgt signal new Network.arxml /Signals/Buckled --length 1
vgt pdu new Network.arxml /Pdus/SeatPdu --length 1 --signal /Signals/Occupied@0 --signal /Signals/Buckled@1
vgt frame new Network.arxml /Frames/SeatFrame --can /Network/CarCan --id 0x100 --pdu /Pdus/SeatPdu --sender /Ecus/SeatEcu --receivers /Ecus/ClusterEcu
vgt signal new Network.arxml /Signals/Reminder --length 1
vgt pdu new Network.arxml /Pdus/ReminderPdu --length 1 --signal /Signals/Reminder@0
vgt frame new Network.arxml /Frames/ReminderFrame --can /Network/CarCan --id 0x200 --pdu /Pdus/ReminderPdu --sender /Ecus/ClusterEcu --receivers /Ecus/SeatEcu
```

The **Network** list on the left now shows the frames, each with its PDU and its signals at their start bits.

![The Network list: the system, two ECUs, the CAN cluster and both frames](img/02-network.png)

## 3. The mapping

Two mappings connect the software to the network:

- **Map component** puts a component of the root composition on an ECU.
- **Map data** says which system signal carries a data element its component sends.

Put the seat sensor on its ECU: **Map component**, system `/System/SeatbeltSystem`, component `Seat`, ECU
`/Ecus/SeatEcu`.

```sh
vgt map swc Network.arxml /System/SeatbeltSystem Seat --ecu /Ecus/SeatEcu
```

### Mistake: an ECU before the data has signals

Now put `Warning` on `/Ecus/ClusterEcu` the same way:

```sh mistake
vgt map swc Network.arxml /System/SeatbeltSystem Warning --ecu /Ecus/ClusterEcu
```

```text
error: Network.arxml was not changed, this edit would break the model:
Composition.arxml:23:13: error: Connector "/Compositions/Seatbelt/SeatState" links "/Compositions/Seatbelt/Seat" (on "/Ecus/SeatEcu") to "/Compositions/Seatbelt/Warning" (on "/Ecus/ClusterEcu"), so its data element "Occupied" travels over the network, but no SENDER-RECEIVER-TO-SIGNAL-MAPPING says which system signal carries it. Map it, e.g. "vgt map data <file.arxml> /System/SeatbeltSystem Seat/SeatOut/Occupied --signal </Path/To/SystemSignal>" [TPS_SYST_01030, TPS_SystemTemplate §14.2.3].
Composition.arxml:23:13: error: Connector "/Compositions/Seatbelt/SeatState" links "/Compositions/Seatbelt/Seat" (on "/Ecus/SeatEcu") to "/Compositions/Seatbelt/Warning" (on "/Ecus/ClusterEcu"), so its data element "Buckled" travels over the network, but no SENDER-RECEIVER-TO-SIGNAL-MAPPING says which system signal carries it. Map it, e.g. "vgt map data <file.arxml> /System/SeatbeltSystem Seat/SeatOut/Buckled --signal </Path/To/SystemSignal>" [TPS_SYST_01030, TPS_SystemTemplate §14.2.3].
```

With `Warning` on another ECU, the `SeatState` connector would cross the bus. But nothing says which signal carries
`Occupied` and `Buckled`, so the RTE couldn't send them anywhere. The error points at the connector, says why, and
gives the command that fixes it. `TPS_SYST_01030` is the System Template's rule for this mapping.

![The app refusing to map Warning, with the TPS_SYST_01030 messages](img/02-mistake-mapping.png)

So map the data first: **Map data**, system `/System/SeatbeltSystem`, and for each data element the system signal
that carries it. The form offers only what a component *sends*. Mapping the sending side is enough, because the
connector already says who receives it.

| Data | System signal |
|---|---|
| `Seat/SeatOut/Occupied` | `/Signals/Occupied_System` |
| `Seat/SeatOut/Buckled` | `/Signals/Buckled_System` |
| `Warning/ReminderOut/Reminder` | `/Signals/Reminder_System` |

Then map `Warning` to `/Ecus/ClusterEcu` again. It works now.

```sh
vgt map data Network.arxml /System/SeatbeltSystem Seat/SeatOut/Occupied --signal /Signals/Occupied_System
vgt map data Network.arxml /System/SeatbeltSystem Seat/SeatOut/Buckled --signal /Signals/Buckled_System
vgt map data Network.arxml /System/SeatbeltSystem Warning/ReminderOut/Reminder --signal /Signals/Reminder_System
vgt map swc Network.arxml /System/SeatbeltSystem Warning --ecu /Ecus/ClusterEcu
```

## 4. What each ECU sees (CLI)

`vgt extract` shows one ECU's part of the system: what it runs, sends and receives. The app derives the
configuration straight from the model and doesn't need this step, but the view is a good check that the mapping
says what you meant:

```sh
vgt extract . --ecu /Ecus/SeatEcu --out extract/SeatEcu.txt
vgt extract . --ecu /Ecus/ClusterEcu --out extract/ClusterEcu.txt
vgt extract . --ecu /Ecus/SeatEcu --out extract/SeatEcu.arxml
vgt extract . --ecu /Ecus/ClusterEcu --out extract/ClusterEcu.arxml
```

`extract/ClusterEcu.txt` reads:

```text
Software components on this ECU [TPS_SYST_01140]
  Warning (/Compositions/Seatbelt/Warning): /Swcs/SeatbeltReminder

Frames this ECU receives [TPS_SystemTemplate 14.4.1]
  SeatFrame: CAN id 0x100 (standard), 1 bytes, on /Network/CarCan/CarCan_Channel (500000 bit/s)
    PDU SeatPdu: 1 bytes, at bit 0 of the frame
      Occupied: start bit 0, 1 bits, little endian, system signal /Signals/Occupied_System
        to Warning/SeatIn/Occupied [TPS_SYST_01050]
```

The `.arxml` versions are the standard *ECU extract*, for other AUTOSAR tools.

## 5. Derive the basic software configuration

Each ECU needs its BSW configured: Com must know the PDU's signals and their bit positions, PduR the routes, CanIf
and Can the frames and the controller, the OS the tasks and alarms that run the runnables every 10 ms, the RTE which
task calls which runnable. All of this follows from the model, so VanGoghTools *derives* it.

Open the **Configuration** tab. In **Derive configuration**, pick ECU `/Ecus/SeatEcu` and press **Derive**. The file
defaults to `SeatEcu_Bsw.arxml`. Then do the same for `/Ecus/ClusterEcu`.

The result lists the values the model doesn't say and that VanGoghTools chose for the virtual ECU, each with its
reason, like *main functions run every 10 ms on the virtual ECU*. You can change any of them.

![The Configuration tab after deriving both ECUs](img/02-derive.png)

```sh
vgt config derive SeatEcu_Bsw.arxml --ecu /Ecus/SeatEcu
vgt config derive ClusterEcu_Bsw.arxml --ecu /Ecus/ClusterEcu
```

The left side now shows each ECU's modules: EcuC, Com, PduR, CanIf, Can, Det, Os, Rte, EcuM. Unfold
`/ClusterEcu_Bsw` → **Com** → **ComConfig** and click **SeatPdu**: the form shows its parameters. Each field names
its parameter's ID in the module's specification (`ECUC_Com_...`), and its value is checked while you type.

### Mistake: a value out of range

In SeatPdu's form, type `70000` into **ComIPduHandleId**. Before you save, the field says why it can't be:

```sh mistake
vgt config set ClusterEcu_Bsw.arxml /ClusterEcu_Bsw/Com/ComConfig/SeatPdu ComIPduHandleId=70000
```

```text
error: ClusterEcu_Bsw.arxml was not changed, this edit would break the model:
ClusterEcu_Bsw.arxml:144:23: error: ComIPduHandleId = "70000": outside the allowed range 0..65535 [TPS_ECUC_02027].
```

A handle id is how the other modules name this PDU when they call Com. Its definition allows 0 to 65535, and
`TPS_ECUC_02027` is the rule that a value must stay inside its definition's range. Put the derived value, `1`, back.

![ComIPduHandleId at 70000, refused while typing](img/02-mistake-range.png)

## 6. Generate the configuration and the RTE

In **Generate**, pick package `/SeatEcu_Bsw` and press **Generate**, then the same for `/ClusterEcu_Bsw`. For each
ECU the app writes:

- `gen/`: the contract headers again, unchanged.
- `bsw/<Ecu>/`: the configuration as C, like `Com_Cfg.h` (the signals' symbolic names and sizes) and `Com_Cfg.c`
  (the signal and PDU tables Com works from), `Os_Cfg.c` (tasks and alarms), and the same for every other module.
- `rte/<Ecu>/`: `Rte.c`, the RTE itself. Here reading `Occupied` becomes a call to `Com_ReceiveSignal()`, and
  the task that runs every 10 ms calls `SeatbeltReminder_Run()`.
- `build/<Ecu>/`: the build folder, the subject of tutorial 03.

![The Generate result for ClusterEcu](img/02-generate.png)

```sh
vgt generate config . --package /SeatEcu_Bsw --out bsw/SeatEcu
vgt generate config . --package /ClusterEcu_Bsw --out bsw/ClusterEcu
vgt generate rte . --package /SeatEcu_Bsw --out rte/SeatEcu
vgt generate rte . --package /ClusterEcu_Bsw --out rte/ClusterEcu
```

`gen/Rte_SeatbeltReminder.h` maps the `Rte_Read_SeatIn_Occupied()` your code calls to
`Rte_Read_SeatbeltReminder_SeatIn_Occupied()`. Find that one in `rte/ClusterEcu/Rte.c`: it calls
`Com_ReceiveSignal()`, and Com unpacks bit 0 of SeatPdu. The same generator run on the same model always gives the same bytes, so
the generated files can be compared, committed and reviewed like any other code.

**Next:** [Tutorial 03, build, run and test](03-build-run-test.md).
