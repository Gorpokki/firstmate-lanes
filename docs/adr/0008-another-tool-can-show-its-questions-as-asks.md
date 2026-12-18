# Another tool can show its questions as asks

A user can keep open questions in another tool as well as on the board. Until they move to one place, they want each question in both, and an answer on either side to close it on both. So the board reads external asks from one directory. The other tool writes one ask file for each open question, in the ask shape of a lane record, with the name of its lane and its pictures. The board shows each ask that has no answer file. When the user answers on the board, the board writes the answer file. When the user answers in the other tool, that tool writes the answer file. In both cases the ask leaves the board at the next read.

The contract is files, not a call. The board does not know the other tool, and the other tool does not need the board to be running. A small bridge of the user's own copies questions out and answers back. Each answer file is made once, through a link that fails when the file exists, so two answers to one question cannot both be kept. The board never deletes a file in the directory; the bridge owns cleanup.

An external ask is answerable without a task ID in a home, because its answer goes to the directory and not to the intake. It stays on the board whatever its age, because the other tool, not the board, decides when it is closed. Pictures are files in the directory. The board serves them only from inside it, with a policy that runs no script, and only while their ask is open.

## Considered options

- Send the answer to an address of the other tool: the board then needs to know that tool and to be able to reach it.
- Put external asks on existing lanes: an answer would then need two ways out of one lane, and the other tool would need to know lane IDs.
- Convert the other tool's pictures into the board's diagram: most of its pictures are drawings that the diagram kinds cannot hold.
