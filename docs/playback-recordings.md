# Lane recordings and playback

A recording is a JSON file that holds one lane and the steps of its runs. The **Playback** view (`/playback`) replays it as ships. Each run is one ship.
Playback is web-only. It reads only recordings, never the fleet, and it never answers an ask.

## Play the samples

The app ships four synthetic recordings in `web/recordings/`. They are made-up toy tasks, not real runs.

```sh
./fmlanes --home testdata/sample-home --serve 127.0.0.1:7777   # open /playback
./fmlanes --home "$FM_HOME" --serve 127.0.0.1:7777 --recordings ./my-recordings
```

`--recordings DIR` replaces the samples with the `*.json` files in `DIR`. A graph file goes in `DIR/graphs/`.
For a page with no server, run `bun run demo` in `web/`. It writes `web/dist/playback-demo/index.html`, which plays the samples from any static host.

## What the view does

Choose a lane, then play, pause, scrub or restart. Space plays or pauses, the arrow keys move 5 seconds, `r` restarts. A run tile jumps to that run.
At a kick-back (a step sends the work back to the coder) a red banner shows the reason, and a **repair mark** (an amber collar on the hull) appears and stays.
A run that passed after a kick-back ends green and keeps its mark. A clean run ends plain green. A failed run ends with the ship breaking apart and carries no mark.
A reviewer or critic wait of 5 real seconds or more plays faster, and a yellow **FAST FORWARD 6x** pill shows while it does.

## Settings

All settings are in the **Settings** fold. The defaults are the picks the board's owner made.
To start with other values, add `?cfg=` and a JSON object to the page address. Fields you leave out keep their defaults.

| Field | Default | Meaning |
|---|---|---|
| `normalSpeed` | `2.5` | Times real time, for every stretch that is not a fast wait |
| `waitSpeedUp.on` | `true` | Fast-forward long waits. Off, or a `speed` that is not above `normalSpeed`, gives no fast-forward and no pill |
| `waitSpeedUp.speed` | `6` | Times real time during a fast wait |
| `waitSpeedUp.minSeconds` | `5` | A wait shorter than this (real seconds) plays at normal speed |
| `waitSpeedUp.steps` | `["review","critic"]` | A wait is the time before one of these steps ends |
| `fastForwardMark.on` | `true` | Show the pill |
| `repairMark.on` | `true` | Show the mark from each kick-back on |
| `repairMark.style` | `"band"` | `"band"` (a collar) or `"patch"` (a plate on top) |
| `repairedEndMark.on` | `true` | A repaired run keeps its mark when it ends green |

Example: `/playback?cfg={"normalSpeed":4,"waitSpeedUp":{"on":false}}`.
The red kick-back tint and the mark positions are not settings.

## File format

```json
{
  "format": "firstmate-lanes.recording/v1",
  "lane": { "id": "example", "name": "Example lane", "graph": "example-graph.json" },
  "runs": [
    {
      "run_id": "run-1",
      "label": "Greeting helper",
      "started": "2000-01-01 09:00 UTC",
      "elapsed_s": 52,
      "outcome": "succeeded",
      "reason": null,
      "events": [
        { "t": 17, "t_start": 3, "step": "author", "round": 1, "result": "pass", "kickback": false, "reason": null, "tokens": 21000 }
      ]
    }
  ]
}
```

Required: `lane.name`, a non-empty `runs`, and for each run `label`, `outcome` (`succeeded` or `failed`), `elapsed_s` and `events`. Each event needs `t`, `step` and `result`.
Optional, with defaults: `format`, `lane.id` (the name), `lane.graph`, and for each run `run_id`, `started`, `scripted`, `note`, `reason`, `rounds`, `t_first` (the first event's `t_start`). An event has `t_start` (`t`), `round` (1), `kickback` (false), `reason` and `tokens` (0). Other fields are ignored.

- All times are real seconds from the start of the run. `t` is when a step ends and `t_start` is when it starts. The player applies the speeds.
- Events are in time order, and no `t` is after `elapsed_s`. A file that breaks a rule is skipped, and the page names the file and the rule.
- `step` is any name. The player knows `author`, `scope_check`, `checks`, `style`, `review`, `critic`, `round_gate`, `kickback_gate`, `systemic_gate`, `acceptance_gate` and `repair_gate`; it prints any other name as it is.
- `result` `pass`, `clean`, `accept` and `repair-ok` count as good and build the hull. Other results (for example `fail`, `findings`, `repair`) do not.
- `kickback: true` marks the event that sent the work back to the coder. It starts a new round. Give it a `reason`; the banner shows it.
- A failed run should say why in `reason`. The failed end shows it.

`recordings/index.json` lists the file names to load: `{ "recordings": ["a.json", "b.json"] }`. With `--recordings`, the server builds this list itself.

A graph file is optional. It names the steps of the lane's graph, in order, and the page shows them under the run:

```json
{ "format": "firstmate-lanes.graph/v1", "name": "Example graph",
  "root": { "type": "seq", "children": [
    { "type": "step", "name": "author" },
    { "type": "par", "children": [ { "type": "step", "name": "checks" }, { "type": "step", "name": "style" } ] } ] } }
```

## Record your own

Write one event for each step a run takes, with the real start and end times, and put the runs of one lane in one file.
Keep the data free of names, paths and text you do not want to share: a recording is plain JSON and the page shows every `label` and `reason`.
