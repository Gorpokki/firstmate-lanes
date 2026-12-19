# The Ask decks page works asks as decks

The Ask cards page showed every open ask as a card, but it was read only: the user could look at a card and do nothing with it. The user asked for decks of cards to work through: open one, select a card, answer, think about a card later, go back and forward, and keep heavy asks for when there is energy for them. So the page, now named Ask decks and still at `/ask-cards`, works the open asks as decks.

The page has two **doors**. The **quick pull** is one deck of the quick asks from every lane. The **deep session** has one deck for each context (the lane's second mate, or the lane itself when it has none) for the asks that need thought. A tile shows each deck's count, a progress bar and Start or Continue. A deck opens one card at a time. A pick marks the card and does not move on; Next and Back move through the deck. **Think later** moves a card to the end of its deck. **Save for the next deep session** books a card as the first deck of the deep session. Skip, grill and an own answer work as in the Ask station.

Answers go to Firstmate through the answer intake (ADR 0005), one deck at a time: at the end of the deck, when the deck's sitting is full, or when the user stops and sends what is answered. The rest of the deck stays open, unchanged. After a send, the page offers the next deck and does not open it by itself. With nothing open, it says that nothing needs the user.

Each of these is a default that waits on the user's answers on the energy round, and each is one small rule in `web/ask-cards.ts` or `web/AskCards.tsx`:

- Two doors, quick pull and deep session, not one mixed sitting or an energy check-in.
- Three weights, Quick, Think and Deep. Until a light agent judges an ask, Quick is the crew's quick label and Think is its to-read label; nothing is Deep yet.
- A sitting fills to 8 points: Quick 1, Think 2, Deep 4.
- A deferred card goes to the next deep session, not the back of the line or a time slot.
- One count for every lane, split by weight, and an all-clear at zero.
- In a quick pull, an ask that names crew work waiting on it comes first, then the oldest.
- The user ticks the crew picks they agree with, and only those become answers.
- Stop and send: the answered cards go, and the rest stay open.

The saved cards are kept in the browser, like the sitting size. Think later lasts while the page is open.

## Considered options

- Answers sent as each card is picked: faster, but it removes the last look before the crew gets the answer.
- A new endpoint for deck answers: the answer intake already takes a batch of answers and reports each one, so a second path would only duplicate it.
- An energy switch, low or high, that hides heavy cards: it asks the user to rate themselves each time, and heavy cards from many contexts still come mixed in one deck.
