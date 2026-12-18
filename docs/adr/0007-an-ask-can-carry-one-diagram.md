# An ask can carry one diagram

Some asks are about a structure: a flow with two routes, or the order of calls between two parts. The words of the ask then make the user draw the structure in their head. So an ask can now carry one optional `diagram` field, and the card draws it. The crew writes boxes and arrows, not pictures: the dashboard places them and draws them, so every diagram looks the same and no crew file runs as code in the dashboard.

A diagram has a kind. A flow places its boxes in steps from left to right, by the longest path to each box; on a phone, from top to bottom. A sequence puts each participant in a column and each message in a row, in the given order. An architecture is a flow whose boxes can belong to a named group: each group gets its own run of steps and a frame round its boxes. A data flow is a flow in which every arrow carries data, and a lifecycle is a flow of states; each adds the box roles it needs, such as a data store or a waiting state. Tables and classes are boxes on a grid, each with a row per field; their links run in the gaps between boxes, and the ends of a link show how the two sides relate. A tree has one root and one parent for every other box; a wide screen draws it top down, a phone as an indented outline. A timeline places each event by its time on a clock, with a band for each group, and a waterfall gives each span of a trace a row and a bar on a shared scale, nested under its parent span; neither needs links. Each box and arrow can have a role, and a legend names the roles that the diagram uses. A choice ask can give one ordered path for each choice: when the user points at a choice or moves to it with the keyboard, the card marks the boxes of that path and, for each pair of neighbouring steps, the arrow from the first step to the second; only when no such arrow exists does it mark the arrow back from the second step to the first. The rest is dimmed.

Each card has its own live and still control. Live shows the diagram one step at a time, runs the main path (in a data flow, every arrow) three times, and then stops. Still shows all of the diagram at once, or one step at a time when the user asks for it. A user who asks the system for reduced motion gets still first. The motion is CSS only and stops by itself, so an idle card does no work, and a hidden page pauses it. The user can save the diagram as an SVG file or as a PNG picture. Both keep the card's dark ground.

The diagram is not needed to answer. If the field is malformed, the dashboard drops the diagram and keeps the ask, so the ask shows as it does without a diagram. An ask with no diagram shows as before.

## Considered options

- A picture file or an SVG from the crew: the crew can draw anything, but each card looks different, and the dashboard must clean SVG before it shows it.
- Mermaid or another diagram text: well known, but the dashboard needs a large parser, and the text gives no way to mark the path of one choice.
- More diagram kinds: each kind is more layout code. The first build covered flow and sequence; architecture, data flow and lifecycle reuse the flow layout; tables, classes, trees, timelines and waterfalls have their own layouts.
- A malformed diagram makes the ask malformed: the user then loses a question because of a drawing.
- Motion that runs while the card is open: the board would do work while idle.
