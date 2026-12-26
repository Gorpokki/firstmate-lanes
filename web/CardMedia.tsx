import React,{useState} from 'react';
import type {Lane,Media,Report} from './stations';
import {AskDiagram} from './AskDiagram';

const shown=(items:Media[]|undefined)=>(items||[]).filter(m=>m.url&&m.choice===undefined);
function Picture({m,i}:{m:Media;i:number}){
 return <a href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={m.caption||`Picture ${i+1}`} loading="lazy"/>{m.caption&&<span>{m.caption}</span>}</a>;
}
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
 const all=shown(items),before=all.find(m=>m.side==='before'),after=all.find(m=>m.side==='after'),pair=before&&after?[before,after]:[],
  pics=all.filter(m=>m.kind==='picture'&&!pair.includes(m)),videos=all.filter(m=>m.kind==='video'&&!pair.includes(m));
 if(!all.length)return null;
 return <div className="media">
  {!!pics.length&&<div className="apics" aria-label="Pictures">{pics.map((m,i)=><Picture key={m.url} m={m} i={i}/>)}</div>}
  {!!pair.length&&<div className="mpair" aria-label="Before and after">{pair.map(m=><figure key={m.url}><span className="mkind">{m.side}</span>
   {m.kind==='video'?<video src={m.url} controls preload="metadata" playsInline/>:<a href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={m.caption||m.side} loading="lazy"/></a>}
   {m.caption&&<figcaption>{m.caption}</figcaption>}</figure>)}</div>}
  {videos.map(m=><figure key={m.url} className="mvideo"><video src={m.url} controls preload="metadata" playsInline/>{m.caption&&<figcaption>{m.caption}</figcaption>}</figure>)}
  {all.filter(m=>m.kind==='page').map(m=><Page key={m.url} m={m}/>)}
 </div>;
}
export function ChoicePicture({items,choice}:{items?:Media[];choice:number}){
 const m=(items||[]).find(item=>item.url&&item.choice===choice);
 return m?<img className="mchoice" src={m.url} alt={m.caption||`Choice ${choice+1}`} loading="lazy"/>:null;
}
export function ReportBody({report}:{report:Report}){
 return <div className="rbody">
  <p className="adetail">{report.summary}</p>
  <MediaList items={report.media}/>
  {report.diagram&&<AskDiagram diagram={report.diagram}/>}
 </div>;
}
export const explainerOf=(lane:Lane|undefined,key:string|undefined)=>key?lane?.reports?.find(r=>r.key===key):undefined;
