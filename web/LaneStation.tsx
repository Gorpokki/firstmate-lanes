import React,{useEffect,useState} from 'react';
import {LastWord} from './display-text';
import {ageWords,laneWords,reportShelf,stateColors,type Lane,type Report} from './stations';
import {minutesSince} from './sitting';
import {ReportBody} from './CardMedia';
import {Holo} from './Holo';
import {Attention,Blurb,RecentActivity,blurbTarget,useRecent,type LogPage} from './LaneOverview';
import type {TriangleMesh} from './holo-renderer';

type LaneProps={lane:Lane;mesh?:TriangleMesh;shipName?:string;onBack?:()=>void;onAskLane?:(id:string)=>void};
const duration=(ms:number)=>ms<60000?`${Math.floor(ms/1000)}s`:ms<3600000?`${Math.floor(ms/60000)}m`:`${Math.floor(ms/3600000)}h`;
// one formatter for every log line: building one per line made each poll's render a long task
const stamp=new Intl.DateTimeFormat([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const when=(at:string)=>{const t=Date.parse(at);return t>0?stamp.format(t):'time unknown';};

// a status line's verb in its state colour; a plain note stays neutral
const VERB_STATE:Record<string,string>={'needs-decision':'needs you',blocked:'needs you',failed:'needs you','captain-held':'needs you','captain-hold':'needs you',working:'working',paused:'holding',done:'done',resolved:'done',published:'done',ready:'waiting'};
const logColor=(verb:string)=>stateColors[verb]??stateColors[VERB_STATE[verb]??'']??'#8F8477';
// The server gives no more lines than this in one page; "newer" steps by it.
const LOG_PAGE=100;
// The lane's status log, folded under the crew's last word, one page at a time: one bar per line in a strip (oldest at the left), then the
// lines, newest first. The newest page follows the lane; an older page stays as it was read.
function LaneLog({lane,newest}:{lane:Lane;newest:LogPage|null}){
 const [request,setRequest]=useState({before:0}); // the page ends before request.before; 0 is the newest page, which the lane's recent activity already read
 const [older,setOlder]=useState<LogPage>();
 const [failed,setFailed]=useState(false);
 const {before}=request,count=lane.historyLines??0;
 useEffect(()=>{
  if(!count||!before)return;
  const controller=new AbortController();
  fetch(`/lane-history.json?lane=${encodeURIComponent(lane.id)}&before=${before}`,{cache:'no-store',signal:controller.signal})
   .then(response=>response.ok?response.json():Promise.reject(Error(response.statusText)))
   .then(data=>{setOlder(data);setFailed(false);})
   .catch(()=>{if(!controller.signal.aborted)setFailed(true);}); // a failed read keeps the page already shown; the frame reports a board that cannot be read
  return ()=>controller.abort();
 },[lane.id,request]);
 useEffect(()=>{if(failed)setRequest(old=>({before:old.before}));},[lane]);
 const page=before?older:newest;
 if(!count)return <p className="now">No status line yet.</p>;
 if(!page)return <p className="now">Reading the status log…</p>;
 const now=Date.now(),end=page.from+page.lines.length;
 const rows=page.lines.map((item,index)=>{const start=Date.parse(item.at),next=page.lines[index+1]?.at??page.until,stop=next?Date.parse(next):now;return {...item,lasted:start>0&&Number.isFinite(stop)?Math.max(0,stop-start):0};});
 return <div className="log">
  <span className="nowlab">Status log · {page.total} {page.total===1?'line':'lines'}{page.total>rows.length?` · lines ${page.from+1} to ${end}`:''}, newest first</span>
  {page.total>rows.length&&<span className="logpage">
   <button type="button" className="link" disabled={!page.from} onClick={()=>setRequest({before:page.from})}>◂ older lines</button>
   <button type="button" className="link" disabled={end>=page.total} onClick={()=>setRequest({before:end+LOG_PAGE>=page.total?0:end+LOG_PAGE})}>newer lines ▸</button>
  </span>}
  <div className="logstrip" title="the same lines as a strip, oldest at the left">{rows.map((item,i)=><i key={i} style={{background:logColor(item.state)}} title={`${when(item.at)} · ${item.state}`}/>)}</div>
  <ol>{rows.toReversed().map((item,i)=><li key={i} tabIndex={0}><span className="at" title={item.at}>{when(item.at)}</span><b style={{color:logColor(item.state)}}>{item.state}</b><span className="tx">{item.text} <small>· {duration(item.lasted)}</small></span></li>)}</ol>
 </div>;
}
// The lane's reports shelf: finished-work reports and explainers, each kept here until it is marked read. Read ones stay
// under their own tab. The mark goes to the board's own state, so every screen that reads the board sees it.
function ReportsShelf({lane}:{lane:Lane}){
 const [marked,setMarked]=useState<ReadonlySet<string>>(new Set()),[tab,setTab]=useState<'unread'|'read'>('unread'),[error,setError]=useState('');
 const {unread,read}=reportShelf(lane,marked),[open,setOpen]=useState(unread.length>0);
 if(!unread.length&&!read.length)return null;
 const list=tab==='unread'?unread:read;
 const markRead=async(report:Report)=>{
  setError('');
  try{
   const response=await fetch('/reports/read',{method:'POST',headers:{'Content-Type':'application/json','X-Fleet-Action':'read'},body:JSON.stringify({lane:lane.id,key:report.key,at:report.at})});
   if(!response.ok)throw Error((await response.text()).trim()||response.statusText);
   setMarked(old=>new Set([...old,`${lane.id}|${report.key}|${report.at}`]));
  }catch(e){setError(e instanceof Error?e.message:'Could not mark the report read.');}
 };
 return <details className="fold reports" open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>reports · {unread.length} unread</summary>
  <div className="rtabs" role="tablist" aria-label="Reports">{(['unread','read'] as const).map(name=><button key={name} type="button" role="tab" aria-selected={tab===name} className={tab===name?'on':''} onClick={()=>setTab(name)}>{name} {(name==='unread'?unread:read).length}</button>)}</div>
  {error&&<p role="alert" className="now">{error}</p>}
  {!list.length&&<p className="now">{tab==='unread'?'Every report is read.':'No report is marked read yet.'}</p>}
  {list.map(report=><article key={report.key} className="report" aria-label={report.title}>
   <header><b>{report.title}</b><span className="ra">{ageWords(Math.max(0,minutesSince(report.at)))} ago</span>{tab==='unread'&&<button type="button" className="link" onClick={()=>markRead(report)}>mark read ✓</button>}</header>
   <ReportBody report={report}/>
  </article>)}
 </details>;
}
/** One lane: its ship, large and alone on the left; beside it the lane's recent activity and one blurb for what is open, then its last word and status log, folded. Asks are answered on the Ask station only. */
export function LaneStation({lane,mesh,shipName,onBack,onAskLane}:LaneProps){
 const [issues,setIssues]=useState(false),[logOpen,setLogOpen]=useState(false),{recent,failed}=useRecent(lane);
 // esc goes back only when no box of the board is open (the board closes its own); from the open-issues view it first goes back to the lane
 useEffect(()=>{
  const key=(event:KeyboardEvent)=>{
   if(event.key!=='Escape'||event.metaKey||event.ctrlKey||event.altKey||(event.target instanceof HTMLElement&&event.target.closest('input,textarea,select'))||document.querySelector('.frame .pop'))return;
   if(issues){event.preventDefault();setIssues(false);}else if(onBack){event.preventDefault();onBack();}
  };
  window.addEventListener('keydown',key,true);return()=>window.removeEventListener('keydown',key,true);
 },[issues,onBack]);
 const open=()=>{if(blurbTarget(lane)==='ask')onAskLane?.(lane.id);else setIssues(true);};
 const openLog=()=>{setLogOpen(true);setTimeout(()=>document.querySelector('.lane details.statuslog')?.scrollIntoView({block:'center'}),0);};
 return <div className="lane" aria-label={`Lane ${lane.name}`}>
  <div className="holo">
   <Holo mesh={mesh} state={lane.state} sourceState={lane.sourceState} name={shipName||'No admitted ship'} turnKeys/>
  </div>
  <div className="side">
   {onBack&&<div><button type="button" className="link" onClick={onBack}>‹ back<kbd>esc</kbd></button></div>}
   <h2>{lane.name}</h2>
   {lane.title&&<p className="now">{lane.title}</p>}
   <div className="state"><i style={{background:stateColors[lane.state]}}/><b>{lane.state}</b><span>{laneWords(lane)}</span></div>
   {issues?<Attention lane={lane} back={()=>setIssues(false)} askHere={()=>onAskLane?.(lane.id)}/>:<React.Fragment>
    <RecentActivity recent={recent} failed={failed} openLog={openLog}/>
    <Blurb lane={lane} onOpen={open}/>
   </React.Fragment>}
   <ReportsShelf key={lane.id} lane={lane}/>
   {lane.now&&<details className="fold"><summary>crew's last word</summary><LastWord text={lane.now} className="now"/></details>}
   <details className="fold statuslog" open={logOpen} onToggle={e=>setLogOpen(e.currentTarget.open)}><summary>status log</summary><LaneLog lane={lane} newest={recent}/></details>
  </div>
 </div>;
}
