import type {Ask,Fleet,Lane} from './stations';
import type {SittingAnswer} from './sitting';
import {askInstance,minutesSince} from './sitting';

// The Ask decks (ADR 0011). The user checks in with their energy, Low, OK or High, and the page builds decks to match:
// Low is one quick answer deck of the quick asks from every lane; OK and High have one deck per context (the lane's second
// mate, or the lane itself when it has none). High is the deep session: the asks the user saved for it come first.
// Each default below is one small rule, kept apart so later answers or a light agent can replace it.
export type AskCard={lane:Lane;ask:Ask;id:string};
export type Deck={name:string;cards:AskCard[];readOnly:number;returned:number;held:number};
export type Energy='low'|'ok'|'high';
export type Weight='quick'|'think'|'deep';
export const QUICK_ANSWER='Quick answer',SAVED_DECK='Saved for this deep session';
export const ENERGY:Record<Energy,{label:string;words:string;weights:Weight[]}>={
 low:{label:'Low',words:'only quick asks',weights:['quick']},
 ok:{label:'OK',words:'quick and think asks',weights:['quick','think']},
 high:{label:'High',words:'heavy asks first, one context at a time',weights:['deep','think']},
};

// Weight. Until a light agent judges each ask, a stand-in rule reads the crew's own label; the user can change it.
export type Weights=Readonly<Record<string,Weight>>;
export type Judged={weight:Weight;reason:string;mine:boolean};
export function standIn(ask:Ask):Omit<Judged,'mine'>{
 if(ask.effort==='quick')return {weight:'quick',reason:'the crew marked it quick'};
 if(ask.form==='discussion')return {weight:'deep',reason:'an open topic with no fixed choices'};
 const n=ask.choices?.length??0;
 return {weight:'think',reason:n?`the crew marked it to read; ${n} choices`:'the crew marked it to read'};
}
// Room: how much room the user has now. A phone opens in Glance, quick cards only and 4 points; a desk browser in
// Sitting, 8 points as before. One tap changes it; a pick lasts for this browser tab only.
export type Room='glance'|'sitting';
export const ROOM:Record<Room,{label:string;words:(quick:QuickLimits)=>string;points:number}>={
 glance:{label:'Glance',words:q=>`quick cards only · up to 4 points; Low: up to ${q.items} cards or ${q.minutes} min`,points:4},
 sitting:{label:'Sitting',words:q=>`8 points; Low: up to ${q.items} cards or ${q.minutes} min`,points:8},
};
export const roomFor=({narrow,coarse}:{narrow:boolean;coarse:boolean}):Room=>narrow||coarse?'glance':'sitting';
const ROOM_KEY='lanes.room';
export function startRoom():Room{
 let kept:string|null=null;
 try{kept=globalThis.sessionStorage?.getItem(ROOM_KEY)??null;}catch{/* no session storage: guess from the device */}
 if(kept==='glance'||kept==='sitting')return kept;
 const m=(q:string)=>!!globalThis.matchMedia?.(q).matches;
 return roomFor({narrow:m('(max-width: 700px)'),coarse:m('(pointer: coarse)')});
}
export const keepRoom=(room:Room)=>{try{sessionStorage.setItem(ROOM_KEY,room);}catch{/* the pick lasts for this page only */}};
export const judge=(card:AskCard,mine:Weights):Judged=>mine[card.id]?{weight:mine[card.id],reason:'changed by you',mine:true}:{...standIn(card.ask),mine:false};
// Sitting size: a deck stops for a send when its answers reach this many points, unless the user set a size by hand.
export const POINTS:Record<Weight,number>={quick:1,think:2,deep:4},SITTING_POINTS=8;
export const pointsOf=(cards:readonly AskCard[],mine:Weights)=>cards.reduce((n,card)=>n+POINTS[judge(card,mine).weight],0);

// Defer: a deferred card is booked into the next deep session. It cannot be put off without end: after DEFER_CAP
// defers, or once it has waited WAIT_CAP_DAYS and been deferred, it must be worked through, after a break.
export const DEFER_CAP=2,WAIT_CAP_DAYS=7;
export type Deferrals=Readonly<Record<string,number>>;
export const mustWork=(card:AskCard,deferred:Deferrals)=>{
 const n=deferred[card.id]??0;
 return n>=DEFER_CAP||(n>=1&&minutesSince(card.ask.asked)>=WAIT_CAP_DAYS*24*60);
};
export const mustWorkNow=(card:AskCard,deferred:Deferrals,answered:boolean)=>!answered&&mustWork(card,deferred);
export const overdueCount=(cards:readonly AskCard[],deferred:Deferrals)=>cards.filter(card=>card.ask.answerable&&mustWork(card,deferred)).length;
export const waitingCard=(cards:readonly AskCard[],deferred:Deferrals,answers:Readonly<Record<string,SittingAnswer>>)=>cards.find(card=>mustWorkNow(card,deferred,!!answers[card.id]));
// A move that reaches the end of a deck lands on the work-through card still waiting in it.
export const landing=(id:string|null,waiting?:AskCard)=>id===null&&waiting?waiting.id:id;
// Next in a full sitting, from a card already answered, goes to the deck's end, which lands on the waiting card.
export const moveTarget=(order:readonly string[],cur:string|null,step:-1|1,{answers,full,waiting}:{answers:Readonly<Record<string,SittingAnswer>>;full:boolean;waiting?:AskCard})=>
 landing(step>0&&full&&cur!==null&&!!answers[cur]?null:stepFrom(order,cur,step),waiting);

export const contextOf=(lane:Lane)=>lane.secondMate||lane.name;
const cardOf=(lane:Lane,ask:Ask):AskCard=>({lane,ask,id:askInstance(lane.id,ask.key,ask.asked)});
const asked=(card:AskCard)=>{const t=Date.parse(card.ask.asked);return t>0?t:Infinity;}; // Go's zero time is unknown: last
const oldest=(a:AskCard,b:AskCard)=>asked(a)-asked(b)||a.lane.name.localeCompare(b.lane.name);
// How much a card blocks: 1 when it names crew work waiting on the user's answer, else 0.
export const blocks=(card:AskCard)=>card.ask.waits_on_this?1:0;
// Quick answer order: the most blocking card first, then the oldest.
const blockingFirst=(a:AskCard,b:AskCard)=>blocks(b)-blocks(a)||oldest(a,b);

// What a quick-answer sitting can carry (ADR 0013). Each ask has one kind with a cost in minutes. Kinds come in a fixed
// order. A sitting stops at its item cap or minute cap, or after a failed step or a clarifying question. The numbers
// here are generic defaults; a reader's own measured numbers live in this browser's storage, never in the repo.
export type QuickKind='pick'|'plain-pick'|'action'|'picture'|'analysis';
export const QUICK_ORDER:QuickKind[]=['pick','plain-pick','action','picture','analysis'];
export const QUICK_COST:Record<QuickKind,number>={pick:1,'plain-pick':1,action:2,picture:4,analysis:6};
export const QUICK_ONE:QuickKind[]=['picture','analysis']; // at most one of each in a sitting
export type QuickLimits={items:number;minutes:number;cost:Record<QuickKind,number>};
export const QUICK_LIMITS:QuickLimits={items:6,minutes:20,cost:QUICK_COST};
// null leaves the ask out of a quick sitting: the crew can do it, it is not pre-checked, it is a design choice of three
// or more options, it needs reading an experiment design, or it is an open topic.
export function quickKind(ask:Ask):QuickKind|null{
 if(ask.crew_can_do||ask.run_unchecked||ask.needs_experiment_design||ask.form==='discussion')return null;
 if(ask.form==='step')return 'action';
 if((ask.choices?.length??0)>=3)return null;
 if(ask.effort!=='quick')return 'analysis';
 if(ask.diagram||ask.pictures?.length||ask.media?.length)return 'picture';
 return ask.pick===undefined?'plain-pick':'pick';
}
const quickRank=(card:AskCard)=>QUICK_ORDER.indexOf(quickKind(card.ask)??'analysis');
const quickOrder=(a:AskCard,b:AskCard)=>quickRank(a)-quickRank(b)||blockingFirst(a,b);
// The cards a quick sitting offers: ordered, at most one picture and one analysis, then cut at the item and minute caps.
export function quickSitting(cards:readonly AskCard[],limits:QuickLimits=QUICK_LIMITS,answers:Readonly<Record<string,SittingAnswer>>={},sitting?:ReadonlySet<string>):AskCard[]{
 const kindOf=(card:AskCard)=>quickKind(card.ask)??'analysis';
 const ordered=cards.filter(card=>answers[card.id]||quickKind(card.ask)!==null).toSorted(quickOrder);
 const kept=new Set<AskCard>(),seen=new Set<QuickKind>();
 let minutes=0,count=0;
 const take=(card:AskCard)=>{
  const kind=kindOf(card);
  kept.add(card);
  if(!answers[card.id]||!sitting||sitting.has(card.id)){seen.add(kind);minutes+=limits.cost[kind];count++;}
 };
 ordered.filter(card=>answers[card.id]).forEach(take);
 for(const card of ordered){
  const kind=kindOf(card);
  if(kept.has(card)||count>=limits.items||minutes+limits.cost[kind]>limits.minutes||(QUICK_ONE.includes(kind)&&seen.has(kind)))continue;
  take(card);
 }
 return ordered.filter(card=>kept.has(card));
}
// After a failed step (can't do it) or a clarifying question (a grill request), stop offering more.
export const quickStop=(answered:readonly SittingAnswer[])=>answered.some(a=>a.kind==='cannot'||a.kind==='grill');
export const quickMinutes=(cards:readonly AskCard[],limits:QuickLimits)=>cards.reduce((n,c)=>n+limits.cost[quickKind(c.ask)??'analysis'],0);
export const sittingAnswers=(cards:readonly AskCard[],answers:Readonly<Record<string,SittingAnswer>>,sitting?:ReadonlySet<string>)=>cards.filter(card=>answers[card.id]&&(!sitting||sitting.has(card.id)));
export function quickDone(deck:Deck,answers:Readonly<Record<string,SittingAnswer>>,handSize?:number,limits:QuickLimits=QUICK_LIMITS,sitting?:ReadonlySet<string>){
 const answered=sittingAnswers(deck.cards,answers,sitting);
 return quickStop(answered.map(c=>answers[c.id]))||quickMinutes(answered,limits)>=limits.minutes||answered.length>=(handSize||limits.items);
}
// Energy: a check-in label is a guess. A later correction wins; failing that, what the user did wins over the label:
// answering a heavier card than the label allows lifts the sitting to the level that card needs.
export type EnergyReading={energy:Energy;at:number};
const LEVEL:Energy[]=['low','ok','high'];
export function sittingEnergy(checkIn:EnergyReading,later:readonly EnergyReading[]=[],answeredWeights:readonly Weight[]=[]):Energy{
 const fix=later.filter(r=>r.at>checkIn.at).toSorted((a,b)=>b.at-a.at)[0];
 if(fix)return fix.energy;
 const need=answeredWeights.includes('deep')?'high':answeredWeights.includes('think')?'ok':'low';
 return LEVEL[Math.max(LEVEL.indexOf(checkIn.energy),LEVEL.indexOf(need))];
}

// The answers that show what the reader can carry: a choice, an own answer or a done step.
const CARRIED:SittingAnswer['kind'][]=['choice','own','done'];
export const carries=(answer:SittingAnswer)=>CARRIED.includes(answer.kind);

// Every open card of a reading, with sent cards gone.
export const openCards=(fleet:Fleet,gone:ReadonlySet<string>=new Set())=>fleet.stationLanes.flatMap(lane=>lane.asks.map(ask=>cardOf(lane,ask))).filter(card=>!gone.has(card.id));
// One count for every lane, split by weight. Cards that cannot be answered here are not counted.
export function weightCounts(cards:readonly AskCard[],mine:Weights={}):Record<Weight,number>{
 const counts={quick:0,think:0,deep:0};
 for(const card of cards)if(card.ask.answerable)counts[judge(card,mine).weight]++;
 return counts;
}

export type Picks={room?:Room;mine?:Weights;dealt?:Weights;deferred?:Deferrals;gone?:ReadonlySet<string>;putOff?:ReadonlySet<string>;pinned?:ReadonlySet<string>;quick?:QuickLimits;answers?:Readonly<Record<string,SittingAnswer>>;sitting?:ReadonlySet<string>;stopped?:boolean};
// Where a card goes for one energy level: a deferred card waits for High's first deck, but one put off during this check-in
// waits for the next High check-in; null leaves it out. A card whose weight the user picked in this check-in stays put.
// In Glance only quick cards are dealt, the saved ones too.
function placeOf(card:AskCard,energy:Energy,{room,mine={},deferred={},putOff=new Set<string>(),pinned=new Set<string>()}:Picks){
 if(room==='glance'&&!pinned.has(card.id)&&judge(card,mine).weight!=='quick')return null;
 if(deferred[card.id])return energy==='high'&&!putOff.has(card.id)?SAVED_DECK:null;
 if(!pinned.has(card.id)&&!ENERGY[energy].weights.includes(judge(card,mine).weight))return null;
 return energy==='low'?QUICK_ANSWER:contextOf(card.lane);
}
// The order of a deck's cards: forced cards first in the saved deck, most blocking first in the quick answer,
// heaviest first at High and lightest first at OK; then the oldest.
function orderFor(deck:string,energy:Energy,{dealt={},deferred={}}:Picks){
 const points=(card:AskCard)=>POINTS[judge(card,dealt).weight];
 if(deck===SAVED_DECK)return (a:AskCard,b:AskCard)=>Number(mustWork(b,deferred))-Number(mustWork(a,deferred))||oldest(a,b);
 if(energy==='low')return quickOrder;
 const sign=energy==='high'?-1:1;
 return (a:AskCard,b:AskCard)=>sign*(points(a)-points(b))||oldest(a,b);
}
// The decks for one energy level.
export function askDecks(fleet:Fleet,energy:Energy,picks:Picks={}):Deck[]{
 const decks=dealDecks(fleet,energy,picks);
 const answered=(card:AskCard)=>!!picks.answers?.[card.id];
 return energy==='low'?decks.map(deck=>deck.name===QUICK_ANSWER?{...deck,cards:picks.stopped?deck.cards.filter(answered):quickSitting(deck.cards,picks.quick,picks.answers,picks.sitting)}:deck).filter(deck=>deck.cards.length||deck.readOnly):decks;
}
function dealDecks(fleet:Fleet,energy:Energy,picks:Picks):Deck[]{
 const byName=new Map<string,Deck>();
 const deckOf=(name:string)=>{if(!byName.has(name))byName.set(name,{name,cards:[],readOnly:0,returned:0,held:0});return byName.get(name)!;};
 for(const card of openCards(fleet,picks.gone)){
  const place=placeOf(card,energy,picks);
  if(place===null)continue;
  if(card.ask.answerable)deckOf(place).cards.push(card);else deckOf(place).readOnly++;
 }
 if(energy!=='low')for(const lane of fleet.stationLanes)if(lane.invalidAsks){const deck=deckOf(contextOf(lane));deck.returned+=lane.invalidAsks;deck.held+=lane.held||0;}
 const decks=[...byName.values()];
 for(const deck of decks)deck.cards.sort(orderFor(deck.name,energy,picks));
 return decks.sort((a,b)=>Number(b.name===SAVED_DECK)-Number(a.name===SAVED_DECK)||b.cards.length-a.cards.length||b.returned-a.returned||a.name.localeCompare(b.name));
}
// How many cards each energy level would deal.
export function energyCounts(fleet:Fleet|null,picks:Picks):Record<Energy,number>{
 const count=(energy:Energy)=>fleet?askDecks(fleet,energy,picks).reduce((n,deck)=>n+deck.cards.length,0):0;
 return {low:count('low'),ok:count('ok'),high:count('high')};
}

// The order a deck is worked in: work-through cards first, then its cards with the ones marked to think about later moved to its end.
export const deckOrder=(deck:Deck,later:ReadonlySet<string>,deferred:Deferrals)=>{
 const forced=(card:AskCard)=>mustWork(card,deferred);
 return [...deck.cards.filter(forced),...deck.cards.filter(card=>!forced(card)&&!later.has(card.id)),...deck.cards.filter(card=>!forced(card)&&later.has(card.id))].map(card=>card.id);
};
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
// A deck's sitting is full when its answers not yet sent reach the sitting's points, or the size the user set by hand.
export function sittingFull(deck:Deck,answers:Readonly<Record<string,SittingAnswer>>,mine:Weights={},handSize?:number,points=SITTING_POINTS,limits:QuickLimits=QUICK_LIMITS,sitting?:ReadonlySet<string>){
 if(deck.name===QUICK_ANSWER)return quickDone(deck,answers,handSize,limits,sitting);
 const answered=deck.cards.filter(card=>answers[card.id]);
 if(handSize)return answered.length>=handSize;
 return pointsOf(answered,mine)>=points;
}

// Kept in the browser, like the sitting size: the user's own weights, and how often each ask was deferred.
function load<T>(key:string,ok:(v:unknown)=>boolean):Record<string,T>{
 try{const all=JSON.parse(globalThis.localStorage?.getItem(key)||'{}');return Object.fromEntries(Object.entries(all&&typeof all==='object'?all:{}).filter(([,v])=>ok(v))) as Record<string,T>;}catch{return {};}
}
function store(key:string,value:object){
 try{localStorage.setItem(key,JSON.stringify(value));}catch{/* a private window keeps it for this page only */}
}
const WEIGHTS_KEY='lanes.ask-weights',DEFERRED_KEY='lanes.deferred-asks';
export const loadWeights=()=>load<Weight>(WEIGHTS_KEY,v=>v==='quick'||v==='think'||v==='deep');
export const storeWeights=(mine:Weights)=>store(WEIGHTS_KEY,mine);
export const loadDeferred=()=>load<number>(DEFERRED_KEY,v=>Number.isInteger(v)&&(v as number)>0);
export const storeDeferred=(deferred:Deferrals)=>store(DEFERRED_KEY,deferred);

// A reader's own caps and costs, kept in this browser only (never in the repo). A missing or malformed value keeps the default.
const QUICK_KEY='lanes.quick-sitting';
export function loadQuickLimits():QuickLimits{
 try{
  const v=JSON.parse(globalThis.localStorage?.getItem(QUICK_KEY)||'{}'),num=(x:unknown,d:number)=>typeof x==='number'&&x>0?x:d;
  return {items:num(v.items,QUICK_LIMITS.items),minutes:num(v.minutes,QUICK_LIMITS.minutes),cost:Object.fromEntries(QUICK_ORDER.map(k=>[k,num(v.cost?.[k],QUICK_COST[k])])) as QuickLimits['cost']};
 }catch{return QUICK_LIMITS;}
}
