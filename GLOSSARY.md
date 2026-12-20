# fm-lanes

The dashboard that shows every lane of a Firstmate fleet, and lets one person answer what the lanes ask of them.

## Language

**Lane**:
One piece of work that one crew owns, from start to done.
_Avoid_: task, job, ticket

**Crew**:
The agent that does the work of one lane.
_Avoid_: worker, agent

**Second mate**:
The agent that runs one group of lanes; asks group by it.
_Avoid_: product, context, home

**Lane record**:
The small record that a crew writes for its lane; the dashboard's only source of lane facts.
_Avoid_: status file, state file

**Ask**:
A question from a crew that only the user can answer.
_Avoid_: decision, question, open loop

**Choice ask**:
An ask with one question, a reason and two to four choices.
_Avoid_: quick ask, option ask

**Discussion ask**:
An ask for a matter that is not a plain choice; it names what must be decided and opens a grill.
_Avoid_: grill request, open ask

**To-do ask**:
An ask for a step that only the user can do; it says how, and the user answers Done, Can't do it or Skip.
_Avoid_: action item, task ask

**Note**:
A few words that the user adds to a choice; they go to the crew with the choice.
_Avoid_: comment, remark

**Lane message**:
The user's own words to one lane's crew, outside its asks; the crew gets them as a new instruction.
_Avoid_: steer, chat

**Crew pick**:
The choice that the crew recommends for a choice ask.
_Avoid_: recommendation, default

**Grill**:
A talk between the user and a crew about an ask, held before the user chooses.
_Avoid_: discussion request, interview

**Station**:
One of the four screens of the dashboard: Ask, List, Fleet, Lane.
_Avoid_: view, tab, page

**Board**:
The frame around a station: the summary, the station rail and the fleet strip. The Ask station hides it.
_Avoid_: chrome, frame

**Home**:
One Firstmate installation and the lanes that it runs.
_Avoid_: instance, fleet

**Block**:
A lane that is stopped by something its crew cannot clear.
_Avoid_: blocker, stuck lane

**Needs you**:
The state of a lane that has an open ask or a block.
_Avoid_: waiting on captain

**Holding**:
The state of a lane that is parked, or that says it works but went silent.
_Avoid_: parked, stale, unknown

**Board suggestion**:
The choice that the dashboard marks on a choice ask for which the crew gave no pick.
_Avoid_: default, recommendation

**Quick**, **To read**:
The two effort classes of an ask: one that the user answers at a glance, and one that the user reads first.
_Avoid_: shallow, deep

**Weight**:
How heavy an ask is: **Quick**, **Think** or **Deep**, worth 1, 2 and 4 points in a sitting. Until a light agent judges it, a stand-in rule reads the crew's Quick or To read label, and the user can change it.
_Avoid_: effort score, size

**Energy check-in**:
The first question on the Ask decks page: Low, OK or High. Each level deals its own decks.
_Avoid_: mood, mode

**Room**:
How much room the user has now, on the Ask decks page: **Glance**, quick cards only and up to 4 points, or **Sitting**, 8 points. A phone opens in Glance and a desk browser in Sitting; one tap changes it for the open tab. The room named Sitting is not a sitting: it sets how big each sitting is.
_Avoid_: mode, context

**Pace line**:
One line on the Ask decks page: how many asks were asked and how many left the board in the last seven days, and how old the oldest open ask is.
_Avoid_: stats, velocity, burndown

**Deck**:
The asks of one context, or the quick answer deck, dealt for one energy level on the Ask decks page and worked one card at a time.
_Avoid_: stack, pile, group

**Quick answer**, **Deep session**:
The Low deck of the quick asks from every lane, kept to a cap, an order and exclusions (ADR 0013), and a High check-in, whose first deck holds the asks the user saved for it.
_Avoid_: quick pull, low energy, high energy

**Work-through card**:
A deferred card past the defer limit, or one deferred once that has waited seven days since it was asked: it comes after a break, cannot be deferred again, and is not passed until it has an answer: the user picks what blocks it (a grill request, the crew decides, or their own answer; on a to-do card, Can't do it or Skip). Every check-in counts these as overdue.
_Avoid_: forced card

**Think later**:
Moves a card to the end of its deck, for the user to come back to before the deck ends.
_Avoid_: defer, snooze

**Sitting**:
One short run of asks that the user answers in one go; its answers go to Firstmate together.
_Avoid_: batch, session, queue

**Own answer**:
An answer that the user types in their own words when no choice of the ask fits.
_Avoid_: free text, other

**Skip**:
No answer from the user: the crew chooses by itself and says what it chose in its next status line.
_Avoid_: pass, dismiss

**Defer**:
The user wants to answer the ask, but not now: the ask comes back in a later sitting. On the Ask decks page, a deferred card is saved as the first deck of the next deep session, a limited number of times.
_Avoid_: snooze, later

**Save**:
The dashboard's last reading of the fleet.
_Avoid_: snapshot, refresh

**Changed lanes**:
The lanes whose state changed since the user last looked.
_Avoid_: since line, diff

**Autonomy share**:
The share of lanes that ran without the user.
_Avoid_: autonomy score

**Crew's last word**:
The newest status line of a lane.
_Avoid_: note, last status

**Heat grid**:
The first display of the Fleet station: one tile for each lane, in the colour of its state.
_Avoid_: heatmap

**Shipyard**:
The second display of the Fleet station: each lane's ship in its own place, under a camera that the user moves.
_Avoid_: berths, berth view, dock view

**Shipping now**:
The third display of the Fleet station: one ship at a time, which the user steps through: one for each second mate with live work in Beads, its status log or its tasks, and one for each main-home task whose ship state is working, pr ready or blocked.
_Avoid_: ship carousel

**Ship state**:
The live state of one task or second mate: working, paused, blocked, pr ready or stale. Only working, blocked and pr ready ship; paused is shown in the lane's detail and does not ship. Stale is a second mate whose only evidence is an in-progress Beads item, with no working line from the last two hours and no working crew; it is shown in the lane's detail and does not ship. Stale or missing evidence, and a lane with no status log of its own, makes it unknown. The task's `bead=` is shown beside it and does not decide it.
_Avoid_: ship status, PR state

**Holo view**:
The ASCII ship of one lane (lit, flat or as bars), which the user can turn and zoom.
_Avoid_: hologram, viewscreen, carousel

**External ask**:
An ask that another tool keeps and the board shows from a directory; its answer goes back as a file.
_Avoid_: mirrored ask, imported ask

**Build state**:
How far the ship of a lane is built; it shows the status of the lane.
_Avoid_: progress

**Media**:
The pictures, videos and pages that an ask or a report shows, from the lane's media folder.
_Avoid_: attachments, assets

**Report**:
A finished-work report or explainer that a crew puts on its lane; it stays unread on the reports shelf until the user marks it read.
_Avoid_: summary, write-up

**Reports shelf**:
The fold on the Lane station that lists a lane's unread reports, newest first.
_Avoid_: report inbox, reports tab

**Explainer**:
A report that an ask names, so that its card shows the report above the ask.
_Avoid_: attachment, context
