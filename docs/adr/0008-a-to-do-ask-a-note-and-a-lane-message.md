# A to-do ask, a note beside a choice and a message to a lane

The dashboard answered only questions. Three things still went through other channels: a step that only the user can do (a sign-in, a device code, a cable), a short note that the user wants to add to a choice, and words to a crew that answer no ask. So the dashboard now carries all three.

A **to-do ask** is a third fixed form (ADR 0003). It names the step and says how to do it, and it can carry a diagram (ADR 0007). The user answers it with Done, Can't do it, with one short reason, or Skip. The answer goes into the sitting and to the crew like a choice: the same intake, the same key, and the label `done`, `cannot` or `skip`.

A **note** is optional and sits under the choices of a choice ask. The user types it before choosing. It goes in the same answer line after the choice. An empty note adds nothing.

A **lane message** is the user's own words to one lane's crew, from a box on the Lane station. It goes at once, after its own confirmation, and not in a sitting: it answers no ask, so the answer intake cannot take it, because the intake closes held asks by key. The dashboard runs the owning home's steering command for that lane's task. This is the route the intake takes to tell a crew its answer. The box shows whether each message was sent.

## Considered options

- Steps as choice asks with "Done" and "Not done" choices: no new form, but the card cannot say how to do the step, and Can't do it has no place for its reason.
- A note as an own answer: the choice is lost, and the crew must guess which choice the words go with.
- Lane messages through the answer intake under a made-up key: the intake refuses a key that names no held ask, and a fake hold would show as a call the user still owes.
- Lane messages in the sitting: a message answers no ask, so holding it back until the sitting is sent only delays it.
