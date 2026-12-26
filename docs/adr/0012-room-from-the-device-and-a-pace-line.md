# Room from the device, and a pace line

The Ask decks page (ADR 0011) asked only for energy. A quick phone check dealt the same 8-point sitting as a desk, so a Deep card could open on a phone between two other things. The page also gave no sense of pace: the user could not see whether asks came in faster than they went out. The user answered two questions on the schedule-and-context grill: the board picks a room from the device, and it shows this week's asks in and out, with the oldest open ask.

**Room.** A row above the energy check-in has two rooms. **Glance** deals quick cards only and fills a sitting at 4 points. **Sitting** deals as before and fills at 8 points. A viewport up to 700 pixels wide, or one whose main pointer is coarse (a touch screen), opens in Glance; any other opens in Sitting. One tap picks the other room. The pick is kept in the tab's session storage, so a new tab guesses from the device again. A sitting size set by hand in the Ask station still wins over the points. The third room in the grill, Settled in, is not built.

**Pace line.** Under the page title, one line says `this week: N new, M closed · oldest open: <age>`. No ask record holds the time an ask closed, so the board keeps a small log, `ask-pace.json` in its state folder, of each ask it has seen open: its lane, key and asked time, and the time it closed: the first reading it was gone from, or the `answered_at` of its answer file for an external ask (ADR 0008). An ask asked in the last seven days is new; an ask gone in the last seven days is closed; the oldest open ask is the open ask with the earliest asked time, also one the board hides for age. A closed ask leaves the log a week after it closed. The log holds ask keys and times only: no energy, room or other choice of the user.

## Considered options

- Ask the room at every check-in: the user chose the device guess, so the usual case costs no tap.
- Keep the room pick for good: a pick made on the couch would then be wrong at the desk the next day; it lasts for the tab.
- Count closed asks in the browser: each browser would count only what it saw while open, and two devices would disagree.
- Write a close time into the lane record: every home and crew would have to change; the board's own log needs no change outside it. Its limit: an ask that closes while no board reads counts at the next reading.
