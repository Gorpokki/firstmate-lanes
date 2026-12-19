import type {Ask,Fleet,Lane} from './stations';
import type {SittingAnswer} from './sitting';
import {askInstance} from './sitting';

// The Ask decks (ADR 0011). Two doors: a quick pull, one deck of the quick asks from every lane, and a deep session,
// one deck per context for the think and deep asks. A context is the lane's second mate; a lane with no second mate,
// such as one mirrored from an external ask feed, is its own context. Each default below is one small rule, kept
// apart so the captain's answers on the energy round can replace it.
export type AskCard={lane:Lane;ask:Ask;id:string};
export type Deck={name:string;cards:AskCard[];readOnly:number;returned:number;held:number};
export type Door='quick'|'deep';
export type Weight='quick'|'think'|'deep';
export const QUICK_PULL='Quick pull',SAVED_DECK='Saved for your next deep session';

// Weight: the crew's own effort label until a light agent judges it: quick is quick, to read is think.
export const weightOf=(ask:Ask):Weight=>ask.effort==='quick'?'quick':'think';
// Sitting size: a deck stops for a send when its answers reach this many points.
export const POINTS:Record<Weight,number>={quick:1,think:2,deep:4},SITTING_POINTS=8;
export const pointsOf=(cards:readonly AskCard[])=>cards.reduce((n,card)=>n+POINTS[weightOf(card.ask)],0);

export const contextOf=(lane:Lane)=>lane.secondMate||lane.name;
const cardOf=(lane:Lane,ask:Ask):AskCard=>({lane,ask,id:askInstance(lane.id,ask.key,ask.asked)});
const asked=(card:AskCard)=>{const t=Date.parse(card.ask.asked);return t>0?t:Infinity;}; // Go's zero time is unknown: last
const oldest=(a:AskCard,b:AskCard)=>asked(a)-asked(b)||a.lane.name.localeCompare(b.lane.name);
// Quick pull order: an ask that names crew work waiting on it first, then the oldest.
const blockingFirst=(a:AskCard,b:AskCard)=>Number(!a.ask.waits_on_this)-Number(!b.ask.waits_on_this)||oldest(a,b);

// Every open card of a reading, with sent cards gone.
export const openCards=(fleet:Fleet,gone:ReadonlySet<string>=new Set())=>fleet.stationLanes.flatMap(lane=>lane.asks.map(ask=>cardOf(lane,ask))).filter(card=>!gone.has(card.id));
// One count for every lane, split by weight. Cards that cannot be answered here are not counted.
export function weightCounts(cards:readonly AskCard[]):Record<Weight,number>{
 const counts={quick:0,think:0,deep:0};
 for(const card of cards)if(card.ask.answerable)counts[weightOf(card.ask)]++;
 return counts;
}

// The count above the doors, and each door's count of cards it can open.
export function doorCounts(fleet:Fleet|null,saved:ReadonlySet<string>,gone:ReadonlySet<string>){
 const counts=weightCounts(fleet?openCards(fleet,gone):[]),total=counts.quick+counts.think+counts.deep;
 const quick=fleet?askDecks(fleet,'quick',saved,gone).reduce((n,deck)=>n+deck.cards.length,0):0;
 return {counts,quick,deep:total-quick};
}

// The decks behind one door. A saved card waits for the deep session, as that door's first deck.
export function askDecks(fleet:Fleet,door:Door,saved:ReadonlySet<string>=new Set(),gone:ReadonlySet<string>=new Set()):Deck[]{
 const blank=(name:string):Deck=>({name,cards:[],readOnly:0,returned:0,held:0}),byName=new Map<string,Deck>();
 const deckOf=(name:string)=>{if(!byName.has(name))byName.set(name,blank(name));return byName.get(name)!;};
 const inDoor=(card:AskCard)=>(weightOf(card.ask)==='quick'&&!saved.has(card.id))===(door==='quick');
 if(door==='deep')deckOf(SAVED_DECK);
 for(const card of openCards(fleet,gone).filter(inDoor)){
  const deck=deckOf(door==='quick'?QUICK_PULL:saved.has(card.id)?SAVED_DECK:contextOf(card.lane));
  if(card.ask.answerable)deck.cards.push(card);else deck.readOnly++;
 }
 if(door==='deep')for(const lane of fleet.stationLanes)if(lane.invalidAsks){const deck=deckOf(contextOf(lane));deck.returned+=lane.invalidAsks;deck.held+=lane.held||0;}
 const decks=[...byName.values()].filter(deck=>deck.cards.length||deck.readOnly||deck.returned);
 for(const deck of decks)deck.cards.sort(door==='quick'?blockingFirst:oldest);
 return decks.sort((a,b)=>Number(b.name===SAVED_DECK)-Number(a.name===SAVED_DECK)||b.cards.length-a.cards.length||b.returned-a.returned||a.name.localeCompare(b.name));
}

// The order a deck is worked in: its cards, with the ones marked to think about later moved to its end.
export const deckOrder=(deck:Deck,later:ReadonlySet<string>)=>[...deck.cards.filter(card=>!later.has(card.id)),...deck.cards.filter(card=>later.has(card.id))].map(card=>card.id);
// The card after or before one in that order; null past the end means the deck's end card.
export const stepFrom=(order:readonly string[],at:string|null,step:-1|1):string|null=>{
 const i=at===null?order.length:order.indexOf(at);
 return order[Math.max(0,i+step)]??null;
};
// The card a deck shows: the one the user moved to while it is still in the deck, else the first card not answered.
// null is the deck's end card.
export const currentId=(order:readonly string[],kept:string|null|undefined,answered:(id:string)=>boolean)=>{
 if(kept===null)return null;
 return kept&&order.includes(kept)?kept:order.find(id=>!answered(id))??order[0]??null;
};
// A deck's sitting is full when its answers not yet sent reach the sitting's points.
export const sittingFull=(deck:Deck,answers:Readonly<Record<string,SittingAnswer>>)=>pointsOf(deck.cards.filter(card=>answers[card.id]))>=SITTING_POINTS;

// Asks saved for the next deep session, kept in the browser like the sitting size, by ask (lane, key and the time it was asked).
const SAVED_KEY='lanes.saved-for-deep';
export function loadSaved():Set<string>{
 try{const list=JSON.parse(globalThis.localStorage?.getItem(SAVED_KEY)||'[]');return new Set(Array.isArray(list)?list.filter(item=>typeof item==='string'):[]);}catch{return new Set();}
}
export function storeSaved(saved:ReadonlySet<string>){
 try{localStorage.setItem(SAVED_KEY,JSON.stringify([...saved]));}catch{/* a private window keeps the list for this page only */}
}
