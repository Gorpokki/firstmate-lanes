# A quick-answer sitting has a cap, an order and exclusions

A retro of one quick-answer sitting showed what a short sitting can carry. One-tap picks with a recommendation, and physical steps only the reader can do, carried it. A failed step, a design choice with three or more options, and a result that needed reading an experiment design ended it. The Low deck of the Ask decks page (ADR 0011) dealt every quick ask with no regard for this. So the Low deck now follows a few generic rules, kept in `web/ask-cards.ts` beside the deck code.

**Kinds and cost.** Each ask has one kind with a cost in minutes: a pick with a recommendation (1), a pick without one (1), an action step (2), a picture choice (4) and an analysis (6).

**Cap.** A sitting holds at most 6 items or 20 minutes of cost, whichever comes first. Both numbers and every cost are defaults. A reader's own numbers are kept in this browser's local storage only (`lanes.quick-sitting`), never in the repo. A size the reader sets by hand on the Ask station replaces only the item cap; the minute cap and the stop below still apply.

**Order.** Picks with a recommendation, then picks without one, then actions, then at most one picture choice, then at most one analysis. Inside a kind, the most blocking ask first, then the oldest.

**Exclusions.** A quick sitting leaves out an ask with `crew_can_do` (the crew could do it with a signed-in browser or keys), an ask with `run_unchecked` (a runnable step not pre-checked where the reader runs it), an ask with `needs_experiment_design` (a result that needs reading an experiment design), a choice of three or more options, and an open topic. The three flags are optional booleans on any ask.

**Stop.** After a failed step (Can't do it) or a clarifying question (a grill request), or once the cap is reached, the sitting is stopped: its open asks are no longer offered, and Send still sends what was answered. A Send from the Quick answer deck ends that sitting too: it does not refill after Send, and sent answers are not counted toward a cap. A new energy check-in or a reload starts a new sitting. Unsent answers from an earlier sitting stay as drafts in their deck, but only answers given in the current sitting count toward its stop and caps. The Quick answer deck follows only these quick rules, in Glance and Sitting alike; OK and High keep the soft points rule from ADR 0011.

**Energy.** A check-in label is a guess. `sittingEnergy` lets a later correction win over the label, and, with no correction, a heavier card the reader answered with a choice, an own answer or a done step lifts the energy to what that card needs. A skip, a stop or a grill does not count. The Ask decks page calls it: the first energy pick is the label, and every later pick on the energy control is a correction. The observed answers are read when the reader checks in or returns to the deck list, so the energy does not change under an open deck. An answer that counts stays counted after it is sent.

## Considered options

- Judge each ask with a light agent: the rules above are plain and testable, and a later agent can replace them.
- Put the reader's measured numbers in the repo as defaults: the repo is generic for any instance, so they stay in local settings.
- Stop the sitting at a free-text own answer: an own answer is a medium-cost item, not a sign the sitting is over.
