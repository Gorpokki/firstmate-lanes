# Cards show media, and lanes keep reports

A diagram cannot show everything an ask is about. Some asks are about how a screen looks, how a change looks before and after, or how a mock page behaves when the user clicks it. And when a crew finishes work, the user wants its report on the board, with its pictures, until they have read it. So an ask can now carry `media`, a lane record can carry `reports`, and an ask can show one of those reports as its explainer.

Media are files, not links. Each item names a file by a path relative to the lane's media folder, `<home>/data/<lane id>/`, which a crew already keeps for its own output. The type of the file gives its kind: a picture, a video or a page. A picture can belong to one choice, and two items can be the before and after halves of one comparison. The board serves a file only when the lane's current record names it, only from inside that folder after links are resolved, and only with a policy that runs no script in a picture or a video. A page runs its own inline script in a sandbox, with no network, no form and no other origin; the card opens it in a frame or in a new tab.

A report has a key, a title, a summary, a time, and optional media and a diagram. The Lane station shows the lane's unread reports in a fold, newest first. When the user marks a report read, the board keeps a receipt in its own state folder, so every screen that reads the board sees it as read. A report that the crew rewrites with a new time comes back unread. The board never deletes a report: the crew removes it from its record when it is no longer needed.

An ask's `explainer` names a report of the same record. The card then shows that report's title, summary, media and diagram above the ask's own detail.

Where finished reports are kept for the long term is not decided here. The board reads them from the lane record and writes nothing outside its own state.

A malformed media item is dropped and the rest of the ask is kept, as with a diagram. A malformed report is left out. A lane with no media folder, such as a drop-in lane, shows no media.

## Considered options

- Links to any URL: the crew could show anything, but the board would load files from places it does not control, and a page could reach the network.
- Any path on the machine: the board would then serve files that no crew meant to show.
- A separate reports folder per home: a second source of lane facts, against ADR 0004.
- Read state in the browser only: a report read on the phone would stay unread on the desktop.
