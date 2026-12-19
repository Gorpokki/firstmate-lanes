import React,{useState} from 'react';
import type {Lane,Media,Report} from './stations';
import {AskDiagram} from './AskDiagram';

// Media from a lane's own folder (ADR 0009). The board serves each file; a card shows pictures as thumbnails that open full size,
// a before and after pair side by side, a video with the browser's own controls, and a page in a sandbox frame or a new tab.
const shown=(items:Media[]|undefined)=>(items||[]).filter(m=>m.url&&m.choice===undefined);
function Picture({m,i}:{m:Media;i:number}){
 return <a href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={m.caption||`Picture ${i+1}`} loading="lazy"/>{m.caption&&<span>{m.caption}</span>}</a>;
}
// One page: a chip that opens it in the card, or in a new tab. The frame may run the page's own script, and nothing else.
function Page({m}:{m:Media}){
 const [open,setOpen]=useState(false),name=m.caption||m.file.split('/').pop()||'page';
 return <div className="mpage">
  <div className="mchip"><span className="mkind">page</span><b>{name}</b>
   <button type="button" className="link" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'close':'open here'}</button>
   <a className="link" href={m.url} target="_blank" rel="noreferrer">new tab ↗</a>
  </div>
  {open&&<iframe title={name} src={m.url} sandbox="allow-scripts" loading="lazy"/>}
 </div>;
}
export function MediaList({items}:{items?:Media[]}){
 const all=shown(items),pics=all.filter(m=>m.kind==='picture'&&!m.side),before=all.find(m=>m.side==='before'),after=all.find(m=>m.side==='after');
 if(!all.length)return null;
 return <div className="media">
  {!!pics.length&&<div className="apics" aria-label="Pictures">{pics.map((m,i)=><Picture key={m.url} m={m} i={i}/>)}</div>}
  {before&&after&&<div className="mpair" aria-label="Before and after">{[before,after].map(m=><figure key={m.url}><span className="mkind">{m.side}</span>
   {m.kind==='video'?<video src={m.url} controls preload="metadata" playsInline/>:<a href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={m.caption||m.side} loading="lazy"/></a>}
   {m.caption&&<figcaption>{m.caption}</figcaption>}</figure>)}</div>}
  {all.filter(m=>m.kind==='video'&&!(before&&after&&m.side)).map(m=><figure key={m.url} className="mvideo"><video src={m.url} controls preload="metadata" playsInline/>{m.caption&&<figcaption>{m.caption}</figcaption>}</figure>)}
  {/* a side with no partner shows as a plain picture */}
  {!(before&&after)&&all.filter(m=>m.kind==='picture'&&m.side).map((m,i)=><div key={m.url} className="apics"><Picture m={m} i={i}/></div>)}
  {all.filter(m=>m.kind==='page').map(m=><Page key={m.url} m={m}/>)}
 </div>;
}
// The picture a choice carries, beside its label.
export function ChoicePicture({items,choice}:{items?:Media[];choice:number}){
 const m=(items||[]).find(item=>item.url&&item.choice===choice);
 return m?<img className="mchoice" src={m.url} alt={m.caption||`Choice ${choice+1}`} loading="lazy"/>:null;
}
// A report's body: its summary, its pictures and pages, and its diagram. A card shows it as its explainer; the reports shelf shows it under its title.
export function ReportBody({report}:{report:Report}){
 return <div className="rbody">
  <p className="adetail">{report.summary}</p>
  <MediaList items={report.media}/>
  {report.diagram&&<AskDiagram diagram={report.diagram}/>}
 </div>;
}
export const explainerOf=(lane:Lane|undefined,key:string|undefined)=>key?lane?.reports?.find(r=>r.key===key):undefined;
