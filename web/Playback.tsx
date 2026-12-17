import React,{useEffect,useMemo,useRef,useState} from 'react';
import {loadRecordings} from './playback-load';
import type {Loaded} from './playback-load';
import {DEFAULTS,GOOD,buildTimeline,fastAt,fastOn,marksOf,placeAfterChange,progAt,roundAt,segAt,tauOf,vOf} from './playback-model';
import type {Config,Event,Timeline} from './playback-model';
import {CAR0,SPIN,drawShip,makeBlast,makeShip,mixHex} from './playback-ship';
import type {Ship} from './playback-ship';
import {usePageHidden} from './page-visibility';
import type {Blast} from './scenes';
import {fieldKey,spaceToggles} from './Holo';

// the board serves /playback; the static demo page says so with a meta tag
const staticDemo=()=>!!document.querySelector('meta[name="fmlanes-page"][content="playback"]');
export const onPlaybackPage=()=>location.pathname==='/playback'||staticDemo();

// ---- words ----
const fmt=(t:number)=>`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
const STEP:Record<string,string>={author:'coder writes',scope_check:'scope check',checks:'checks',style:'style',round_gate:'round gate',kickback_gate:'kick-back to coder',review:'reviewer',critic:'critic',systemic_gate:'systemic gate',acceptance_gate:'acceptance gate',repair_gate:'repair gate'};
const RUNNING:Record<string,string>={author:'coder writing…',review:'reviewer reading…',critic:'critic judging…',kickback_gate:'sending it back to the coder…'};
const step=(s:string)=>STEP[s]??s;
const chip=(e:Event)=>e.kickback?['kick-back','bad']:GOOD.has(e.result)?[e.result==='repair-ok'?'turn ok':e.result,'ok']:['findings','fail','repair'].includes(e.result)?[e.result,'bad']:[e.result,'warn'];
const COLOR={blue:'#6FA3FF',green:'#3DBE5A',red:'#E5484D'};

// ---- the settings panel: every field of Config ----
const slug=(label:string)=>label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); // stable field name from its label
function Num({label,value,min,step:st,onChange}:{label:string;value:number;min:number;step:number;onChange:(n:number)=>void}){
 const [text,setText]=useState(String(value));
 useEffect(()=>{if(Number(text)!==value)setText(String(value));},[value]);
 return <label className="pb-f">{label}<input type="number" name={slug(label)} min={min} step={st} value={text} onBlur={()=>setText(String(value))} onChange={e=>{setText(e.currentTarget.value);const n=e.currentTarget.valueAsNumber;if(Number.isFinite(n)&&n>=min)onChange(n);}}/></label>;
}
function Names({label,value,onChange}:{label:string;value:string[];onChange:(names:string[])=>void}){
 const parse=(t:string)=>t.split(',').map(s=>s.trim()).filter(Boolean);
 const [text,setText]=useState(value.join(', '));
 useEffect(()=>{if(parse(text).join()!==value.join())setText(value.join(', '));},[value]);
 return <label className="pb-f">{label}<input type="text" name={slug(label)} aria-label="Steps that count as waits" value={text} onChange={e=>{setText(e.currentTarget.value);onChange(parse(e.currentTarget.value));}}/></label>;
}
function Check({label,on,onChange}:{label:string;on:boolean;onChange:(b:boolean)=>void}){
 return <label className="pb-f"><input type="checkbox" name={slug(label)} checked={on} onChange={e=>onChange(e.currentTarget.checked)}/>{label}</label>;
}
export function Settings({cfg,set}:{cfg:Config;set:(c:Config)=>void}){
 const W=cfg.waitSpeedUp;
 return <details className="pb-settings"><summary className="lab">Settings</summary>
  <div className="pb-grid">
   <Num label="Normal speed (x)" value={cfg.normalSpeed} min={.1} step={.1} onChange={n=>set({...cfg,normalSpeed:n})}/>
   <Check label="Fast-forward long waits" on={W.on} onChange={on=>set({...cfg,waitSpeedUp:{...W,on}})}/>
   <Num label="Fast-forward speed (x)" value={W.speed} min={.1} step={.1} onChange={speed=>set({...cfg,waitSpeedUp:{...W,speed}})}/>
   <Num label="Wait counts from (real s)" value={W.minSeconds} min={0} step={1} onChange={minSeconds=>set({...cfg,waitSpeedUp:{...W,minSeconds}})}/>
   <Names label="Waits before steps" value={W.steps} onChange={steps=>set({...cfg,waitSpeedUp:{...W,steps}})}/>
   <Check label="Show the FAST FORWARD pill" on={cfg.fastForwardMark.on} onChange={on=>set({...cfg,fastForwardMark:{on}})}/>
   <Check label="Repair mark at a kick-back" on={cfg.repairMark.on} onChange={on=>set({...cfg,repairMark:{...cfg.repairMark,on}})}/>
   <label className="pb-f">Repair mark style<select name="repair-mark-style" value={cfg.repairMark.style} onChange={e=>set({...cfg,repairMark:{...cfg.repairMark,style:e.currentTarget.value as 'band'|'patch'}})}><option value="band">collar</option><option value="patch">plate</option></select></label>
   <Check label="Repaired run keeps the mark when green" on={cfg.repairedEndMark.on} onChange={on=>set({...cfg,repairedEndMark:{on}})}/>
  </div>
  <button type="button" className="btn" onClick={()=>set(DEFAULTS)}>Reset to defaults</button>
 </details>;
}

// ---- the page ----
const reducedMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
export function Playback(){
 const [data,setData]=useState<{loaded:Loaded[];errors:string[]}|null>(null),[failed,setFailed]=useState(''),[pick,setPick]=useState(0);
 const [cfg,setCfg]=useState(DEFAULTS),[v,setV]=useState(0),[playing,setPlaying]=useState(()=>!reducedMotion());
 const vRef=useRef(0),hidden=usePageHidden(),cv=useRef<HTMLCanvasElement>(null),ship=useRef<Ship|null>(null),blasts=useRef(new Map<string,Blast>());
 useEffect(()=>{loadRecordings().then(setData,e=>setFailed(String(e)));},[]);
 const cur=data?.loaded[pick],tl:Timeline|null=useMemo(()=>cur?buildTimeline(cur.rec,cfg):null,[cur,cfg]);
 const total=tl?.total??0;
 const seek=(n:number)=>{vRef.current=Math.max(0,Math.min(total,n));setV(vRef.current);};
 const changeCfg=(next:Config)=>{
  if(tl&&cur){const at=placeAfterChange(tl,buildTimeline(cur.rec,next),vRef.current);vRef.current=at;setV(at);}
  setCfg(next);
 };
 useEffect(()=>{seek(0);setPlaying(!reducedMotion());},[pick,data]); // a new lane starts from its beginning
 useEffect(()=>{
  if(!playing||hidden||!total)return;
  let last=0,raf=0;
  const tick=(now:number)=>{
   if(last)vRef.current=Math.min(total,vRef.current+(now-last)/1000);
   last=now;setV(vRef.current);
   if(vRef.current>=total)setPlaying(false);else raf=requestAnimationFrame(tick);
  };
  raf=requestAnimationFrame(tick);
  return()=>cancelAnimationFrame(raf);
 },[playing,hidden,total]);
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{
   if(spaceToggles(e)){e.preventDefault();toggle();}
   else if(fieldKey(e))return;
   else if(e.key==='ArrowRight')seek(vRef.current+5);else if(e.key==='ArrowLeft')seek(vRef.current-5);else if(e.key==='r')restart();
  };
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
 });
 const toggle=()=>{if(vRef.current>=total)seek(0);setPlaying(p=>!p);};
 const restart=()=>{seek(0);setPlaying(true);};
 const s=tl?segAt(tl,v):null;
 // the big ship
 useEffect(()=>{
  if(!tl||!s||!cv.current)return;
  ship.current??=makeShip(cv.current,900,420,8);
  const prog=progAt(tl,s,v),fail=s.failed&&v>=s.vFail,done=v>=s.vb1,hexBase=done?(s.failed?COLOR.red:COLOR.green):COLOR.blue;
  const kk=s.run.events.filter(e=>e.kickback).map(e=>vOf(s,e.t)).filter(k=>v>=k&&v<k+1.8),flash=kk.length?Math.max(0,1-(v-kk[kk.length-1]!)/1.1):0;
  const key=`${cur!.file}#${s.i}`;let b=blasts.current.get(key);if(!b){b=makeBlast(7+s.i);blasts.current.set(key,b);}
  const yaw=CAR0.yaw+SPIN*.45*((fail?s.vFail:v)-s.v0);
  drawShip(ship.current,fail?{hex:COLOR.red,prog:Math.min(.5,prog),yaw,marks:{n:0,age:[]},style:cfg.repairMark.style,blast:{b,t:v-s.vFail}}
   :{hex:mixHex(hexBase,COLOR.red,flash*.85),prog,yaw,marks:marksOf(s,v,cfg),style:cfg.repairMark.style});
 },[tl,v]);
 if(failed)return <main role="status">{failed}</main>;
 if(!data)return <main role="status">Reading recordings…</main>;
 if(!cur||!tl||!s)return <main role="status">No recordings found. {data.errors.join(' ')}</main>;
 const run=s.run,inBody=v>=s.vb0,tau=tauOf(s,v),ff=cfg.fastForwardMark.on?fastAt(s,v):null,end=v>=s.vb1;
 const kicked=run.events.filter(e=>e.kickback&&v>=vOf(s,e.t)&&v<vOf(s,e.t)+1.8).pop();
 const seen=inBody?run.events.filter(e=>e.t<=tau):[],next=run.events.find(e=>e.t>tau&&inBody&&!end);
 const status=!inBody?'ready':!end&&next?RUNNING[next.step]??`${step(next.step)} running…`:s.failed?`failed: ${run.reason??'no reason recorded'}`:'succeeded';
 const marks=marksOf(s,v,cfg);
 return <main className="pb sim-page">
  <header className="pb-top">
   {!staticDemo()&&<a className="link" href="./">‹ back to the board</a>}
   <h2>Lane playback</h2>
   <label className="pb-f">Recorded lane<select name="recorded-lane" aria-label="Recorded lane" value={pick} onChange={e=>setPick(+e.currentTarget.value)}>{data.loaded.map((l,i)=><option key={l.file} value={i}>{l.rec.lane.name}</option>)}</select></label>
  </header>
  {data.errors.map(e=><p role="status" className="pb-err" key={e}>Skipped {e}</p>)}
  <section className="pb-stage" aria-label={`Playback of ${cur.rec.lane.name}`}>
   <div className="pb-ship">
    <canvas ref={cv} className="ship" role="img" aria-label={`Ship for run ${s.i+1}: ${status}`}/>
    {ff&&<div className="pb-pill" role="status"><b>FAST FORWARD {+ff.speed.toFixed(1)}x</b> waiting for {ff.wait==='critic'?'the critic':ff.wait==='review'?'the reviewer':step(ff.wait!)}</div>}
    {kicked&&<div className="pb-banner bad" role="status"><b>KICK-BACK · round {kicked.round} sent back to the coder</b><span>{kicked.reason}</span></div>}
    {s.failed&&v>=s.vFail&&<div className="pb-banner bad" role="status"><b>FAILED END · the ship breaks</b><span>{run.reason}</span></div>}
   </div>
   <div className="pb-side">
    <p className="lab">Run {s.i+1} of {tl.segs.length}</p>
    <h3>{run.label}</h3>
    <p className="pb-dim">{run.started?`recorded ${run.started}`:'no date'}{run.scripted?' · hand-built':''} · round {roundAt(run,tau)} · run time {fmt(inBody?tau-run.t_first:0)}</p>
    <p className={`pb-status ${end?(s.failed?'bad':'ok'):''}`}>{status}</p>
    {marks.n>0&&<p className="pb-repaired" role="status">✚ repair mark{marks.n>1?`s ×${marks.n}`:''}: sent back and repaired</p>}
    {cur.steps.length>0&&<p className="pb-dim">graph steps: {cur.steps.map(step).join(' → ')}</p>}
    <ol className="pb-events" aria-label="Events of this run">{seen.slice(-9).map(e=>{const [t,k]=chip(e);return <li key={`${e.t}-${e.step}-${e.round}`}><span className="pb-t">{fmt(e.t-run.t_first)}</span><span>{step(e.step)}</span><span className="pb-r">r{e.round}</span><i className={`pb-chip ${k}`}>{t}</i></li>;})}</ol>
   </div>
  </section>
  <div className="pb-bar">
   <button type="button" className="btn" onClick={toggle}>{playing?'Pause':v>=total?'Replay':'Play'}</button>
   <button type="button" className="btn" onClick={restart}>Restart</button>
   <input type="range" name="scrub" aria-label="Scrub" min={0} max={1000} value={Math.round(total?v/total*1000:0)} aria-valuetext={`${fmt(v)} of ${fmt(total)}`} onChange={e=>seek(+e.currentTarget.value/1000*total)}/>
   <span className="pb-dim">{fmt(v)} / {fmt(total)}</span>
  </div>
  <p className="pb-dim">Runs play at {cfg.normalSpeed}x{fastOn(cfg)?`, long ${cfg.waitSpeedUp.steps.join(' and ')} waits at ${cfg.waitSpeedUp.speed}x`:''}. Space plays or pauses, ← → move 5 s, r restarts.</p>
  <ul className="pb-tiles" aria-label="Runs in this lane">{tl.segs.map(t=>{
   const played=v>=t.vb1,m=marksOf(t,v,cfg,true).n;
   return <li key={t.i}><button type="button" className={`pb-tile ${t===s?'on':''}`} onClick={()=>{seek(t.v0);}}>
    <b>{t.i+1} · {t.run.label}</b>
    <span className={played?(t.failed?'bad':'ok'):'pb-dim'}>{played?(t.failed?'FAILED':'SUCCEEDED'):t===s?'running…':'not yet played'}</span>
    {played&&<span className="pb-dim">{t.run.rounds} round{t.run.rounds===1?'':'s'} · {t.run.kickbacks} kick-back{t.run.kickbacks===1?'':'s'}{!t.failed&&t.run.kickbacks?' · repaired':''}</span>}
    {m>0&&<span className="pb-repaired">✚ repair mark</span>}
   </button></li>;})}</ul>
  <Settings cfg={cfg} set={changeCfg}/>
 </main>;
}
