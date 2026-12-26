import type {Diagram} from './ask-diagram';
import {shownText} from './display-text';
export type Decision={key:string;at:string;text:string;hold?:boolean};
export type Link={id:string;title:string;url:string};
export type Media={file:string;kind:'picture'|'video'|'page';caption?:string;choice?:number;side?:'before'|'after';url?:string};
export type Report={key:string;title:string;summary:string;at:string;media?:Media[];diagram?:Diagram;read:boolean};
export const reportShelf=(lane:Lane,markedHere:ReadonlySet<string>=new Set())=>{
 const read=(r:Report)=>r.read||markedHere.has(`${lane.id}|${r.key}|${r.at}`);
 return (lane.reports||[]).toSorted((a,b)=>(knownTime(b.at)||0)-(knownTime(a.at)||0)).filter(r=>!read(r));
};
export type Ask={key:string;form:string;question?:string;topic?:string;step?:string;how?:string;must_decide?:string[];reason:string;choices?:{label:string;effect:string}[];pick?:number;pick_reason?:string;no_pick_reason?:string;effort:string;detail?:string;tickets?:Link[];pull_requests?:Link[];grill_pages?:Link[];waits_on_this?:string;crew_can_do?:boolean;run_unchecked?:boolean;needs_experiment_design?:boolean;diagram?:Diagram;pictures?:{url:string;caption?:string}[];media?:Media[];explainer?:string;asked:string;answerable:boolean};
export type Lane={id:string;name:string;title?:string;kind?:string;home:string;secondMate:string;state:string;sourceState?:string;shipping?:boolean;shipState?:string;bead?:string;now:string;updatedAt?:string;start?:string;ticket?:Link;invalidAsks?:number;decisions?:Decision[];returnedSince?:string;heldSince?:string;held?:number;holdNote?:string;historyLines?:number;messageable?:boolean;asks:Ask[];reports?:Report[]};
export type Fleet={beadsError?:string;paceError?:string;updatedAt:string;stationLanes:Lane[];hiddenAsks:number;hiddenDecisions:number;autonomyShare:number;changedLanes:string[];lastLookAt?:string;pace?:Pace};
export type Pace={new:number;closed:number;oldestAsked?:string};
export const paceWords=(p:Pace,now=Date.now())=>`this week: ${p.new} new, ${p.closed} closed · oldest open: ${p.oldestAsked?ageWords(minutesSince(p.oldestAsked,now)):'none'}`;
export function changedBoxLines(f:Fleet,fmt:(iso:string)=>string=iso=>new Date(iso).toLocaleString()):{look:string;none?:string}{
 if(!f.lastLookAt)return{look:'No last look saved yet'};
 return{look:`Last look: ${fmt(f.lastLookAt)}`,none:f.changedLanes.length?undefined:'No lane changed since your last look.'};
}
export const states=['needs you','waiting','working','done','holding'];
export type Station='ask'|'list'|'fleet'|'lane';
export const stateColors:Record<string,string>={'needs you':'#E5484D',waiting:'#F5C842',working:'#6FA3FF',done:'#3DBE5A',holding:'#8C8C8C'};
export const NO_MATE='no second mate';
export const mateOf=(lane:Lane)=>lane.secondMate||NO_MATE;
export type ListRow={lane:Lane;ask?:Ask;age:number};
export const knownTime=(iso:string|undefined)=>{const t=Date.parse(iso||'');return t>0?t:NaN;};
const oldestFirst=(a:Ask,b:Ask)=>(knownTime(a.asked)||Infinity)-(knownTime(b.asked)||Infinity);
const waitTimes=(lane:Lane):(string|undefined)[]=>lane.asks.length?lane.asks.map(a=>a.asked):[lane.returnedSince??lane.heldSince??(lane.state==='needs you'?lane.updatedAt:undefined)];
const knownWait=(lane:Lane)=>Math.min(...waitTimes(lane).map(knownTime).filter(Number.isFinite));
export const openWords=(n:number,held=0)=>[n-held>0&&plural(n-held,'open status-line decision'),held>0&&plural(held,'open hold')].filter(Boolean).join(' and ');
export const returnedWords=(n:number,held=0)=>{
 const parts:string[]=[];
 if(n-held>0)parts.push(`${plural(n-held,'open status-line decision')} held by the crew`);
 if(held>0)parts.push(`${plural(held,'open hold')} ${held===1?'waits':'wait'} on you`);
 return `${parts.join(' and ')}.`;
};
export const allHeld=(lane:Lane)=>!!lane.held&&lane.held===lane.invalidAsks;
export const returnedOnly=(lane:Lane)=>lane.asks.length===0&&(lane.returnedSince!==undefined||lane.heldSince!==undefined);
export function listTimeWords({lane,ask,age}:ListRow) {
 const subject=ask?'Ask':returnedOnly(lane)?allHeld(lane)?'Hold':'Decision':undefined;
 if(!Number.isFinite(age))return `${subject??'Update'} time unknown`;
 const words=ageWords(age);
 return subject?`${subject} age: ${words}`:`Updated ${words} ago`;
}
export const listPreview=({lane,ask}:ListRow)=>{
 if(ask)return ask.question||ask.step||ask.topic||ask.key;
 if(returnedOnly(lane))return allHeld(lane)&&lane.holdNote?`Held: ${lane.holdNote}`:openWords(lane.invalidAsks??0,lane.held);
 const t=shownText(lane.now);
 return /^blocked\b/i.test(t)?t:`Blocked: ${t||'the crew cannot clear it'}`;
};
export function listRows(fleet:Fleet,hidden:ReadonlySet<string>=new Set(),now=Date.now()) {
 const byMate=new Map<string,ListRow[]>();
 for(const lane of fleetOrder(fleet).filter(l=>l.state==='needs you')){
  const ask=lane.asks.toSorted(oldestFirst)[0],since=knownWait(lane),rows=byMate.get(mateOf(lane))??[];
  rows.push({lane,ask,age:Number.isFinite(since)?Math.max(0,(now-since)/60000):NaN});byMate.set(mateOf(lane),rows);
 }
 for(const rows of byMate.values())rows.sort((a,b)=>+returnedOnly(a.lane)-+returnedOnly(b.lane));
 const groups=[...byMate].toSorted((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0]));
 return {groups:groups.filter(([m])=>!hidden.has(m)),mates:groups.map(([m,rows]):[string,number]=>[m,rows.length])};
}
export const tickable=(l:Lane)=>l.state==='needs you'&&l.asks.some(a=>a.answerable);
export const hiddenTicked=(fleet:Fleet,ticked:ReadonlySet<string>,hidden:ReadonlySet<string>)=>fleet.stationLanes.filter(l=>ticked.has(l.id)&&tickable(l)&&hidden.has(mateOf(l))).length;
export const keepNeedingTicks=(fleet:Fleet,ticked:ReadonlySet<string>)=>new Set([...ticked].filter(id=>fleet.stationLanes.some(l=>l.id===id&&tickable(l))));
export const askScopeIds=(ticked:ReadonlySet<string>,lane?:string):ReadonlySet<string>=>lane?new Set([lane]):ticked;
type Focused={tagName?:string;type?:string;isContentEditable?:boolean}|null;
export function keepsKey(el:Focused,key:string){
 const tag=el?.tagName,presses=tag==='BUTTON'||tag==='A'||tag==='SUMMARY';
 if(el?.isContentEditable||tag==='TEXTAREA'||tag==='SELECT'||(tag==='INPUT'&&el?.type!=='checkbox'))return true;
 return key==='Space'?presses||tag==='INPUT':key==='Enter'&&presses;
}
export const AGE_DAYS=7,OVERDUE_DAYS=5.5;
export const overdue=(minutes:number)=>minutes>=OVERDUE_DAYS*1440;
export const ageDays=(minutes:number)=>Number.isFinite(minutes)?Math.max(1,Math.min(AGE_DAYS,Math.round(minutes/1440))):0;
export function hiddenWords(asks=0,decisions=0){
 const parts=[asks&&plural(asks,'ask'),decisions&&plural(decisions,'status-line decision')].filter(Boolean);
 return parts.length?`${parts.join(' and ')} older than 7 days hidden`:'';
}
export const ageTone=(minutes:number)=>minutes<1440?'#7E7468':minutes<3*1440?'#A8906E':overdue(minutes)?'#E6CDA2':'#BF9862';
export const ageWords=(minutes:number)=>!Number.isFinite(minutes)?'unknown':minutes<60?`${Math.max(1,Math.round(minutes))} min`:minutes<1440?`${Math.round(minutes/60)} h`:Math.round(minutes/1440)===1?'1 day':`${Math.round(minutes/1440)} days`;
const plural=(n:number,word:string)=>`${n} ${word}${n===1?'':'s'}`;
const elapsed=(minutes:number)=>minutes<60?plural(Math.round(minutes),'minute'):minutes<1440?plural(Math.round(minutes/60),'hour'):plural(Math.round(minutes/1440),'day');
const minutesSince=(iso:string|undefined,now:number)=>Math.max(0,(now-Date.parse(iso||''))/60000);
export const OLD_MINUTES=10;
export const isOld=(updated:string,now=Date.now())=>minutesSince(updated,now)>=OLD_MINUTES;
export function freshness(updated:string,now=Date.now()) {
 const minutes=minutesSince(updated,now);
 return minutes<1?'Live':minutes<OLD_MINUTES?`Updated ${Math.floor(minutes)} min ago`:`Saved ${elapsed(minutes)} ago`;
}
export const fleetOrder=(fleet:Fleet)=>fleet.stationLanes.toSorted((a,b)=>states.indexOf(a.state)-states.indexOf(b.state)||knownWait(a)-knownWait(b)||a.name.localeCompare(b.name));
export const stateChanges=(was:Record<string,string>|null,fleet:Fleet)=>was?fleet.stationLanes.filter(l=>l.id in was&&was[l.id]!==l.state).map(l=>l.id):[];
export type SummaryPart={k:string;go?:Station|'changed';t:[string,'need'|'n'|''][]};
function needPart(lanes:number,asks:number):SummaryPart {
 const tail:[string,''] =[lanes===1?' lane needs you':' lanes need you',''];
 if(!lanes)return {k:'need',t:[['nothing needs you','need']]};
 return {k:'need',go:'list',t:asks?[[String(asks),'need'],[asks===1?' ask in ':' asks in ',''],[String(lanes),'need'],tail]:[[String(lanes),'need'],tail]};
}
export const shippingLanes=(fleet:Fleet)=>fleet.stationLanes.filter(lane=>lane.shipping);
export function boardSummary(fleet:Fleet):SummaryPart[][] {
 const count=(state:string)=>fleet.stationLanes.filter(l=>l.state===state).length,needing=fleet.stationLanes.filter(l=>l.state==='needs you');
 const groups:[string,string][]=[['waiting',' waiting, not on you'],['holding',' holding']];
 const row:SummaryPart[]=[needPart(needing.length,needing.reduce((n,l)=>n+l.asks.length,0))];
 if(needing.length)row.push({k:'rest',t:[['nothing else needs you','']]});
 const working=shippingLanes(fleet).filter(l=>l.shipState==='working').length;
 row.push({k:'working',go:'fleet',t:[[String(working),'n'],[working===1?' ship working':' ships working','']]});
 for(const [state,words] of groups)if(count(state))row.push({k:state,go:'fleet',t:[[String(count(state)),'n'],[words,'']]});
 const changed=fleet.changedLanes?.length||0,since:SummaryPart[]=[];
 if(changed)since.push({k:'changed',go:'changed',t:[[`${plural(changed,'lane')} changed since your last look`,'']]});
 since.push({k:'auto',t:[[`${Math.round(fleet.autonomyShare*100)}% ran without you`,'']]});
 const old=hiddenWords(fleet.hiddenAsks,fleet.hiddenDecisions);
 if(old)since.push({k:'old',t:[[old,'']]});
 return [row,since];
}
export const FIND_LIMIT=6;
export function findLanes(fleet:Fleet,query:string) {
 const words=query.toLowerCase().split(/\s+/).filter(Boolean);
 const all=words.length?fleetOrder(fleet).filter(l=>{const text=`${l.name} ${l.title??''}`.toLowerCase();return words.every(w=>text.includes(w));}):[];
 return {rows:all.slice(0,FIND_LIMIT),n:all.length};
}
export const findFoot=(query:string,shown:number,n:number)=>!query.trim()?'esc closes':!n?'No lane has this name.':`${n>shown?`${shown} of ${n} lanes · type more to narrow · `:''}↑ ↓ choose · enter opens the lane · esc closes`;
export const laneWords=(lane:Lane,now=Date.now())=>`${lane.asks.length?`${plural(lane.asks.length,'ask')} · `:''}last word ${Date.parse(lane.updatedAt||'')>0?`${elapsed(minutesSince(lane.updatedAt,now))} ago`:'time unknown'}`;
