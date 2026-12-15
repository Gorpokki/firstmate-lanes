import {mateOf,type Ask,type Fleet,type Lane} from './stations';

// The read-only Ask cards: every open ask in a fixed form (ADR 0003), grouped by its lane's second mate,
// the same context the Ask station and the List use. Nothing here answers, stores or sends.
export type AskCard={lane:Lane;ask:Ask};
export type AskContext={name:string;cards:AskCard[];returned:number};

// A card needs an answer form: two or more choices, or the points of a discussion.
export const hasForm=(ask:Ask)=>ask.form==='discussion'?!!ask.must_decide?.length:(ask.choices?.length??0)>=2;
const asked=(card:AskCard)=>{const t=Date.parse(card.ask.asked);return t>0?t:Infinity;}; // Go's zero time is unknown: last

export function askContexts(fleet:Fleet):AskContext[]{
 const byMate=new Map<string,AskContext>();
 const of=(lane:Lane)=>{const name=mateOf(lane);if(!byMate.has(name))byMate.set(name,{name,cards:[],returned:0});return byMate.get(name)!;};
 for(const lane of fleet.stationLanes){
  const cards=lane.asks.filter(hasForm).map(ask=>({lane,ask}));
  if(cards.length)of(lane).cards.push(...cards);
  if(lane.invalidAsks)of(lane).returned+=lane.invalidAsks;
 }
 const out=[...byMate.values()];
 for(const c of out)c.cards.sort((a,b)=>asked(a)-asked(b)||a.lane.name.localeCompare(b.lane.name));
 // Contexts with asks first, most asks first; contexts with only returned status-line decisions after them.
 return out.sort((a,b)=>b.cards.length-a.cards.length||b.returned-a.returned||a.name.localeCompare(b.name));
}
