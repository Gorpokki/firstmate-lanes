# firstmate-lanes

A private-network fleet board with four stations: **Ask, List, Fleet and Lane**.
The web board, phone board, terminal and `--json` use the same fleet contract.
On the web every station sits inside the board: a top bar, a station rail and a fleet strip with one mark per lane; a lane that changes state lights its mark once. On a phone the stations sit in a bar at the foot.
List, Fleet and Lane show the board summary. Ask hides the summary, and hides the rail and the strip until `z` shows them.

## Install from a release

Each release on the GitHub releases page has four archives and one checksum file:

- `firstmate-lanes_X.Y.Z_<os>_<arch>.tar.gz`, with `<os>` `darwin` or `linux` and `<arch>` `amd64` or `arm64`. Each archive holds `fmlanes`, `scripts/board-ready.py`, `README.md`, `SECURITY.md`, and `LICENSE`.
- `SHA256SUMS`, which lists the SHA-256 hash of every archive.

Set the placeholders to match your release and machine:

```sh
VERSION=X.Y.Z
OS=darwin     # or linux
ARCH=arm64    # or amd64
BASE=https://github.com/OWNER/firstmate-lanes/releases/download/v$VERSION
```

`OWNER` is the GitHub account that hosts this repository; replace it before you run the `curl` commands.

1. Download the archive for your OS and architecture, and `SHA256SUMS`, into one empty directory.
   A `curl` download is shown here:

   ```sh
   curl -fsSLO "$BASE/firstmate-lanes_${VERSION}_${OS}_${ARCH}.tar.gz"
   curl -fsSLO "$BASE/SHA256SUMS"
   ```

2. Verify the archive against `SHA256SUMS`. The `--ignore-missing` flag skips the archives you did not download. Each downloaded archive must print `OK`:

   ```sh
   shasum -a 256 -c --ignore-missing SHA256SUMS   # macOS
   sha256sum -c --ignore-missing SHA256SUMS       # Linux
   ```

   Do not continue if a line prints `FAILED`. Download the archive again.

3. Extract the archive. It creates `fmlanes`, `scripts/board-ready.py`, `README.md`, `SECURITY.md`, and `LICENSE` in the current directory:

   ```sh
   tar -xzf "firstmate-lanes_${VERSION}_${OS}_${ARCH}.tar.gz"
   ```

4. Move `fmlanes` into a directory on your `PATH`, such as `/usr/local/bin`. Create the directory first if it does not exist:

   ```sh
   sudo mkdir -p /usr/local/bin
   sudo mv fmlanes /usr/local/bin/
   ```

5. Run it. `fmlanes --help` lists the flags and exits with status 0:

   ```sh
   fmlanes --help
   fmlanes --home <fleet-home> --once
   ```

   `--home` names the fleet home the board reads. See [Build and run](#build-and-run) for the other flags.

**macOS note.** The binary is not signed with an Apple Developer ID; it has only an ad-hoc signature.
macOS marks a file that a browser downloaded as quarantined, and it can block the first run.
If macOS blocks `fmlanes`, remove the quarantine flag from the installed file:

```sh
xattr -d com.apple.quarantine /usr/local/bin/fmlanes
```

If `xattr` reports `No such xattr`, the flag is not set and no change is needed.
A `curl` download, as in step 1, does not set the flag.

## Run as a service

A service manager can keep the board running with `fmlanes --serve`.
The examples below use placeholders. Replace the label, the binary path, the fleet home and the address with your own values.
Keep the address on loopback, or on a private-network address you intend to expose; see [Build and run](#build-and-run).

The service manager does not pass your shell's environment to `fmlanes`.
If you set `XDG_STATE_HOME`, `FM_LANES_CONFIG`, `FM_LANES_BEADS_COMMAND`, `FM_LANES_ANSWER_COMMAND` or `FM_LANES_SEND_COMMAND`, put the same values in the service file: an `EnvironmentVariables` dictionary for launchd, or `Environment=` lines under `[Service]` for systemd.
launchd also starts agents with a minimal `PATH` (`/usr/bin:/bin:/usr/sbin:/sbin`), so give `FM_LANES_BEADS_COMMAND` the full path of `bd`, or add its directory to the `PATH` entry of that dictionary.
Uninstall step 3 must use the `XDG_STATE_HOME` value that the service uses.

### macOS: launchd user agent

Save this file as `~/Library/LaunchAgents/io.example.fmlanes.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTD/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>io.example.fmlanes</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/fmlanes</string>
    <string>--home</string>
    <string>/path/to/fleet-home</string>
    <string>--serve</string>
    <string>127.0.0.1:7777</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
</dict>
</plist>
```

Start it:

```sh
launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/io.example.fmlanes.plist
```

Stop it:

```sh
launchctl bootout "gui/$(id -u)/io.example.fmlanes"
```

### Linux: systemd user unit

Save this file as `~/.config/systemd/user/fmlanes.service`:

```ini
[Unit]
Description=firstmate-lanes board

[Service]
ExecStart=/usr/local/bin/fmlanes --home /path/to/fleet-home --serve 127.0.0.1:7777
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

Start it, and start it again after each login:

```sh
systemctl --user daemon-reload
systemctl --user enable --now fmlanes.service
```

To keep it running when no session is open, run `loginctl enable-linger "$USER"` once.
Check it with `systemctl --user status fmlanes.service`.

## Upgrade

1. Set `VERSION` to the new release. Download and verify the new archive as in [Install from a release](#install-from-a-release), steps 1 to 3. Extract it into a new empty directory.
2. Stop the service:
   - macOS: `launchctl bootout "gui/$(id -u)/io.example.fmlanes"`
   - Linux: `systemctl --user stop fmlanes.service`
3. Replace the binary:

   ```sh
   sudo mv fmlanes /usr/local/bin/
   ```

4. Start the service:
   - macOS: `launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/io.example.fmlanes.plist`
   - Linux: `systemctl --user start fmlanes.service`
5. Check the version. It must print the new `VERSION`:

   ```sh
   fmlanes --version
   ```

If macOS blocks the new binary, see the macOS note in [Install from a release](#install-from-a-release).

## Uninstall

1. Stop the service and remove its service file:
   - macOS:

     ```sh
     launchctl bootout "gui/$(id -u)/io.example.fmlanes"
     rm ~/Library/LaunchAgents/io.example.fmlanes.plist
     ```

   - Linux:

     ```sh
     systemctl --user disable --now fmlanes.service
     rm ~/.config/systemd/user/fmlanes.service
     systemctl --user daemon-reload
     ```

2. Remove the binary:

   ```sh
   sudo rm /usr/local/bin/fmlanes
   ```

3. Delete the board's state directory, `$XDG_STATE_HOME/fmlanes`, or `~/.local/state/fmlanes` when `XDG_STATE_HOME` is unset. It holds:

   - `dropins/models/`: your own ship models (each a folder with `model.glb` and `manifest.json`) and the converted pool in `dropins/models/converted/`.
   - `dropins/lanes/`: your own local lane files (`*.lane.json`).
   - `config.json`: your configuration, if you wrote one.
   - `last-look.json`, `accepted-asks.json` and `accepted-asks.json.lock`: written by the board, holding the last look and the answer receipts.

   Copy `dropins/` and `config.json` somewhere safe first if you want to keep your models or lanes. Check the path before you delete it:

   ```sh
   ls "${XDG_STATE_HOME:-$HOME/.local/state}/fmlanes"
   rm -rf "${XDG_STATE_HOME:-$HOME/.local/state}/fmlanes"
   ```

   A drop-in root or configuration file that you set outside this directory, with `--drop-in` or `FM_LANES_CONFIG`, is not removed.

The reader never writes into fleet homes, so there is nothing to clean up there.

## Build and run

Requires Go 1.27.5 or later. Bun is needed to rebuild the web bundle or convert models.
The checked-in `web/app.js` is embedded in the executable; the board does not load remote fonts or scripts.
Its two faces, Antonio and Barlow Semi Condensed (SIL Open Font License), are in `web/fonts/` and are embedded as well.

```sh
go build -o fmlanes .
./fmlanes --home testdata/sample-home
./fmlanes --home "$FM_HOME" --serve 127.0.0.1:7777
./fmlanes --home testdata/sample-home --json
./fmlanes --home testdata/sample-home --once --view lane --size 120x34
./fmlanes --version
```

A source build reports `fmlanes dev`; release archives report their release number.
`--view` accepts `ask`, `list`, `fleet` or `lane`; List is the default.
After a service manager starts `--serve`, wait for it before any other check:

```sh
python3 scripts/board-ready.py --origin http://127.0.0.1:7777 --app-sha256 "$(shasum -a 256 web/app.js | cut -d' ' -f1)"
```

Each release archive holds `fmlanes`, this script at `scripts/board-ready.py`, `README.md`, `SECURITY.md`, and `LICENSE`. An archive has no `web/app.js` to hash, so leave out `--app-sha256` there: the probe then skips only the bundle-hash compare and still needs `/app.js` to answer 200.

It reads `/` and then `/app.js` on a loopback origin only. It retries only a refused, reset or timed-out connection until the deadline (`--deadline`, 3 seconds by default). Any other transport failure, any HTTP status other than 200, a root page without the app mount, or, when `--app-sha256` is given, a bundle with another SHA-256 fails at once. It prints one JSON line with the last probe, its HTTP status, its error category and whether the deadline ran out, and exits 0 only when both probes pass. A transport failure also names the exception class and its errno; a stale bundle also gives the observed SHA-256. It never prints response bodies, headers, URLs or exception messages.
Beads is opt-in: set `FM_LANES_BEADS_COMMAND` to a read-only ledger command such as `bd`. The board splits it on spaces, runs it without a shell and appends `list --json --brief --limit 0`. It runs in the board's own working directory, so the command must find its own ledger, for example through `BEADS_DIR`. The output must be a JSON list of items, each with `status` and `labels`. A non-zero exit, a 10-second timeout, or output that is not such a list shows as `beadsError` in the fleet, and the fleet's own evidence still ships. The board runs the command at most once every five seconds however many tabs or terminals poll it. Unset, the board reads no ledger.
The terminal refreshes every second (`--every`).
The web reads the fleet immediately when opened or brought back into view, then every minute while visible.
Hidden pages pause fleet reads; `--every` does not control the web refresh.
It also reads again immediately after an answer is sent or the last look is saved.
For phone access, listen on a private-network interface and open that address on the phone.
The board has **no login**: anyone who can reach it can read fleet data and submit confirmed answers.
Do not expose it to an untrusted network.

The HTTP Host guard accepts IP addresses, `localhost`, and names explicitly supplied with repeatable `--allow-host` flags.
Other Host values receive 403, including on answer and asset routes.

## Stations

- **List (web and phone):** every lane with an open ask, an open status-line decision, a backlog hold, or a block; a `pending-reply-` delivery marker is none of these. Lanes are grouped by second mate, with all groups shown; lanes without one are under **no second mate**. Each row has a tick, then **Time**, **Lane** (without its second mate's prefix), **Asks** (the count of open asks, – for none), and **Ask or status**. **Time** gives the age of the oldest ask, status-line decision or backlog hold, or the time since the latest update on a block-only lane. It says if that time is unknown. A lane held in the backlog with no status-line decision is labelled **held**, not a status-line decision: its time is the backlog line's `(since YYYY-MM-DD)` date (unknown when the line has none), and **Ask or status** shows the first line of the hold note. A lane with a real status-line decision keeps the status-line wording, and a lane with both counts each by its own name. Rows with only status-line decisions follow other rows in their group. Within each set, older known times come first. Only asks have an age bar on desktop, with one square per day and **overdue** in orange from 5.5 days. A screen reader names the bar **Overdue** from 5.5 days and **Age** before. On a phone the bar is hidden and the words carry the age. **Ask or status** shows the oldest ask (tagged **quick** when it is quick), the decision count, or the block summary. Each cell holds one line; the selected row shows its whole name and preview. The preview's tooltip also shows the full text. Each second-mate pill counts that second mate's lanes that need you and hides or shows only its group; **show all** restores every group. Space or the tick box ticks a lane; a lane with no ask that can be answered in the Ask station (none, or only read-only asks) has no tick box and its row still opens the Lane station. **Decide N ticked lanes in the Ask station** counts only lanes that have such an ask and starts a sitting for the ticked lanes, including those the filter hides. Without ticks, Ask covers every lane. List and Ask both show how many ticked lanes the filter hides.
- **Fleet:** a heat grid of every lane, grouped by state, or a shipyard (`b`). Done lanes whose last change is more than 14 days old fold into one collapsed row, "N older done lanes", under the Done group (and under the shipyard); click it to open them. The holding lanes sit in one collapsed row (`h`) that counts the parked and gone-quiet lanes and, while collapsed, names the gone-quiet ones. A tile for a gone-quiet lane is marked "gone quiet". The shipyard has a yardbar that shows or hides each state's ships, an Angle or Top view (`t`), zoom −, + and fit all, and the ship view modes (`v`). Mouse drag pans; Shift-drag turns; the wheel zooms; double-click resets. Touch drag pans, two fingers turn/pinch, and double-tap resets. Lane names in the Shipyard wrap between words and after a hyphen; only a piece longer than a row is hyphenated. The selected lane's ship turns in the side panel, and a long unbroken word there, such as a URL, wraps inside it. Motion (`m`) turns the flashes and the drones on or off. Lanes that share a shown name add their lane ID after it. Names that differ only in case, spaces, hyphens or underscores count as the same name. A unique name stays as it is. A second mate's own lane adds **second mate** after its name, so it reads apart from a lane inside it. Find lane and the terminal Fleet follow the same rule.
  On the web or in the terminal, **Shipping now** (`r`) shows one ship at a time: one for each second mate and one for each main-home task whose ship state is **working**, **pr ready** or **blocked**.
  A second mate's ship is **working**, **pr ready** or **blocked**, the first that one of these shows: its Beads items under the exact label `home:<second mate id>` (blocked, or in progress with fresh evidence: a working line from the last two hours or a working crew task), its own status log (a working line from the last two hours, or an open blocked decision), or its tasks. Its tasks ship only through it, so the two sources never make two ships.
  A task's ship state is one of those same three words, with the Beads item from the task's own `bead=` meta shown beside it. A task with no `bead=` still ships on its own evidence. The task's kind does not matter.
  **pr ready** needs the `pr=` that Firstmate's PR-ready record writes, and a `done` line or a `paused` line that names that PR. A retained PR link alone is not readiness, and a PR that the merge poll recorded as merged (`state/<id>.pr-poll-merge-notified` naming that PR) is not ready. A marker for another PR does not hide it.
  **blocked** needs an open blocked decision whose key is not a `pending-reply-` delivery marker, or, for a second mate, a blocked Beads item. A stale delivery marker is not blockage.
  Eligibility and display differ. A paused task shows **paused** in its lane detail but does not ship, unless its paused line names its recorded PR. A second mate whose only evidence is an in-progress Beads item, with no working line from the last two hours and no working crew, has the ship state **stale** and does not ship; its lane detail shows a **stale** pill on the web and in the terminal. A needs-decision line, a working line older than two hours, or a lane with no status log of its own (a local drop-in, or a lane record alone) has no ship state and does not ship.
  A Beads item with no or several `home:` labels names no lane. A failed ledger read shows its error above the carousel, and the fleet's own evidence still ships.
  Use `←` and `→` to wrap through those lanes, and Enter to open the selected lane.
  On a phone, use Previous, Next and Open lane.
  Motion off or reduced motion holds the web carousel still; Space pauses terminal spin.
- **Lane:** the lane's ship, large and alone on the left, with its name and its build state. The board's counts do not show here; the station shows only this lane. Beside the ship, **recent activity** lists the newest six status-log lines, each with its kind, text and age, and a **full status log** link opens the log. Under it, one blurb says what is open, with its counts, and a small link under it says where the click goes (**answer them**, **see why**, **see what waits on you**, or **open the list** when several kinds of item are open): it opens the Ask station when every open item is an answerable ask, and otherwise opens the **open issues** view on this station. That view lists the lane's asks, each with the reason it cannot be answered here when it is read only, and the lane's open status-line decisions with their keys, text and ages, read only, because the crew holds them. A backlog hold is named as waiting on you. The **answer in the Ask station** link appears only when an answerable ask exists. A lane with a lane record has no status-line decisions; asks in its record that the board could not read show as a count only, with a note that the crew must fix them. A **reports** fold under the blurb lists the lane's unread reports, newest first; it is open while a report is unread and is hidden once every report is read. Each report shows its title, age, summary, media and diagram, and **mark read** removes it from the fold on every screen that reads the board. **crew's last word** and **status log** are folded under the blurb until opened. The status log shows a strip and timed lines, 100 lines to a page: **older lines** and **newer lines** step through a longer log. A lane without a lane record is named by its ID in every station, and its backlog sentence shows under the name here. `esc` goes back from the open issues view to the lane, and from the lane to the station that opened it. A blocked lane's ship stops at half build in steady grey; a failed lane's ship also builds to half, then its hull breaks apart.
- **Holo view:** one ASCII renderer draws the ship on Lane, Ask and the lane simulation, with the same controls, folded under **ship view** until opened: ASCII lit, ASCII flat or bars (`v`); the unbuilt hull as dot fill, dim hull or wireframe; zoom −, + and fit; tilt; spin (`space`). Drag turns and tilts, the wheel zooms, double-click resets, and on Lane `←` `→` turn the ship. `v` and `space` work while the controls are folded. The view mode and fill are shared by every holo and kept in the browser. The ship turns by itself unless the browser asks for reduced motion. The Fleet shipyard draws its ships with the same renderer, under one navigable camera.
- **Ask:** up to four asks by default, quick first, then grouped by the lane's second mate with lanes that have none last. Within a group each lane's next ask comes before any lane's second, and asks of the same round run oldest first. The card holds the question, reason, the ask's explainer, pictures, videos, pages and diagram when it has them (see [Structured lane records](#structured-lane-records) and [Media and reports](#media-and-reports)) and choices, with a choice's own picture beside it, and the lane's ship sits beside it. A choice card has an optional note box under its choices. A to-do card shows its step and how to do it, with Done, Can't do it (one short reason) and Skip. `←` and `→` look at the previous or next card of the sitting without changing an answer, and `i` lists the sitting's cards. Under the card, one fold (**crew's last word**, or **lane details** when the crew left no word) holds the crew's last word, the lane's state and its link to the Lane station, **crew text** (`d`), and the ticket, pull request and grill links. A crew pick is labelled with its reason; a board suggestion is explicitly labelled when there is no crew pick. Discussion asks show their must-decide items. Every ask offers a grill request among its ways out. Choice, own answer, crew-decides skip, defer, grill, undo and review do not send anything. The send card identifies each answer by lane name and question. **send N answers to Firstmate** is the one sending action, and it stays disabled until every ask in the sitting has a choice, own answer, skip, grill request, done or can't-do-it answer, so the whole batch goes at once and any answer can be undone or changed before then. A deferred ask leaves the sitting and returns in a later one. A lane whose every ask has an answer in the sitting shows as a hollow mark in the fleet strip. Keys (`?`) lists the Ask keys and **Asks per sitting**: one number from 1 to 8 when the asks a sitting draws from (a quick sitting draws from its quick asks only) all come from one lane, and one when they come from more than one lane, kept in the browser and used from the next sitting.

- **Status text:** every surface that shows a lane's status text (crew's last word, Find lane, List previews, the terminal List) drops bare lowercase `name=value` tokens such as `mode=direct-PR`, `corr=…` or `pr=…`. Backtick text and prose such as `a = b` stay, a line of only tokens shows as `no message`, and the status log keeps the raw lines.
- **Board:** Find lane (`/`) finds any lane by name, or by a word of its backlog sentence when it has no lane record, holding lanes too. Changed lanes (`c`) lists the lanes whose state changed since your last look; it says "No last look saved yet" until one is saved, then shows "Last look: <local time>"; its **save this as your last look** link saves a new last look and updates that time. The reading age at the right of the top bar opens a box that says how fresh the reading is. Keys (`?`) lists the web keys; on a phone, More holds the board switch and Lane sim.

`/ask-cards` is a web-only surface, opened from Ask decks in the station rail (ADR 0011).
Under its title, the pace line says `this week: N new, M closed · oldest open: <age>`: the asks asked in the last seven days, the asks that left the board in them, and the age of the oldest open ask, also one hidden for age (ADR 0012). The board keeps the asks it has seen in `ask-pace.json` in its state folder; an ask that leaves while no board reads counts as closed at the next reading, or at the `answered_at` of its answer file for an [external ask](#external-asks).
The **Room** row comes next: a phone-sized or touch-first browser opens in **Glance**, which deals quick cards only and fills a sitting at 4 points; a desk browser opens in **Sitting**, 8 points. One tap picks the other room for this tab.
It opens with one count for every lane, split by weight, and an energy check-in (`1`-`3`): **Low** deals one quick answer deck of the quick asks from every lane, capped at about 6 cards or 20 minutes, in a fixed order, with some asks left out and the sitting stopped after a failed step or a grill request (ADR 0013). The energy you check in with is a guess: a later correction, or a heavier card you answered, wins over it. **OK** deals the quick and think asks, one deck for each second mate or each lane with none, lightest first. **High** deals the think and deep asks per context, heaviest first, after the cards saved for this deep session. At zero, it says that nothing needs you; `e` checks in again.
A tile shows a deck's count, a progress bar, its points and Start or Continue (`1`-`9`, or `enter` for the next deck with cards). An open deck shows one card at a time with its question, its weight (Quick, Think or Deep) and why, its reason, what waits on it, explainer, pictures, diagram and choices; the crew's pick is marked on its own choice, with the crew's reason. Until a light agent judges weight, the reason names the stand-in rule; **Quick**, **Think** and **Deep** buttons set another weight, kept in the browser; the card stays in its deck until the check-in ends. A pick (`1`-`9`) marks the card and does not move on. `enter` or `→` goes to the next card and `←` goes back. **think later** (`t`) moves the card to the end of the deck; **save for next deep session** (`d`) books it into the next High check-in, kept in the browser; a card put off during a High check-in waits for the one after. After two defers, or after one defer once a card has waited seven days since it was asked, it cannot be deferred again: a take-a-break card comes first, then the card asks you to work it through: answer it, or pick what blocks it (a grill request, the crew decides, or your own answer that says what blocks it; on a to-do card, Can't do it or Skip). Until it has an answer, `enter`, `→` and `esc` do not pass it and Next is disabled; while it waits, the saved deck is the only deck that opens, and the other tiles are locked. **stop and send** (`x`) ends the check-in, with no next deck offered, and the card stays first at the next High check-in. Every check-in shows an overdue line: how many deferred cards are past that limit, and that they need a High sitting. **skip: crew decides** (`s`), **ask for a grill** (`g`), an own answer (`o`) and, on a to-do card, Done, Can't do it and Skip work as in the Ask station. Nothing is sent until the deck's send card, which lists each answer. The send card comes at the end of the deck, when the answers reach the room's points (8 in Sitting, 4 in Glance; Quick 1, Think 2, Deep 4) or the sitting size you set by hand (the Quick answer deck follows its own cap instead, see ADR 0013), or on **stop and send** (`x`); the cards not answered stay open for the next sitting. **Send N answers to Firstmate** (`y`) posts them through the answer intake and shows each result. It then offers the next deck or a new check-in (`enter`) and does not open it. `esc` leaves a deck.

`/simulation` is a web-only surface, opened from Lane sim in the station rail.
It runs one admitted model through every lane state and ends in its failure: stress eruptions on the hull, the rupture with its blast, then nine rigid pieces that drift out of the field, each with its own velocity and spin. The drawing stops once every piece has left the field. Pause, Restart, Step, a state button for each state and Blow it up (`x`) drive it; the ship picker lists every admitted model in the loaded pool.
It uses synthetic lane data and never answers a real ask.

`/playback` is a web-only surface, opened from Playback in the station rail.
It replays recorded lanes as ships: play, pause, scrub and restart, a repair mark on a run that was kicked back and then passed, and a fast-forward over long reviewer and critic waits. All its settings are adjustable.
Four synthetic recordings ship with the app; `--recordings DIR` plays your own. `bun run demo` in `web/` builds a static page of the samples at `web/dist/playback-demo/`.
The recording format and the settings are in `docs/playback-recordings.md`.

The simulation keeps idle and hidden performance budgets, recorded in `web/perf/budget.json`:

- **Hidden:** while the page is hidden, it draws no ship frames, steps no states and makes no requests. Spin and steps resume where they stopped once the page is visible again.
- **Idle:** when the debris has left the field, the ship stops spinning by itself. With the simulation paused and the spin stopped, the page draws no frames and makes no requests. Restart or Spin starts the ship again.
- **Active:** spin redraws stay at 24 frames a second or fewer, within a main-thread script budget.
- **Fleet:** the simulation never reads `/fleet.json`.
- **Shipyard:** with its drones and the side ship turning, and while dragged, the yard stays within the active frame and script budgets. With Motion off it draws no frames; while the page is hidden it draws no frames and makes no requests of its own. At 1440 x 900 and 1280 x 720 the yard ends inside the frame and the station does not scroll.
- **Heat grid:** with Motion on, the drones that fly along working tiles move by transform and cause at most 2 layouts over the window.
- **Long history:** on a home with 5,000 status lines in one lane and 30,000 in the fleet, the polled `/fleet.json` stays under 64 KB, the Lane station draws one page of at most 100 log lines, and with the ship stopped the page has no long task in steady state. The check reads three windows of one fleet reading each and uses the median window, so one task that a busy runner stretches past 50 ms does not fail it.

Lane and Ask ships also stop spinning while the page is hidden.
`web/perf/simulation-budget.mjs` serves `testdata/sample-home` with a built `fmlanes` and runs `/simulation`, the Fleet shipyard and the Fleet heat grid in headless Chromium, on a copy of the sample home with a lane in work. It also opens the Ask station at 390x844 on a touch phone with synthetic asks and fails when the ship's box overlaps a question, reason, choice or button, or leaves the first screen. Last, it serves a generated home with a long history and opens the Lane station of its longest lane.
It counts ship canvas paints, requests, simulation steps and Chromium script time over fixed windows, and fails when any budget is exceeded:

```sh
(cd web && bun run build) && go build -o fmlanes .
node web/perf/simulation-budget.mjs --binary ./fmlanes --report simulation-budget.json
```

The check imports `playwright` from `NODE_PATH`; it is not a repository dependency.
Install it with a Chromium build outside the repository, then point `NODE_PATH` at it:

```sh
npm install --prefix "$HOME/.cache/fmlanes-playwright" --no-save playwright@1.63.0
"$HOME/.cache/fmlanes-playwright/node_modules/.bin/playwright" install chromium
export NODE_PATH="$HOME/.cache/fmlanes-playwright/node_modules"
```

The **Simulation budget** GitHub workflow builds the web bundle from source, runs this check on every pull request and push to `main`, and posts the measurements to the job summary.

### Keys

| Key | Action |
|---|---|
| `a`, `l`, `f`, `enter` | Ask, List, Fleet, selected Lane |
| `z` | Show or hide the rest of the board on the web Ask station |
| `/`, `c`, `?`, `esc` | Web: find a lane, changed lanes, keys, close a box |
| `space` | Tick the focused List lane; pause/resume a Lane or Ask ship |
| `v` | Web: ship view, ASCII lit, ASCII flat or bars |
| `b` | Web Fleet: heat grid or shipyard |
| `t` | Web Fleet shipyard: from an angle or from the top |
| `h` | Web Fleet heat grid: show or hide the holding lanes |
| `m` | Web: motion on or off (flashes and drones) |
| `i`, `esc` | Web Lane: the lane's list of asks; back to the station that opened it |
| `o` | Focus/type an own answer in Ask |
| `←`, `→`, `i`, `1`–`9` | Web Ask: previous or next card; list the sitting's cards (`i` or `esc` closes the list); `1`–`9` opens a row while the list is open |
| `w`, `p`, `k`, `e` | Web Ask: defer, show kept answers, take crew picks, quick sitting (`s`, `g`, `u`, `y`, `n`, `1`–`4` as in the terminal; `d` shows crew text) |
| `tab`, `shift+tab` | Next/previous terminal station |
| `↑`, `↓` or `k`, `j` | Select a terminal lane or ask |
| `m` | Cycle terminal second-mate filter |
| `1`–`4` | Choose an Ask option in the terminal |
| `s`, `g`, `d` | Terminal crew-decides skip, grill request, defer |
| `u`, `r`, `v`, `/` | Terminal undo, review, details, find ask |
| `pgup`, `pgdown` | Scroll terminal Ask cards, detail and delivery reports |
| `y` | Explicitly confirm a terminal send from review, once every ask in the sitting is answered or deferred |
| `c`, `o`, `u`, `n` | In terminal review: change, own answer, undo, return |
| `n` | Start another terminal sitting after delivery/all-deferred |
| `s`, `1`–`5` | In terminal Fleet: heat/shipyard toggle; state filters |
| `b` | Save the terminal's last look |
| `q`, `ctrl+c` | Quit terminal; typing an own answer keeps ordinary letters |

Terminal and web use self-made procedural defaults.
Real ship models load only from the user's local drop-in pool; no third-party models, inherited frames or model-source assets are shipped.

## Reads, state and writes

The reader reads the main home and the homes registered in its `data/secondmates.md`.
Registered second mates remain lanes themselves; their homes' lanes carry the second-mate alias.

Inputs:

- `state/<id>.lane.json`: preferred structured lane record when present.
- `state/<id>.status`: fallback events, `verb [key=<slug>] [at=<epoch>]: text`; bare `name=value` tokens before, between or after the tags, up to the colon (`verb corr=<id> [at=<epoch>]: text`), are metadata when the line has at least one tag and stay out of the text; continuation lines belong to the previous event.
- `state/<id>.meta`: lane kind.
- `data/<id>/`: the lane's media folder; the board serves only the files its lane record names (see [Media and reports](#media-and-reports)).
- `data/backlog.md`: titles, kinds and captain holds.
- `data/secondmates.md`: registered second mates and their `home:` locations, relative to the main home or absolute.
- The configured drop-in root's `lanes/*.lane.json`: local, read-only lanes using the same parser and station projection. These are never answer-command destinations.
- The configured external ask directory's `asks/*.json` and `answers/*.json` (see [External asks](#external-asks)).

A malformed present lane record fails the whole fleet read, without falling back to conflicting status data. CLI and web errors identify the source file or home and preserve the underlying cause.
Malformed individual asks are omitted and counted without hiding valid asks in that record.
An open `needs-decision` or `blocked` status line, or a backlog captain hold, is free text and not a fixed-form ask: it is never an ask card or a sitting slot. A status-line decision is held by the crew; a hold waits on you. Both count with the omitted asks, each by its own name; the lane still needs you, and its text stays in the lane's status log.
Text controls are sanitized before terminal rendering; links must be HTTP(S) without embedded credentials.

Five station states:

| State | Meaning |
|---|---|
| needs you | A recent open ask or block |
| waiting | Explicit waiting state without a recent ask |
| working | Working with an update less than two hours old |
| holding | Parked, silent working, failed, or otherwise inactive |
| done | Completed without a recent open ask |

Asks exactly seven days old remain visible; older asks are hidden and counted unless their task remains on a current captain hold. Older status-line decisions are hidden and counted too; a backlog hold is never hidden by age. The header counts the two apart, for example **3 asks and 114 status-line decisions older than 7 days hidden**, and leaves out a zero part. Fleet JSON carries them as `hiddenAsks` and `hiddenDecisions`. Accepted answers remain suppressed.
Working becomes holding at exactly two hours.
Autonomy share counts lanes without recorded human involvement, including structured asks and history.
The board also shows freshness and lane-state changes since the explicit last look.
The server reports no progress: the hull's build is worked out on the client from lane state and is not a measured percentage of task completion or a time estimate.
Web reveal follows each mesh's own width and includes partially covered edge cells, keeping narrow ships visible at phone and desktop sizes without changing their proportions.

Application state lives outside homes in `$XDG_STATE_HOME/fmlanes`, or the user's `.local/state/fmlanes` when that variable is unset.
The default drop-in root is its `dropins` directory.
The app creates owner-only `models/` and `lanes/` directories there.
A `config.json` in application state, or an external file selected by `FM_LANES_CONFIG`, may set `drop_in`, `models`, `ships` and `external_asks` (see [External asks](#external-asks)).
Relative configuration locations resolve beside that configuration file.
`--drop-in` overrides the drop-in root; `--ships` selects a converted pool and its parent source root.
Keep this configuration and all personal model inputs outside version control.

`last-look.json` is one server-owned reading shared by devices and the terminal.
`accepted-asks.json` stores exact confirmed-answer receipts; its companion lock prevents concurrent writers losing receipts.
Both use atomic owner-only files.
A receipt hides only the accepted key and asked timestamp, not a later ask reusing that key; a receipt with no timestamp hides nothing.
State, drop-in creation and configured conversion output are rejected inside known homes, including through symlinks.

**No home is written by the reader.** Confirmed answers and confirmed lane messages (below) are the only home-writing paths. Confirmed answers:

1. Re-read the current fleet and validate every answer against a current, recent, open ask.
2. Reject stale timestamps, invalid choices, duplicate keys and read-only drop-in lanes. Asks without a native task ID, and asks on drop-in lanes, are shown read-only and never take a sitting slot. A task ID shared by two open asks in one home is refused before any delivery, even when only one of them is selected.
3. Invoke the installed `bin/fm-captain-hold.sh answers --source fm-lanes` once per owning home, setting `FM_HOME` for that batch.
4. Send the existing tab-separated key/answer/label contract on stdin; never invoke a shell with answer text. An ask with a `close` mode adds it as a fourth field; an ask without one sends three, and the intake closes it as done.
5. Report actual `closed`, `skipped` and `refused` command results. Exit success alone is not acceptance. There is no automatic retry.

An answer to an [external ask](#external-asks) is not sent to the intake: the board writes its answer file instead.

`FM_LANES_ANSWER_COMMAND` can select another installed intake executable, including a deterministic stand-in for isolated verification.
Unconfirmed requests never invoke it.

A choice can carry an optional note: the user types it under the choices before choosing, and it goes to the crew in the same answer line, after the choice, as ` Note: <text>`. An empty note adds nothing.
A to-do ask is answered with Done, Can't do it (with one short reason) or Skip; each goes through the same intake, with `done`, `cannot` or `skip` as its label.

The Lane station has a message box for the user's own words to that lane's crew, outside its asks.
A send is one confirmed `POST /lane-message`, which re-reads the fleet and runs the installed `bin/fm-send.sh <task-id>` once for the lane's owning home, setting `FM_HOME`: the same steering route the intake uses to tell a crew its answer.
The message starts with a fixed line that names the dashboard as its source, so the user's words never read as a flag of the command.
It is refused for a lane without an owning home or a task ID, and for an empty message or one longer than 4000 characters. The box shows each send as sent, or not sent with the reason. There is no automatic retry.
`FM_LANES_SEND_COMMAND` can select another installed steering executable, including a deterministic stand-in for isolated verification.

`FM_LANES_BEADS_COMMAND` names the read-only Beads ledger command; the usage section above gives its contract.

## Structured lane records

A record carries `name`, one of the five `state` values, `now`, `start`, optional `ticket`, timestamped `history`, and `asks`.
An example choice ask:

```json
{
  "form": "choice",
  "key": "route-choice",
  "question": "Which route should the crew use?",
  "reason": "The next step depends on the route.",
  "choices": [
    {"label": "North", "effect": "Use the shorter route."},
    {"label": "South", "effect": "Use the sheltered route."}
  ],
  "pick": 0,
  "pick_reason": "The shorter route meets the requirement.",
  "effort": "quick",
  "detail": "Additional synthetic context.",
  "tickets": [],
  "pull_requests": [],
  "grill_pages": [],
  "waits_on_this": "The next build step",
  "asked": "2026-01-01T09:00:00Z"
}
```

Choice asks require two to four labelled choices with effects.
`pick` is an optional zero-based choice index; a supplied pick requires `pick_reason`.
`no_pick_reason` may explain why the crew gave no pick.
`effort` is `quick` or `read`.
`close` is optional and is `done` or `release`. A question-shaped ask leaves it out. An ask whose key is a held work item sets `release`, so the answer lifts the hold and does not complete the work. Any other supplied value, including an empty string or `null`, makes the ask malformed; only a missing `close` keeps the default.
A discussion ask uses `form: "discussion"`, `topic` and a nonempty `must_decide` string array instead of `question`, `choices` and a pick.
`crew_can_do`, `run_unchecked` and `needs_experiment_design` are optional booleans (ADR 0013). `crew_can_do` marks an ask the crew could do itself with a signed-in browser or keys. `run_unchecked` marks a runnable step not pre-checked where the user runs it. `needs_experiment_design` marks a result that needs reading an experiment design. A quick sitting leaves out all three.
A to-do ask (ADR 0010) uses `form: "step"`, `step` (the step only the user can do) and `how` (how to do it) instead of `question`, `choices` and a pick; it can carry a diagram like any ask.
Links have `id`, `title` and `url`; history entries have `at`, `state` and optional `text`.
Use a current `asked` timestamp when trying the example; older asks disappear from sittings unless their work item remains on a current captain hold.
The second mate belongs to the lane, not to each ask.

An ask can carry one optional `diagram` (ADR 0007), which the Ask station and the Ask decks page draw:

```json
"diagram": {
  "kind": "flow",
  "title": "Where the request goes",
  "nodes": [
    {"id": "ask", "label": "Request", "role": "start"},
    {"id": "north", "label": "North route"},
    {"id": "south", "label": "South route", "note": "sheltered", "role": "check"},
    {"id": "done", "label": "Arrive", "role": "end"}
  ],
  "links": [
    {"from": "ask", "to": "north", "role": "main"},
    {"from": "ask", "to": "south", "label": "in bad weather", "role": "branch"},
    {"from": "north", "to": "done", "role": "main"},
    {"from": "south", "to": "done"}
  ],
  "choice_paths": [["ask", "north", "done"], ["ask", "south", "done"]]
}
```

`kind` is one of:

| Kind | Drawing |
|---|---|
| `flow` | Boxes placed in steps by their longest path. |
| `sequence` | One column for each node, one row for each link, in order. |
| `architecture` | Parts of a system. Each node can name a `group`; each group gets its own frame, in the order the groups first appear, and its boxes are placed by the longest path inside it. Ungrouped nodes have no frame: each run of ungrouped nodes that sit next to each other in the list takes its own place in that order, so an outside service after a group is drawn after that group. |
| `dataflow` | A flow in which every arrow carries data, so every arrow runs while live. A `store` node is drawn as a drum. |
| `lifecycle` | States and the moves between them. States are rounded, a `wait` state has a dashed edge, and an `end` state has a second ring. |
| `erd` | Tables on a grid. Each node lists up to 8 `fields` (`name`, optional `type`, optional `key`: `pk`, `fk`, `uk` or `pk fk`). Link roles `one-one`, `one-many` and `many-many` mark each end with a bar or a crow's foot. |
| `class` | Types on a grid, drawn like tables, with their members as `fields`. Node roles `interface` and `abstract`; link roles `inherits`, `realizes`, `composes` and `uses`. |
| `tree` | One root, and every other node has exactly one parent: the links are parent to child, one fewer than the nodes. Drawn top down on a wide screen, as an indented outline on a phone. |
| `timeline` | Events on a clock. Each node has an `at` time: RFC 3339 (`2026-03-04T09:00:00Z`) or a date (`2026-03-04`, read as midnight UTC). A wide screen runs time left to right, with a band for each `group`; a phone runs it top down. Boxes that would overlap move along in time order, and each box shows its time. Every time is shown in UTC. Links are optional. |
| `waterfall` | Spans of one trace. Each node has a `start` and an `end` in milliseconds, with `end` after `start` and `start` not below 0. A link nests the second span under the first: no span has two parents, and no span is its own ancestor. Each span gets a row, indented under its parent, with a bar on a shared scale and its length beside it. Links are optional. |

A diagram has 2 to 12 nodes and 1 to 24 links; a `timeline` or `waterfall` can have no links. A node `id` starts with a lowercase letter or digit, then uses lowercase letters, digits, `-` or `_`; it is at most 32 characters and unique.
Labels, notes and titles are at most 80 characters. Node roles are `start`, `step`, `check`, `risk`, `end` and `outside`, plus `store` in an `architecture` or `dataflow`, `wait` in a `lifecycle`, and `interface` and `abstract` in a `class`; link roles are `main`, `branch`, `error` and `back`, plus the `erd` and `class` roles above. In an `erd`, a `class`, a `tree` or a `waterfall`, a link with no role is a plain line with no head.
A field `name` and `type` are at most 32 characters.
`choice_paths` is optional: entry `i` lists, in order, the node ids that choice `i` passes through. The card marks those boxes. For each pair of neighbouring ids, in order, it marks the link from the first id to the second; only when no such link exists does it mark the link from the second id back to the first. The list has no more entries than the ask has choices.
A malformed diagram is dropped and its ask is kept.
Each card can save its diagram as an SVG file, a PNG, JPEG or WebP picture, or a WebM video of one full run of its live motion, all on the card's dark ground.
The video button is hidden when the system asks for reduced motion or the browser cannot record WebM; the WebP button is hidden when the browser cannot encode WebP.

### Media and reports

An ask can carry `media`, a record can carry `reports`, and an ask can name one report as its `explainer` (ADR 0009):

```json
{
  "asks": [{
    "form": "choice", "key": "route-choice", "question": "Which route should the crew use?",
    "explainer": "route-survey",
    "media": [
      {"file": "shots/north.png", "choice": 0, "caption": "North"},
      {"file": "shots/old.png", "side": "before"},
      {"file": "shots/new.png", "side": "after"},
      {"file": "walk.webm", "caption": "The south route, walked"},
      {"file": "mock/index.html", "caption": "Clickable mock"}
    ]
  }],
  "reports": [{
    "key": "route-survey", "title": "Route survey", "at": "2026-01-01T09:00:00Z",
    "summary": "Both routes, walked once.\n- North is shorter\n- South is sheltered",
    "media": [{"file": "shots/new.png"}],
    "diagram": {"kind": "flow", "nodes": [], "links": []}
  }]
}
```

The other fields of the ask and the record are as above.

- `file` is a path relative to the lane's media folder, `data/<lane id>/` in the home that holds the record. Its type gives its kind: a PNG, JPEG, GIF, WebP or SVG file is a picture, an MP4 or WebM file is a video, and an HTML file is a page. A path outside the folder, through a link or with `..`, is not served, and nor is a file that no record names.
- `choice` is optional and only for a picture: the zero-based choice it shows. The card shows it beside that choice.
- `side` is optional, `before` or `after`. A `before` and an `after` show side by side as one comparison.
- `caption` is optional.
- An ask or a report shows at most 8 items. A malformed item is dropped and the rest are kept.
- A video plays with the browser's own controls. A page opens in the card, in a sandbox frame, or in a new tab. It may run its own inline script, but it cannot use the network, send a form or reach another origin.
- A report needs a `key`, a `title`, a `summary` and an `at` time; `media` and `diagram` are optional. A record keeps at most 20 reports, and a malformed one is left out. The card and the shelf keep the line breaks of `summary`.
- `explainer` names a report of the same record. The card shows that report above the ask's detail. An explainer that names no report is ignored.
- **mark read** keeps a receipt in the board's state folder (`read-reports.json`). A report rewritten with a new `at` comes back unread. Only the crew removes a report, by leaving it out of its record.
- A drop-in lane and an external ask have no media folder, so their `media` is not shown.

## Add a model

The full executable includes the conversion workflow, certificate checks and ASCII/quadrant renderer.
Conversion requires Bun and Python's `uv` launcher; its isolated script environment installs the declared geometry dependencies.
No source models are downloaded by the app.
Only use assets you have permission to use; never publish personal, third-party-private or game-extracted models.

1. Use the dedicated drop-in root's `models/<group>/<ship>/` directory. Put `model.glb` and `manifest.json` together there.
2. Give every model a stable unique key, display name and explicit nose/up axes. Axes are `+x`, `-x`, `+y`, `-y`, `+z`, `-z`; forward and up must be perpendicular.

```json
{"key":"example-ship","name":"Example Ship","orient":{"forward":"+x","up":"+y"}}
```

3. Set `MODEL_ROOT` to that `models` directory and run the built-in converter:

```sh
./fmlanes --convert-ships "$MODEL_ROOT"
# Optional separate output:
./fmlanes --convert-ships "$MODEL_ROOT" --output "$CONVERTED_ROOT"
```

4. By default, output goes to `models/converted`. It contains `meshes.json` and little-endian signed-16-bit high/low triangle buffers. The converter excludes its own output from source discovery.
5. Start the normal full build with the same drop-in configuration. It preloads the admitted pool automatically. `--ships "$CONVERTED_ROOT"` explicitly selects a pool and takes its parent as the models root, so use it only when `CONVERTED_ROOT` sits directly inside `MODEL_ROOT`. For an output folder elsewhere, set both `models` (`MODEL_ROOT`) and `ships` (`CONVERTED_ROOT`) in the configuration file and start without `--ships`. Refresh an already open web page after changing the pool.
6. Open `/simulation`, choose the model, inspect nose/up orientation, rotate it, switch the ship view, and inspect the blocked and failed states. A rejected model's reason is in the collapsed **Model admission warnings** section there, and in the Keys box on the board.

Admission verifies the current source, manifest, converter, checker, renderer and output hashes, explicit orientation and reference-checked algorithm-2 certificates.
After duplicate, degenerate and winding repair, conversion compares the actual quantized output against its repaired source through the application's double-sided quadrant depth and triangle buffers.
Nine fixed oblique/cardinal views detect newly missing surfaces, added surfaces and inverted normals; mathematical openness alone is diagnostic, not a rejection.
The high level of detail is checked at 96 cells wide with a normalized depth tolerance of 0.02 and a per-view visible-loss limit of 1%, retaining source detail when reduction loses visible surfaces.
The low level of detail is only drawn small, so it is checked on a 48 by 48 cell square with a depth tolerance of 0.08 and a visible-loss limit of 5%. The converter keeps the reduction with the fewest triangles that passes (quadric decimation or vertex clustering), and the full source when none passes.
A ship view draws the low level only while the ship is drawn at most 38 sub cells per hull radius, the size it was checked at; a larger ship keeps the high level.
These sampled views do not establish completeness for off-view or subpixel geometry.
A failed model does not hide healthy models; admission warnings explain rejected entries. The board shows them in the Keys box, and a small dot on each Keys control says they are there. `/simulation` shows them in a collapsed section.
An outdated or altered certificate cannot serve a mesh.
Do not edit a certificate to force a model through.

Public converter checks construct unequal-axis tetrahedra, open surfaces and missing-face regressions; no external model fixture is required.
The normal runtime configuration can privately preload a local pool without publishing its inventory or locations.

## External asks

Another tool can show its own open questions on the board as asks (ADR 0008).
Set `external_asks` in the configuration to a directory outside every home. The board reads two folders in it:

- `asks/<key>.json`: one open question. The other tool writes it, and writes a new file to change it.
- `answers/<key>.json`: the answer to that question. When this file exists, the ask is closed and leaves the board.

An ask file is one ask object, as in a [lane record](#structured-lane-records), with two more fields:

```json
{
  "lane": "Route planning",
  "form": "choice",
  "key": "route-1",
  "question": "Which route should the trip use?",
  "reason": "The trip plan waits on the route.",
  "detail": "Synthetic context, shown on the card.",
  "choices": [
    {"label": "North", "effect": "Use the shorter route."},
    {"label": "South", "effect": "Use the sheltered route."}
  ],
  "pick": 1,
  "pick_reason": "The sender recommends it.",
  "effort": "read",
  "asked": "2026-01-01T09:00:00Z",
  "pictures": [{"file": "pictures/south.svg", "caption": "South route"}]
}
```

- `lane` is required, at most 80 characters. Asks with the same `lane` share one lane on the board, with the ID `external/<lane in lowercase, with dashes>`.
- `key` must match the file name, without `.json`.
- `pictures` is optional: up to 8 PNG, JPEG, GIF, WebP or SVG files, each a path relative to the directory, with an optional `caption`. A picture outside the directory is not served. The card shows each picture under the reason; a click opens it full size.
- `detail` shows on the card under the reason. An ask in a lane record shows its `detail` the same way. The card keeps the line breaks of `reason` and `detail`, so a list stays a list; the text is never read as HTML. The terminal shows each on one line.
- An external ask stays on the board until it is answered, whatever its age.
- A file that is not a valid ask is left out. When its `lane` can be read, its lane counts it with the asks the crew must fix.

An answer sent from the Ask station writes `answers/<key>.json` once, through a temporary file and a link, so a second answer to the same key is refused:

```json
{"key": "route-1", "kind": "choice", "choice": 1, "text": "South: Use the sheltered route.", "asked": "2026-01-01T09:00:00Z", "answered_at": "2026-01-01T10:00:00Z"}
```

`kind` is `choice`, `own`, `skip`, `grill`, `done` or `cannot`, as in a sitting; `choice` is present only for a choice. `text` is the words the intake would get.
The other tool reads answer files it did not write, and writes an answer file when the question is answered on its side. It should put `answered_at` in that file and leave the file in place until the board has read it, so the pace line counts the close at the right time. The board writes nothing else in the directory and never deletes a file.

## Quality checks

Run the Go and web quality commands before opening a pull request. The web commands need bun 1.3.14, the version the quality workflow pins:

```sh
test -z "$(gofmt -l .)"
go vet ./...
go build .
go test ./...
for target in darwin/amd64 darwin/arm64 linux/amd64 linux/arm64; do
  CGO_ENABLED=0 GOOS="${target%/*}" GOARCH="${target#*/}" go build -trimpath -o "${TMPDIR:-/tmp}/fmlanes" .
  go run golang.org/x/vuln/cmd/govulncheck@v1.11.0 -mode=binary "${TMPDIR:-/tmp}/fmlanes"
done
python3 -m venv "${TMPDIR:-/tmp}/lizard"
LIZARD_PY="${TMPDIR:-/tmp}/lizard/bin/python"
"$LIZARD_PY" -m pip install --disable-pip-version-check 'lizard==1.24.1'
"$LIZARD_PY" scripts/complexity-check.py --self-test
"$LIZARD_PY" scripts/complexity-check.py --base "$(git merge-base origin/main HEAD)"
python3 scripts/leak-check.py --self-test
python3 scripts/board-ready.py --self-test
python3 scripts/slop-check.py
python3 scripts/doc-slop-check.py
(cd web && bun install --frozen-lockfile && bun run format:check && bun run lint && bun run typecheck && bun test && bun run build)
PYTHONDONTWRITEBYTECODE=1 uv run --with trimesh --with numpy --with fast-simplification --with networkx --with scipy python converter/test_converter.py
# Needs NODE_PATH for Playwright and ./fmlanes from go build -o fmlanes . (see the simulation budget section):
node web/perf/simulation-budget.mjs --binary ./fmlanes
```

The quality workflow runs on pull requests and pushes to `main`, and runs `go test ./...` on macOS as well as Ubuntu; the no-leak workflow runs on pull request events.

The function-complexity gate compares all tracked and unignored `.go`, `.js`, `.jsx`, `.py`, `.ts`, and `.tsx` source in the base and current tree, including new files.
It excludes `vendor/`, `node_modules/`, `web/app.js`, files ending in `_generated.go`, `.gen.go`, or `.generated.go`, and files marked `Code generated ... DO NOT EDIT.`
Only new or worsened functions above CCN 15 fail; unchanged functions above the limit do not fail.

The required no-leak scan checks every outgoing commit in the PR (its file paths, file contents, full commit message, and author and committer names and emails), the PR head tree, and the PR title and body.
A commit identity may only be the GitHub noreply address `<id>+<login>@users.noreply.github.com` or the repository owner's login (`--owner-login`, which CI takes from the repository owner); every other identity value goes through the denylist and generic shape checks.
Identity allowances never apply to file content, paths, messages, or issue and PR text.
The generic email shape rule skips one exact quoted synthetic credentialed-URL fixture in `lane_record_test.go`; the denylist and every other check still apply to that file.
The generic private-IP shape rule skips one exact quoted synthetic host string in the Host-guard test `state_test.go`; the denylist and every other check still apply to that file.
A commit's committer email may also be GitHub's web-flow address, the one GitHub uses to sign commits it creates; it is never allowed as an author email.
The commit message scan skips Dependabot's exact `Signed-off-by` trailer line only when it is in the message's final trailer block; the denylist and every other check still apply to the message.
Local prepublication scans can also check an issue's title and body by passing `--event-file` a JSON file shaped `{"issue": {"title": ..., "body": ...}}`.
A file with no `issue` or `pull_request` object fails the scan.
CI does not scan issues.
The secret-bearing job runs only the trusted default-branch scanner and reads PR Git objects as data; it never executes PR code.
Set repository secret `LEAK_DENYLIST` from the private local denylist using repository Actions settings or a CLI that reads from stdin; never pass the value as an argument or print it.
Never commit or encode the value in artifacts or other public text.
The scan fails when the secret is missing or blank.

## UI changes

Every UI change starts with a Mobbin study. Before you change a station, search real screens for the same job with the Mobbin MCP (`search_screens`, or `search_flows` for a journey), and link the screens you used in the pull request. Then take before and after screenshots at desktop and phone width from `testdata/sample-home`.

## Releasing

1. Set `VERSION` to the new `X.Y.Z` and add `release-notes/vX.Y.Z.md`.
2. Commit, then push the tag `vX.Y.Z` on that commit.

The Release workflow runs on every `v*` tag. It checks that the tag matches `VERSION` and that the release notes exist, reruns `go vet`, `go test`, the web tests and the check that `web/app.js` matches a fresh build, then builds four archives, `darwin` and `linux` on `amd64` and `arm64`, runs govulncheck on each binary before it is packaged, writes `SHA256SUMS`, and publishes them as a GitHub release.

## Web bundle

Build `web/app.js` with bun 1.3.14, the version CI pins; other versions emit different bytes. After rebuilding it, rebuild the Go executable so it embeds the updated bundle.
Runtime proof should use synthetic homes, a stand-in keyed-answer command, all four terminal `--once` stations, and actual desktop/phone browser surfaces.

## Public geometry

Built-in defaults and public test fixtures are self-made generic procedural or hand-built geometry.
No third-party models, inherited baked frames or previously credited model sources are included.
Personal models and local preload configuration stay outside version control.

## Licence

Firstmate Lanes is released under the MIT licence. See [LICENSE](LICENSE).

