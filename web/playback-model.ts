// Lane playback, with no UI: parse a recording (docs/playback-recordings.md), cut each run into pieces of run time that play
// at the normal speed or, for a long reviewer or critic wait, at the fast-forward speed, and say what the ship shows at any
// video time. Everything is a pure function of the recording, the settings and the video time v (seconds), so a frame can be
// drawn at any v.
export type Event={t:number;t_start:number;step:string;round:number;result:string;kickback:boolean;reason:string|null;tokens:number};
export type Run={run_id:string;label:string;scripted:boolean;note:string|null;started:string|null;elapsed_s:number;outcome:'succeeded'|'failed';reason:string|null;rounds:number;kickbacks:number;t_first:number;tokens:number;events:Event[]};
export type Recording={lane:{id:string;name:string;graph:string|null};runs:Run[]};

// The settings. The defaults are the three picks: a repair mark that stays on a repaired ship, normal speed 2.5x, and a 6x
// fast-forward over reviewer and critic waits of 5 real seconds or more, shown by a pill.
export type Config={
 repairMark:{on:boolean;style:'band'|'patch'}; // on: a mark appears at each kick-back and stays for the run; style: a collar round the hull, or a plate on top
 repairedEndMark:{on:boolean}; // a run that passed after a kick-back keeps its mark on its green hull
 normalSpeed:number; // times real time, for every stretch that is not a fast wait
 waitSpeedUp:{on:boolean;speed:number;minSeconds:number;steps:string[]}; // a wait of at least minSeconds before one of these steps plays at speed
 fastForwardMark:{on:boolean}; // the "FAST FORWARD" pill while a wait is compressed
};
export const DEFAULTS:Config={
 repairMark:{on:true,style:'band'},
 repairedEndMark:{on:true},
 normalSpeed:2.5,
 waitSpeedUp:{on:true,speed:6,minSeconds:5,steps:['review','critic']},
 fastForwardMark:{on:true},
};
const isObj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
// Merge an override (the page's ?cfg= JSON, or a saved choice) onto the defaults. A field of the wrong type keeps its default.
export function mergeConfig(over:unknown,base:Config=DEFAULTS):Config{
 const o=isObj(over)?over:{},pick=(k:string)=>isObj(o[k])?o[k] as Record<string,unknown>:{};
 const num=(v:unknown,d:number,min:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=min?v:d;
 const bool=(v:unknown,d:boolean)=>typeof v==='boolean'?v:d;
 const rm=pick('repairMark'),re=pick('repairedEndMark'),w=pick('waitSpeedUp'),ff=pick('fastForwardMark');
 return {
  repairMark:{on:bool(rm.on,base.repairMark.on),style:rm.style==='patch'||rm.style==='band'?rm.style:base.repairMark.style},
  repairedEndMark:{on:bool(re.on,base.repairedEndMark.on)},
  normalSpeed:num(o.normalSpeed,base.normalSpeed,.1),
  waitSpeedUp:{on:bool(w.on,base.waitSpeedUp.on),speed:num(w.speed,base.waitSpeedUp.speed,.1),minSeconds:num(w.minSeconds,base.waitSpeedUp.minSeconds,0),
   steps:Array.isArray(w.steps)&&w.steps.every(s=>typeof s==='string')?(w.steps as string[]).filter(Boolean):base.waitSpeedUp.steps},
  fastForwardMark:{on:bool(ff.on,base.fastForwardMark.on)},
 };
}

// ---- reading a recording ----
const str=(v:unknown,d:string|null=null)=>typeof v==='string'?v:d;
const nonNeg=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
function parseEvent(e:unknown,where:string):Event{
 if(!isObj(e)||!nonNeg(e.t)||typeof e.step!=='string'||typeof e.result!=='string')throw new Error(`${where}: an event needs t (seconds), step and result`);
 const t=e.t as number,tStart=nonNeg(e.t_start)?e.t_start as number:t;
 if(tStart>t)throw new Error(`${where}: t_start is after t`);
 return {t,t_start:tStart,step:e.step,round:typeof e.round==='number'?e.round:1,result:e.result,kickback:e.kickback===true,reason:str(e.reason),tokens:nonNeg(e.tokens)?e.tokens as number:0};
}
function parseRun(r:unknown,i:number):Run{
 const where=`run ${i+1}`;
 if(!isObj(r)||typeof r.label!=='string'||!Array.isArray(r.events))throw new Error(`${where}: a run needs a label and an events list`);
 if(r.outcome!=='succeeded'&&r.outcome!=='failed')throw new Error(`${where}: outcome must be "succeeded" or "failed"`);
 const events=r.events.map((e,k)=>parseEvent(e,`${where} event ${k+1}`));
 for(let k=1;k<events.length;k++)if(events[k]!.t<events[k-1]!.t)throw new Error(`${where}: events must be in time order`);
 if(!nonNeg(r.elapsed_s)||events.some(e=>e.t>(r.elapsed_s as number)))throw new Error(`${where}: elapsed_s must be at least the last event's t`);
 const t_first=nonNeg(r.t_first)?r.t_first as number:events[0]?.t_start??0;
 const kickbacks=events.filter(e=>e.kickback).length;
 return {run_id:str(r.run_id,`run-${i+1}`)!,label:r.label,scripted:r.scripted===true,note:str(r.note),started:str(r.started),elapsed_s:r.elapsed_s as number,outcome:r.outcome,
  reason:str(r.reason),rounds:typeof r.rounds==='number'?r.rounds:kickbacks+1,kickbacks,t_first,tokens:events.reduce((n,e)=>n+e.tokens,0),events};
}
// Throws an Error naming the first thing wrong. Optional fields take defaults; unknown fields are ignored.
export function parseRecording(json:unknown):Recording{
 if(!isObj(json)||!isObj(json.lane)||typeof json.lane.name!=='string')throw new Error('a recording needs lane.name');
 if(!Array.isArray(json.runs)||!json.runs.length)throw new Error('a recording needs a non-empty runs list');
 return {lane:{id:str(json.lane.id,json.lane.name)!,name:json.lane.name,graph:str(json.lane.graph)},runs:json.runs.map(parseRun)};
}

// ---- the timeline ----
// A run's body is cut into pieces of run time. A fast piece is a reviewer or critic wait; every other piece plays at normalSpeed.
export type Piece={t0:number;t1:number;speed:number;wait:string|null;v0:number;v1:number}; // v0, v1: video seconds after the body starts
export const INTRO=1.5,BEAT=.9,OUT_OK=3.5,OUT_FAIL=15,TRANS=2.8; // video seconds: before the first step, before the break, after an end, between runs
const STAGE:Record<string,number>={author:.22,scope_check:.04,checks:.14,style:.08,round_gate:.02,review:.2,critic:.16,systemic_gate:.04,acceptance_gate:.1,repair_gate:0};
export const GOOD=new Set(['pass','clean','accept','repair-ok']);
export const fastOn=(c:Config)=>c.waitSpeedUp.on&&c.waitSpeedUp.speed>c.normalSpeed;
export function piecesOf(run:Run,cfg:Config):Piece[]{
 const W=cfg.waitSpeedUp,fast=fastOn(cfg),out:Piece[]=[];
 let t=run.t_first,v=0,prev=run.t_first;
 const add=(t0:number,t1:number,wait:string|null)=>{if(t1<=t0)return;const speed=wait?W.speed:cfg.normalSpeed,dv=(t1-t0)/speed;out.push({t0,t1,speed,wait,v0:v,v1:v+dv});v+=dv;t=t1;};
 for(const e of run.events){
  if(fast&&W.steps.includes(e.step)&&e.t-prev>=W.minSeconds){add(t,prev,null);add(prev,e.t,e.step);}
  prev=e.t;
 }
 add(t,run.elapsed_s,null);
 if(!out.length)out.push({t0:run.t_first,t1:run.t_first+.001,speed:cfg.normalSpeed,wait:null,v0:0,v1:.001/cfg.normalSpeed});
 return out;
}
export type Seg={run:Run;i:number;v0:number;vb0:number;vb1:number;vo1:number;v1:number;failed:boolean;vFail:number;pieces:Piece[]};
export type Timeline={segs:Seg[];total:number;cfg:Config;prog:Float32Array[]};
const DT=.02;
export function buildTimeline(rec:Recording,cfg:Config):Timeline{
 const segs:Seg[]=[];let v=0;
 rec.runs.forEach((run,i)=>{
  const failed=run.outcome!=='succeeded',last=i===rec.runs.length-1,pieces=piecesOf(run,cfg),body=pieces[pieces.length-1]!.v1;
  const vb0=v+INTRO,vb1=vb0+body,vo1=vb1+(failed?OUT_FAIL:OUT_OK),v1=vo1+(last?0:TRANS);
  segs.push({run,i,v0:v,vb0,vb1,vo1,v1,failed,vFail:vb1+BEAT,pieces});v=v1;
 });
 const tl:Timeline={segs,total:v,cfg,prog:[]};
 // the hull follows its goal at most .5 a second (the viewer's easing), sampled once so a frame needs no history
 segs.forEach(s=>{
  const n=Math.ceil((s.v1-s.v0)/DT)+2,a=new Float32Array(n);let p=0;
  for(let k=0;k<n;k++){p+=Math.max(-DT*.5,Math.min(DT*.5,goalAt(tl,s,s.v0+k*DT)-p));a[k]=p;}
  tl.prog.push(a);
 });
 return tl;
}
export const segAt=(tl:Timeline,v:number)=>tl.segs.find(s=>v<s.v1)??tl.segs[tl.segs.length-1]!;
const pieceAt=(s:Seg,v:number)=>s.pieces.find(p=>v-s.vb0<p.v1)??s.pieces[s.pieces.length-1]!;
// run time -> video time, and back
export const vOf=(s:Seg,tau:number)=>{const P=s.pieces.find(p=>tau<p.t1)??s.pieces[s.pieces.length-1]!;return s.vb0+P.v0+(Math.max(P.t0,Math.min(P.t1,tau))-P.t0)/P.speed;};
export const tauOf=(s:Seg,v:number)=>{const P=pieceAt(s,v);return Math.max(s.run.t_first,Math.min(s.run.elapsed_s,P.t0+(Math.max(0,v-s.vb0)-P.v0)*P.speed));};
// the fast piece playing at video time v (while the body plays), or null
export const fastAt=(s:Seg,v:number)=>{if(v<s.vb0||v>=s.vb1)return null;const P=pieceAt(s,v);return P.wait?P:null;};
// the build the hull is asked to reach, by the steps that passed since the last kick-back
export function goalAt(tl:Timeline,s:Seg,v:number):number{
 if(v>=s.vb1)return s.failed?Math.min(.5,goalAt(tl,s,s.vb1-1e-6)):1; // a failed end stops the hull at half, as the viewer does
 if(v<s.vb0)return 0;
 const tau=tauOf(s,v);let sum=0,round=1;
 for(const e of s.run.events){
  if(e.t>tau)break;
  if(e.kickback){sum=0;round=e.round+1;continue;}
  if(GOOD.has(e.result))sum+=STAGE[e.step]??0;
 }
 const base=round>1?.15:0;return Math.min(1,base+(1-base)*sum);
}
export const progAt=(tl:Timeline,s:Seg,v:number)=>tl.prog[s.i]![Math.max(0,Math.min(tl.prog[s.i]!.length-1,Math.round((v-s.v0)/DT)))]!;
export const kicksOf=(s:Seg)=>s.run.events.filter(e=>e.kickback).map(e=>vOf(s,e.t));
// The repair marks a hull carries at video time v, with the age of each in video seconds. One per kick-back so far; a run that
// passed keeps them if repairedEndMark is on; a failed run keeps them on the big ship until it breaks, and a broken hull carries none.
export function marksOf(s:Seg,v:number,cfg:Config,tile=false){
 const ks=kicksOf(s),age=ks.map(k=>v-k);
 if(v<s.vb0)return {n:0,age};
 if(s.failed)return {n:!tile&&cfg.repairMark.on&&v<s.vFail?ks.filter(k=>v>=k).length:0,age};
 if(v>=s.vb1)return {n:cfg.repairedEndMark.on?ks.length:0,age};
 return {n:cfg.repairMark.on?ks.filter(k=>v>=k).length:0,age};
}
// the round a run is in at run time tau
export const roundAt=(run:Run,tau:number)=>run.events.reduce((r,e)=>e.t<=tau&&e.kickback?e.round+1:r,1);

// The settings from a page address's ?cfg= JSON. Text that is not JSON gives the defaults.
export function configFromSearch(search:string):Config{
 const raw=new URLSearchParams(search).get('cfg');
 let over:unknown={};
 if(raw){try{over=JSON.parse(raw);}catch(e){over={};}}
 return mergeConfig(over);
}
