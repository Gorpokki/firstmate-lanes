// The Lane station's overview: recent activity, then one blurb for what is open.
import React,{useEffect,useState} from 'react';
import {ageWords,knownTime,type Decision,type Lane} from './stations';
import {readOnlyReason} from './sitting';
type Line={at:string;state:string;text:string};
const plural=(n:number,word:string)=>`${n} ${word}${n===1?'':'s'}`;
const PR=/https?:\/\/\S+\/pull\/\d+/;
// what a status-log line means to a reader; the board has only the verb and the text, so the text decides
const BY_STATE:Record<string,string>={'needs-decision':'Decision opened',blocked:'Decision opened','needs you':'Decision opened','captain-hold':'Decision opened','captain-held':'Decision held',resolved:'Decision closed'};
const prKind=(t:string)=>/merged/i.test(t)?'PR merged':/opened|ready/i.test(t)?'PR opened':'PR update';
const workKind=(l:Line)=>l.state==='working'?(/start|resum/i.test(l.text)?'Worker started':'Progress'):l.state==='done'||l.state==='published'?'Worker finished':'Update';
export function kindOf(l:Line):string{
 if(BY_STATE[l.state])return BY_STATE[l.state];
 if(PR.test(l.text)||/\bPR\b/.test(l.text))return prKind(l.text);
 return /answer/i.test(l.text)?'Ask answered':workKind(l);
}
const firstSentence=(t:string)=>{const s=t.replace(/https?:\/\/\S+\/pull\/(\d+)/g,'PR #$1').replace(/https?:\/\/\S+/g,'').replace(/\s+/g,' ').trim();const m=s.match(/^.{12,140}?[.!?](\s|$)/);return m?m[0].trim():s.length>140?s.slice(0,137)+'…':s;};
const mins=(at:string)=>{const t=Date.parse(at);return t>0?(Date.now()-t)/60000:NaN;};
const age=(at:string)=>{const m=mins(at);return Number.isFinite(m)?`${ageWords(Math.max(0,m))} ago`:'time unknown';};
// One page of a lane's status log, as GET /lane-history.json gives it: oldest line first.
export type LogPage={total:number;from:number;until?:string;lines:Line[]};
export function useRecent(lane:Lane){
 const [recent,setRecent]=useState<LogPage|null>(null),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!lane.historyLines){setRecent({total:0,from:0,lines:[]});return;}
  const c=new AbortController();
  setFailed(false);
  fetch(`/lane-history.json?lane=${encodeURIComponent(lane.id)}&before=0`,{cache:'no-store',signal:c.signal})
   .then(r=>r.ok?r.json():Promise.reject(Error(r.statusText)))
   .then((d:LogPage)=>setRecent(d))
   .catch(()=>{if(!c.signal.aborted)setFailed(true);});
  return()=>c.abort();
 },[lane.id,lane.historyLines,lane.updatedAt,attempt]);
 useEffect(()=>{if(failed)setAttempt(n=>n+1);},[lane]);
 return {recent,failed};
}
export const CAP=6;
/** The newest CAP status-log lines, newest first; the page gives them oldest first. */
export const newest=(lines:Line[])=>lines.toReversed().slice(0,CAP);
export function RecentActivity({recent,failed,openLog}:{recent:LogPage|null;failed:boolean;openLog:()=>void}){
 if(failed)return <p className="now">Recent activity could not be read.</p>;
 if(!recent)return <p className="now">Reading recent activity…</p>;
 if(!recent.lines.length)return <p className="now">No activity yet.</p>;
 const items=newest(recent.lines);
 return <section className="recent" aria-label="Recent activity">
  <span className="lab">Recent activity</span>
  <ol>{items.map((l,i)=><li key={i}><span className="rk">{kindOf(l)}</span><span className="rt">{firstSentence(l.text)||l.state}</span><span className="ra">{age(l.at)}</span></li>)}</ol>
  <button type="button" className="link" onClick={openLog}>full status log, {plural(recent.total,'line')} ▸</button>
 </section>;
}
/** Decisions oldest first; one with no known time follows the dated ones. */
export const oldestFirst=(ds:Decision[])=>ds.toSorted((x,y)=>(knownTime(x.at)||Infinity)-(knownTime(y.at)||Infinity));
export const openDecisions=(lane:Lane)=>Math.max(lane.invalidAsks??0,lane.decisions?.length??0);
export const unreadAsks=(lane:Lane)=>openDecisions(lane)-(lane.decisions?.length??0);
export const holdsOf=(lane:Lane)=>(lane.decisions??[]).filter(x=>x.hold);
/** The blurb's words, or undefined when nothing is open. */
export function blurbWords(lane:Lane):string|undefined{
 const a=lane.asks.length,d=openDecisions(lane),u=unreadAsks(lane),h=holdsOf(lane).length;
 if(!a&&!d)return undefined;
 return `${[a&&plural(a,'open ask'),d-u-h&&plural(d-u-h,'open decision'),h&&plural(h,'open hold'),u&&plural(u,'unreadable ask')].filter(Boolean).join(' and ')} ${a+d===1?'needs':'need'} attention`;
}
/** Only answerable asks open: the Ask station on this lane. Any decision, or any read-only ask, opens the in-lane open-issues view. */
export const blurbTarget=(lane:Lane):'ask'|'issues'=>(openDecisions(lane)||lane.asks.some(ask=>!ask.answerable))?'issues':'ask';
/** Where the click goes, named after what `Attention` then lists: one kind of item gets its own words, several kinds get "open the list". */
export function blurbLabel(lane:Lane):string{
 if(blurbTarget(lane)==='ask')return 'answer them ▸';
 const rows=lane.decisions??[],h=holdsOf(lane).length;
 const kinds={asks:lane.asks.length>0,decisions:rows.length>h,holds:h>0,unread:unreadAsks(lane)>0};
 const open=Object.entries(kinds).filter(([,on])=>on).map(([k])=>k);
 if(open.length!==1||(kinds.asks&&lane.asks.some(k=>k.answerable)))return 'open the list ▸';
 return {asks:'see why',decisions:'see what the crew holds',holds:'see what waits on you',unread:'see what the record needs'}[open[0]]+' ▸';
}
export function Blurb({lane,onOpen}:{lane:Lane;onOpen:()=>void}){
 const words=blurbWords(lane);
 if(!words)return null;
 return <button type="button" className="blurb" onClick={onOpen}><b>{words}</b><span>{blurbLabel(lane)}</span></button>;
}
// The click-through: asks go to the Ask station; status-line decisions are listed, read-only, because the crew holds them.
export function Attention({lane,askHere,back}:{lane:Lane;askHere:()=>void;back:()=>void}){
 const a=lane.asks.length,answerable=lane.asks.some(k=>k.answerable),list=lane.decisions??[],decs=list.filter(x=>!x.hold),holds=holdsOf(lane),unread=unreadAsks(lane);
 const rows=(xs:Decision[])=><ol className="decs">{oldestFirst(xs).map(x=><li key={x.key}><code>{x.key}</code><span className="ra">{age(x.at)}</span><span className="rt">{firstSentence(x.text)}</span></li>)}</ol>;
 return <section className="attn" aria-label={`Open issues of ${lane.name}`}>
  <div><button type="button" className="link" onClick={back}>‹ back to the lane</button></div>
  {a>0&&<div className="ablock"><span className="lab">{plural(a,'open ask')} · {answerable?'yours to answer':'none can be answered here'}</span>
   <ul>{lane.asks.map(k=><li key={k.key}>{k.question||k.step||k.topic||k.key}{!k.answerable&&<span className="ra"> · {readOnlyReason(lane,k)}</span>}</li>)}</ul>
   {answerable&&<button type="button" className="link act" onClick={askHere}>answer in the Ask station ▸</button>}</div>}
  {decs.length>0&&<div className="ablock"><span className="lab">{plural(decs.length,'open decision')} · the crew holds these</span>
   <p className="now">These are free-text status-line decisions, held by the crew. The board cannot answer them.</p>
   {rows(decs)}
  </div>}
  {holds.length>0&&<div className="ablock"><span className="lab">{plural(holds.length,'open hold')} · waiting on you</span>
   <p className="now">These are backlog holds. They wait on you, and the board cannot answer them.</p>
   {rows(holds)}
  </div>}
  {unread>0&&<div className="ablock"><span className="lab">{plural(unread,'ask')} in the lane record could not be read</span><p className="now">The crew must fix them. The board cannot show or answer them.</p></div>}
 </section>;
}
