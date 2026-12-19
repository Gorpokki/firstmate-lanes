import type {Ask,Fleet} from './stations';

export type SittingAnswer={lane:string;key:string;kind:'choice'|'own'|'skip'|'grill'|'done'|'cannot';choice?:number;text?:string;note?:string;asked:string};
export type DeliveryResult={lane:string;key:string;accepted:boolean;reason:string};
export type SittingItem={lane:Fleet['stationLanes'][number];ask:Ask;ref:string;round:number};
export type ReviewRow={lane:string;key:string;question:string;answer:string};

const refFor=(lane:string,key:string)=>`${lane}\0${key}`;
const effortRank=(ask:Ask)=>ask.effort==='quick'?0:1;
const askedAt=(ask:Ask)=>{const time=Date.parse(ask.asked);return Number.isFinite(time)?time:0;};

export const readOnlyReason=(lane:Fleet['stationLanes'][number],ask:Ask)=>ask.answerable?'':lane.home==='local'&&!lane.secondMate?'Local drop-in lanes have no owning home, so this ask cannot be answered here.':'This ask has no verifiable task ID, so it cannot be answered here.';

// How many asks one sitting shows: one number for a sitting of one lane, one for a mixed sitting. Kept in the browser
// like the ship view; four each unless the reader picked other numbers.
export type SittingSize={lane:number;mixed:number};
export const SITTING_SIZES=[1,2,3,4,5,6,7,8];
const SIZE_KEY='lanes.sitting-size',sizeListeners=new Set<()=>void>();
const sizeOr4=(n:unknown)=>SITTING_SIZES.includes(n as number)?n as number:4;
let size:SittingSize=(()=>{const saved=(()=>{try{return JSON.parse(globalThis.localStorage?.getItem(SIZE_KEY)||'{}');}catch{return {};}})();return {lane:sizeOr4(saved.lane),mixed:sizeOr4(saved.mixed)};})();
export const sittingSize=()=>size;
// The size the reader set by hand, or undefined while they kept the default.
export const handSetSittingSize=():SittingSize|undefined=>{try{return globalThis.localStorage?.getItem(SIZE_KEY)?size:undefined;}catch{return undefined;}};
export const onSittingSize=(listener:()=>void)=>{sizeListeners.add(listener);return()=>{sizeListeners.delete(listener);};};
export function setSittingSize(next:Partial<SittingSize>){
 size={lane:sizeOr4(next.lane??size.lane),mixed:sizeOr4(next.mixed??size.mixed)};
 try{localStorage.setItem(SIZE_KEY,JSON.stringify(size));}catch{/* a private window keeps the size for this page only */}
 sizeListeners.forEach(listener=>listener());
}
const DEFAULT_SITTING_SIZE:SittingSize={lane:4,mixed:4};

// The one-lane number applies when every candidate ask comes from one lane, the mixed number otherwise.
export function buildSitting(fleet:Fleet,selectedLaneIds?:string[],deferred:ReadonlySet<string>=new Set(),sizes:SittingSize=DEFAULT_SITTING_SIZE):SittingItem[]{
 const selected=selectedLaneIds?new Set(selectedLaneIds):undefined;
 const items:SittingItem[]=fleet.stationLanes.filter(lane=>!selected||selected.has(lane.id)).flatMap(lane=>lane.asks.filter(ask=>ask.answerable&&!deferred.has(refFor(lane.id,ask.key))).toSorted((a,b)=>effortRank(a)-effortRank(b)||askedAt(a)-askedAt(b)).map((ask,round)=>({lane,ask,ref:refFor(lane.id,ask.key),round})));
 const limit=new Set(items.map(item=>item.lane.id)).size===1?sizes.lane:sizes.mixed;
 return items.toSorted((a,b)=>effortRank(a.ask)-effortRank(b.ask)||Number(!a.lane.secondMate)-Number(!b.lane.secondMate)||a.lane.secondMate.localeCompare(b.lane.secondMate)||a.round-b.round||askedAt(a.ask)-askedAt(b.ask)||a.lane.name.localeCompare(b.lane.name)||a.lane.id.localeCompare(b.lane.id)||a.ask.key.localeCompare(b.ask.key)).slice(0,limit);
}

// A choice can carry the user's note for the crew; an own answer and a can't-do-it carry the user's words. An empty note sends nothing.
export function answerFor(item:SittingItem,kind:SittingAnswer['kind'],choice?:number,text?:string):SittingAnswer{
 const words=text?.trim();
 return {lane:item.lane.id,key:item.ask.key,kind,asked:item.ask.asked,...(kind==='choice'&&choice!==undefined?{choice}:{}),...((kind==='own'||kind==='cannot')&&text!==undefined?{text}:{}),...(kind==='choice'&&words?{note:words}:{})};
}

// The next sitting leaves out deferred and sent asks, even while the fleet read still shows them; once nothing else waits, the deferred asks come back.
export function upcomingSitting(fleet:Fleet,selectedLaneIds:string[]|undefined,waiting:ReadonlySet<string>,sent:ReadonlySet<string>,quick:boolean,sizes:SittingSize=DEFAULT_SITTING_SIZE):SittingItem[]{
 const open:Fleet={...fleet,stationLanes:fleet.stationLanes.map(lane=>({...lane,asks:lane.asks.filter(ask=>!sent.has(askInstance(lane.id,ask.key,ask.asked))&&(!quick||ask.effort==='quick'))}))};
 const next=buildSitting(open,selectedLaneIds,waiting,sizes);
 if(quick||next.length)return next;
 return buildSitting(open,selectedLaneIds,undefined,sizes);
}

// One batch: send only once every ask still in the sitting has a choice, own answer, skip or grill. Deferred asks have left the sitting.
const unansweredCount=(items:readonly SittingItem[],answers:Readonly<Record<string,SittingAnswer>>)=>items.filter(item=>!answers[item.ref]).length;
export const batchReady=(items:readonly SittingItem[],answers:Readonly<Record<string,SittingAnswer>>)=>items.length>0&&unansweredCount(items,answers)===0;
export const askInstance=(lane:string,key:string,asked:string)=>`${lane}\0${key}\0${asked}`;
export const acceptedAsks=(results:readonly DeliveryResult[],answers:readonly SittingAnswer[])=>answers.filter(answer=>results.some(result=>result.accepted&&result.lane===answer.lane&&result.key===answer.key)).map(answer=>askInstance(answer.lane,answer.key,answer.asked));

export function undoAnswer(answers:Record<string,SittingAnswer>,ref:string):Record<string,SittingAnswer>{
 const next={...answers};
 delete next[ref];
 return next;
}
export function reviewAnswers(fleet:Fleet,answers:SittingAnswer[]):ReviewRow[]{
 return answers.flatMap(answer=>{
  const lane=fleet.stationLanes.find(item=>item.id===answer.lane),ask=lane?.asks.find(item=>item.key===answer.key);
  if(!lane||!ask)return [];
  const question=ask.question||ask.step||ask.topic||ask.key;
  const response=answer.kind==='choice'?ask.choices?.[answer.choice??-1]?.label||`Choice ${answer.choice}`:answer.kind==='own'?answer.text||'Own answer':answer.kind==='done'?'Done':answer.kind==='cannot'?`Can't do it: ${answer.text||''}`:answer.kind==='skip'?'Crew decides':'Grill requested';
  return [{lane:lane.name,key:ask.key,question,answer:response}];
 });
}

// The lanes whose every ask has an answer in this sitting: their fleet strip mark is hollow.
export const answeredLanes=(fleet:Fleet,answers:Readonly<Record<string,SittingAnswer>>)=>fleet.stationLanes.filter(lane=>lane.asks.length>0&&lane.asks.every(ask=>answers[refFor(lane.id,ask.key)])).map(lane=>lane.id);

export const minutesSince=(iso:string,now=Date.now())=>{const time=Date.parse(iso);return Number.isFinite(time)&&time>0?Math.max(0,(now-time)/60000):Number.NaN;};

// The card on screen: the one reached by back, next or the list, else the first card still without an answer.
export const shownItem=(sit:readonly SittingItem[],answers:Readonly<Record<string,SittingAnswer>>,view:string|null)=>(view?sit.find(item=>item.ref===view):undefined)??sit.find(item=>!answers[item.ref]);
// The card before or after the shown one. With no card shown (every card answered), back opens the last card.
export const neighbour=(sit:readonly SittingItem[],shown:SittingItem|undefined,step:-1|1)=>{const at=shown?sit.indexOf(shown):sit.length;return at+step>=0?sit[at+step]:undefined;};
