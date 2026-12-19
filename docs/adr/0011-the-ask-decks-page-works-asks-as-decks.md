# The Ask decks page works asks as decks

The Ask cards page showed every open ask as a card, but it was read only: the user could look at a card and do nothing with it. The user asked for decks of cards to work through: open one, select a card, answer, think about a card later, go back and forward, and defer by energy level. So the page, now named Ask decks and still at `/ask-cards`, works the open asks as decks.

**Energy check-in.** The page opens by asking how much energy the user has now: **Low** deals one quick answer deck of the quick asks from every lane, the most blocking first; **OK** deals the quick and think asks, one deck per context (the lane's second mate, or the lane itself when it has none); **High** is the deep session, with the think and deep asks per context, heaviest first. Each row says how many cards it deals. Above it, one count for every lane is split by weight, and at zero the page says that nothing needs the user.

**Weight.** Each card shows its weight, **Quick**, **Think** or **Deep**, with a one-line reason, and three buttons set another. The card stays in its deck until the check-in ends, so an answer is never dropped from the send. Until a light agent judges asks, a stand-in rule reads the crew's own label: quick is Quick, a discussion is Deep, and any other to-read ask is Think. The card says that the reason comes from the stand-in rule.

**Working a deck.** A deck opens one card at a time. A pick marks the card and does not move on; Next and Back move through the deck. **Think later** moves a card to the end of its deck. Skip, grill and an own answer work as in the Ask station. The crew pick is marked on its own choice, with the crew's reason. Every card is answered one at a time: there is no way to take all the crew picks at once.

**Sending.** Answers go to Firstmate through the answer intake (ADR 0005), one deck at a time. The send card comes at the end of the deck, when the deck's answers reach 8 points (Quick 1, Think 2, Deep 4), or when the user stops and sends. A sitting size the user set by hand in the Ask station wins over the points. The cards not answered stay open for the next sitting, unchanged. After a send, the page offers the next deck, or a new check-in, and does not open it by itself.

**Defer.** **Save for next deep session** books a card into the first deck of the next High check-in; a card put off during a High check-in waits for the one after. A card cannot be put off without end: after `DEFER_CAP` (2) defers, or once a deferred card has waited `WAIT_CAP_DAYS` (7 days) since it was asked, it can no longer be deferred or moved to later. Before it shows, the page asks the user to take a break and come back with a clear head. The card then asks the user to work it through: answer it, or pick what blocks it (a grill request, the crew decides, or an own answer that says what blocks it; on a to-do card, Can't do it or Skip). Until it has an answer, Next, Enter, → and Esc do not pass it, and the saved deck is the only deck that opens: the other tiles are locked. Stop and send (`x`) ends the check-in, with no next deck offered, and the card stays first at the next High check-in. Every check-in shows how many deferred cards are overdue, past the limit, and that they need a High sitting; they are not forced into Low or OK.

The user's weights and defer counts are kept in the browser, like the sitting size. Think later lasts while the page is open.

The check-in, the three weights, the 8-point sitting and the deferral to the next deep session follow the user's answers on the energy round. The quick answer deck orders its cards by `blocks` in `web/ask-cards.ts`: a card that names crew work waiting on the answer counts as blocking, and the most blocking come first, then the oldest. That measure is one small rule, kept apart so a later answer can replace it; it is still open. The crew pick list is removed: the crew pick is marked on its own choice. Stop and send leaves the unanswered cards open for the next sitting. Each check-in starts every deck at its first open card, and the open deck keeps the weights the check-in dealt, so a weight picked during a check-in does not reorder it.

## Considered options

- Two doors, a quick answer deck and a deep session, with no check-in: the user chose the energy check-in.
- One tap to take every crew pick, or a list to tick them: the user answers each card one at a time, with the crew pick marked on its choice.
- Answers sent as each card is picked: faster, but it removes the last look before the crew gets the answer.
- A new endpoint for deck answers: the answer intake already takes a batch of answers and reports each one, so a second path would only duplicate it.
- A defer with no limit: a hard ask could wait without end, and the user asked for a limit.
