import React,{useMemo,useRef,useState} from 'react';
import {choiceMarks,layoutDiagram,legendOf,wrap,type Diagram} from './ask-diagram';
import {usePageHidden} from './page-visibility';

// The card's drawing: boxes and arrows from the ask's own diagram field (ADR 0007).
// Live plays the steps in once and runs the main path three times, then rests: CSS only, no frame loop,
// so an idle card does no work, and a hidden page pauses it. Still shows every step at once, or one step at a time.
const reducedMotion=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow=()=>typeof matchMedia==='function'&&matchMedia('(max-width: 760px)').matches;
// Colours are attributes, not classes, so a saved SVG keeps them.
const fills:Record<string,[string,string]>={start:['#2A2236','#B58FB8'],step:['#1A1520','#8F8477'],check:['#1F2A22','#9CCB8F'],risk:['#33191B','#E5484D'],end:['#2A2230','#FFCC99'],outside:['#141118','#6B6170']};
const strokes:Record<string,string>={main:'#FFCC99',branch:'#B58FB8',error:'#E5484D',back:'#8F8477'};
const fillOf=(role?:string)=>fills[role||'step']||fills.step;
const strokeOf=(role?:string)=>strokes[role||'']||'#A89C8E';

export function AskDiagram({diagram,choice}:{diagram:Diagram;choice?:number|null}){
 const [live,setLive]=useState(()=>!reducedMotion()),[run,setRun]=useState(0),[step,setStep]=useState<number|null>(null);
 const hidden=usePageHidden(),svgRef=useRef<SVGSVGElement>(null);
 const [vertical]=useState(narrow);
 const content=JSON.stringify(diagram);
 const layout=useMemo(()=>layoutDiagram(diagram,vertical&&diagram.kind==='flow'),[content,vertical]),marks=choiceMarks(diagram,choice),legend=legendOf(diagram);
 const later=(s:number)=>!live&&step!==null&&s>step;
 const flip=()=>{setLive(value=>!value);setStep(null);setRun(value=>value+1);};
 const next=()=>{setLive(false);setStep(value=>value===null?0:value+1>=layout.steps?null:value+1);};
 const save=()=>{const svg=svgRef.current;if(!svg)return;const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));const a=document.createElement('a');a.href=url;a.download=`${diagram.title||'diagram'}.svg`.replace(/[^\w. -]+/g,'-');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const label=diagram.title||(diagram.kind==='sequence'?'Sequence':'Flow');
 return <figure className={`dg${live?' live':''}${hidden?' paused':''}${marks?' marked':''}`} aria-label={`Diagram: ${label}`}>
  <style>{CSS}</style>
  <figcaption className="dg-bar"><span className="dg-t">{label}</span>
   <button className="dg-b" aria-pressed={live} onClick={flip} title="Live plays the drawing step by step; Still shows it at rest">{live?'live':'still'}</button>
   <button className="dg-b" onClick={next} title="Show the drawing one step at a time">{step===null?'step':`step ${step+1} of ${layout.steps}`} ▸</button>
   <button className="dg-b" onClick={save} title="Save the drawing as an SVG file">save svg</button>
  </figcaption>
  <svg key={run} ref={svgRef} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label={`${label}: ${diagram.nodes.map(n=>n.label).join(', ')}`} style={{maxWidth:`${layout.width}px`}} fontFamily="'Barlow Semi Condensed','Helvetica Neue',Arial,sans-serif">
   <defs><marker id="dg-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#C6B8A8"/></marker></defs>
   {layout.lifelines.map((l,i)=><line key={i} x1={l.x} y1={l.y1} x2={l.x} y2={l.y2} stroke="#4A424D" strokeDasharray="4 5"/>)}
   {layout.links.map((l,i)=>{const on=!marks||marks.links.has(i);return <g key={i} className={`dg-s${later(l.step)?' dg-later':''}${on?'':' dg-dim'}${l.role==='main'||marks?.links.has(i)?' dg-flow':''}`} style={{'--s':l.step} as React.CSSProperties}>
    <path d={l.d} fill="none" stroke={strokeOf(l.role)} strokeWidth={marks?.links.has(i)?2.6:1.6} strokeDasharray={l.role==='branch'||l.role==='back'?'6 5':undefined} markerEnd="url(#dg-arrow)"/>
   </g>;})}
   {layout.nodes.map(n=>{const [bg,edge]=fillOf(n.role),on=!marks||marks.nodes.has(n.id),lines=wrap(n.label),wrapped=n.note?wrap(n.note,24):[],note=wrapped.length>1?wrapped[0].slice(0,23)+'…':wrapped[0];
    const textTop=n.y+n.h/2-((lines.length-1)*15+(note?13:0))/2+5;
    return <g key={n.id} className={`dg-s${later(n.step)?' dg-later':''}${on?'':' dg-dim'}`} style={{'--s':n.step} as React.CSSProperties}>
     <title>{[n.label,n.note].filter(Boolean).join(' · ')}</title>
     <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={n.role==='start'||n.role==='end'?n.h/2:8} fill={bg} stroke={marks?.nodes.has(n.id)?'#FFE6CC':edge} strokeWidth={marks?.nodes.has(n.id)?2.4:1.4} strokeDasharray={n.role==='outside'?'4 4':undefined}/>
     {lines.map((line,i)=><text key={i} x={n.x+n.w/2} y={textTop+i*15} fontSize="14" textAnchor="middle" fill="#FFE6CC">{line}</text>)}
     {note&&<text x={n.x+n.w/2} y={textTop+lines.length*15-2} fontSize="11.5" textAnchor="middle" fill="#C6B8A8">{note}</text>}
    </g>;})}
   {layout.links.map((l,i)=>l.label&&<g key={`label${i}`} className={`dg-s${later(l.step)?' dg-later':''}${!marks||marks.links.has(i)?'':' dg-dim'}`} style={{'--s':l.step} as React.CSSProperties}>
    <text x={l.lx} y={l.ly} fontSize="12" textAnchor="middle" fill="#D9CDBD" stroke="#000" strokeWidth="3" paintOrder="stroke">{l.label}</text>
   </g>)}
  </svg>
  {legend.length>0&&<ul className="dg-legend" aria-label="Legend">{legend.map(item=><li key={item.kind+item.role}>
   {item.kind==='node'?<i style={{background:fillOf(item.role)[0],borderColor:fillOf(item.role)[1]}}/>:<b style={{borderColor:strokeOf(item.role),borderStyle:item.role==='branch'||item.role==='back'?'dashed':'solid'}}/>}{item.words}</li>)}</ul>}
 </figure>;
}

const CSS=`
.dg{margin:0;display:flex;flex-direction:column;gap:6px;min-width:0;max-width:100%}
.dg svg{width:100%;height:auto;max-height:300px;display:block}
.dg-bar{display:flex;align-items:center;flex-wrap:wrap;gap:4px 16px}
.dg-t{font:600 13px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--peach);margin-right:auto}
.dg-b{background:none;border:1px solid #5E5560;border-radius:999px;color:var(--dim);font:600 12px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;padding:6px 12px;min-height:30px}
.dg-b[aria-pressed=true]{color:var(--text);border-color:var(--text)}
.dg-b:hover{color:var(--text)}
.dg-legend{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:4px 16px;color:var(--dim);font-size:13.5px}
.dg-legend li{display:flex;align-items:center;gap:6px}
.dg-legend i{width:14px;height:10px;border:1.4px solid;border-radius:3px}
.dg-legend b{width:18px;border-top:2px solid}
.dg .dg-s{transition:opacity .2s}
.dg .dg-later{opacity:.1}
.dg .dg-dim{opacity:.28}
.dg.live .dg-s{animation:dg-in .45s ease-out both;animation-delay:calc(var(--s) * .55s)}
.dg.live .dg-flow path{animation:dg-run 1.1s linear 3;animation-delay:calc(var(--s) * .55s + .45s)}
.dg.paused *{animation-play-state:paused!important}
@keyframes dg-in{from{opacity:0;transform:translateY(3px)}}
/* the dashes exist only while the path runs, so a main path at rest is solid again */
@keyframes dg-run{from{stroke-dasharray:7 5;stroke-dashoffset:0}to{stroke-dasharray:7 5;stroke-dashoffset:-24}}
@media (max-width:760px){.dg svg{max-height:none}.dg-b{min-height:36px;padding:8px 12px}}
`;
