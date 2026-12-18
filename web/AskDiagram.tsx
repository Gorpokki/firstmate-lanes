import React,{useMemo,useRef,useState} from 'react';
import {choiceMarks,layoutDiagram,legendOf,motionAt,motionEnd,MOTION,wrap,type Axis,type Diagram,type DiagramKind,type PlacedNode} from './ask-diagram';
import {usePageHidden} from './page-visibility';

// The card's drawing: boxes and arrows from the ask's own diagram field (ADR 0007).
// Live plays the steps in once and runs the main path three times, then rests: CSS only, no frame loop,
// so an idle card does no work, and a hidden page pauses it. Still shows every step at once, or one step at a time.
// The WebM save draws that same motion frame by frame from MOTION, only while it records.
const reducedMotion=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow=()=>typeof matchMedia==='function'&&matchMedia('(max-width: 760px)').matches;
// Colours are attributes, not classes, so a saved SVG keeps them.
const fills:Record<string,[string,string]>={start:['#2A2236','#B58FB8'],step:['#1A1520','#8F8477'],check:['#1F2A22','#9CCB8F'],risk:['#33191B','#E5484D'],end:['#2A2230','#FFCC99'],outside:['#141118','#6B6170'],store:['#16202A','#7FA7C9'],wait:['#2A2418','#D9B26A']};
const strokes:Record<string,string>={main:'#FFCC99',branch:'#B58FB8',error:'#E5484D',back:'#8F8477'};
const fillOf=(role?:string)=>fills[role||'step']||fills.step;
const strokeOf=(role?:string)=>strokes[role||'']||'#A89C8E';
const kindNames:Record<DiagramKind,string>={flow:'Flow',sequence:'Sequence',architecture:'Architecture',dataflow:'Data flow',lifecycle:'Lifecycle',erd:'Tables',class:'Classes',tree:'Tree',timeline:'Timeline',waterfall:'Waterfall'};
// What each end of a link shows. Flows point at their target; tables and classes mark how the two ends relate,
// and a plain link between them, or between a parent and its child in a tree, has no head.
type Ends={start?:string;end?:string;dashed?:boolean};
const linkEnds:Record<string,Ends>={'one-one':{start:'one',end:'one'},'one-many':{start:'one',end:'many'},'many-many':{start:'many',end:'many'},
 inherits:{end:'tri'},realizes:{end:'tri',dashed:true},composes:{start:'diamond'},uses:{end:'open',dashed:true},branch:{end:'arrow',dashed:true},back:{end:'arrow',dashed:true}};
const tableKind=(kind:DiagramKind)=>kind==='erd'||kind==='class';
const endsOf=(kind:DiagramKind,role?:string):Ends=>linkEnds[role||'']??(tableKind(kind)||kind==='tree'||kind==='waterfall'?{}:{end:'arrow'});
const markerUrl=(name?:string)=>name?`url(#dg-${name})`:undefined;
// one marker per head; "auto-start-reverse" turns a start head round, so every head is drawn pointing at its box
const MARKERS=<defs>
 <marker id="dg-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#C6B8A8"/></marker>
 <marker id="dg-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10" fill="none" stroke="#C6B8A8" strokeWidth="1.4"/></marker>
 <marker id="dg-tri" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="11" markerHeight="11" orient="auto-start-reverse"><path d="M1 1L11 6L1 11z" fill="#0E0B12" stroke="#C6B8A8" strokeWidth="1.2"/></marker>
 <marker id="dg-diamond" viewBox="0 0 14 10" refX="13" refY="5" markerWidth="12" markerHeight="9" orient="auto-start-reverse"><path d="M1 5L7 1L13 5L7 9z" fill="#C6B8A8"/></marker>
 <marker id="dg-one" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M5 0V10" stroke="#C6B8A8" strokeWidth="1.4"/></marker>
 <marker id="dg-many" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M0 5L10 0M0 5L10 5M0 5L10 10" stroke="#C6B8A8" strokeWidth="1.3" fill="none"/></marker>
</defs>;

// a saved image keeps the card's dark ground, so its light text stays readable
const GROUND='#0E0B12';

function exported(svg:SVGSVGElement,width:number,height:number):SVGSVGElement{
 const copy=svg.cloneNode(true) as SVGSVGElement;
 copy.setAttribute('width',String(width));copy.setAttribute('height',String(height));copy.removeAttribute('style');
 const ground=document.createElementNS('http://www.w3.org/2000/svg','rect');
 ground.setAttribute('width','100%');ground.setAttribute('height','100%');ground.setAttribute('fill',GROUND);
 copy.insertBefore(ground,copy.firstChild);
 return copy;
}
function download(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name.replace(/[^\w. -]+/g,'-');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
const svgImage=(xml:string,loaded:(img:HTMLImageElement)=>void,onFail:()=>void)=>{
 const img=new Image();img.onload=()=>loaded(img);img.onerror=onFail;img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml);
};
// A picture at twice the drawing's size: the SVG is drawn into a canvas, so no extra library is needed.
// PNG, JPEG and WebP differ only in the type the canvas encodes; a browser that cannot encode the type
// hands back a PNG, which counts as a failure rather than a file with the wrong ending.
export function saveImage(xml:string,width:number,height:number,name:string,type:string,onFail:()=>void){
 svgImage(xml,img=>{const c=document.createElement('canvas');c.width=width*2;c.height=height*2;const g=c.getContext('2d');if(!g)return onFail();g.scale(2,2);g.drawImage(img,0,0,width,height);c.toBlob(b=>b?.type===type?download(b,name):onFail(),type);},onFail);
}
const encodes=(type:string)=>typeof document!=='undefined'&&document.createElement('canvas').toDataURL(type).startsWith(`data:${type}`);
const records=()=>typeof MediaRecorder!=='undefined'&&MediaRecorder.isTypeSupported('video/webm')&&typeof HTMLCanvasElement!=='undefined'&&'captureStream' in HTMLCanvasElement.prototype;

// Set every part of a saved copy to where the live card has it at time t (the numbers come from MOTION).
function poseAt(svg:SVGSVGElement,t:number){
 for(const g of svg.querySelectorAll<SVGGElement>('.dg-s')){
  const runs=g.classList.contains('dg-flow'),m=motionAt(t,Number(g.style.getPropertyValue('--s'))||0,runs);
  g.setAttribute('opacity',String(m.opacity*(g.classList.contains('dg-dim')?MOTION.dim:1)));g.setAttribute('transform',`translate(0 ${m.rise})`);
  const path=runs?g.querySelector('path'):null;
  if(path){path.dataset.dash??=path.getAttribute('stroke-dasharray')??'';
   if(m.dash===null){path.removeAttribute('stroke-dashoffset');if(path.dataset.dash)path.setAttribute('stroke-dasharray',path.dataset.dash);else path.removeAttribute('stroke-dasharray');}
   else{path.setAttribute('stroke-dasharray','7 5');path.setAttribute('stroke-dashoffset',String(m.dash));}}
 }
}
// WebM of one full cycle of the live motion. Every frame is drawn first from the saved copy, then the
// frames are played onto a canvas at their real times while the browser's own MediaRecorder records it.
const FPS=30;
type Format='svg'|'png'|'jpeg'|'webp'|'webm';
const saveTitles:Record<Format,string>={svg:'Save the drawing as an SVG file',png:'Save the drawing as a PNG picture',jpeg:'Save the drawing as a JPEG picture',webp:'Save the drawing as a WebP picture',webm:'Save one full run of the live drawing as a WebM video'};
export function saveWebm(copy:SVGSVGElement,width:number,height:number,name:string,done:(ok:boolean)=>void){
 const parts=[...copy.querySelectorAll<SVGGElement>('.dg-s')];
 // a short rest at the end, so the last frame is not cut
 const end=Math.max(0,...parts.map(g=>motionEnd(Number(g.style.getPropertyValue('--s'))||0,g.classList.contains('dg-flow'))))+.5;
 const scale=Math.min(2,1920/width),c=document.createElement('canvas');c.width=Math.round(width*scale);c.height=Math.round(height*scale);
 const g=c.getContext('2d'),frames:HTMLImageElement[]=[],count=Math.ceil(end*FPS),xml=new XMLSerializer();
 if(!g)return done(false);
 const draw=(img:HTMLImageElement)=>g.drawImage(img,0,0,c.width,c.height);
 const play=()=>{
  const chunks:Blob[]=[],rec=new MediaRecorder(c.captureStream(FPS),{mimeType:'video/webm'});
  let t0=0,hiddenAt=0;
  // a hidden page stops the frame loop, so the recording pauses with it and the clock skips the hidden time
  const visibility=()=>{if(document.hidden){hiddenAt=performance.now();rec.pause();}else{t0+=performance.now()-hiddenAt;rec.resume();}};
  rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  rec.onstop=()=>{const blob=new Blob(chunks,{type:'video/webm'});if(blob.size)download(blob,name);done(blob.size>0);};
  draw(frames[0]);rec.start();t0=performance.now();document.addEventListener('visibilitychange',visibility);if(document.hidden)visibility();
  const tick=()=>{const i=Math.floor((performance.now()-t0)/1000*FPS);if(i>=count){document.removeEventListener('visibilitychange',visibility);return rec.stop();}draw(frames[i]);requestAnimationFrame(tick);};
  requestAnimationFrame(tick);
 };
 const next=()=>{try{if(frames.length===count)return play();poseAt(copy,frames.length/FPS);svgImage(xml.serializeToString(copy),img=>{frames.push(img);next();},()=>done(false));}catch{done(false);}};
 next();
}

// A table box: the name in the header (an interface named as one above it), then one row per field,
// its key on the left and its type on the right.
function TableText({n}:{n:PlacedNode}){
 const head=n.role==='interface'?12:0;
 return <>
  {head>0&&<text x={n.x+n.w/2} y={n.y+13} fontSize="10.5" textAnchor="middle" fill="#C6B8A8">«interface»</text>}
  <text x={n.x+n.w/2} y={n.y+head+19} fontSize="14" fontWeight="600" textAnchor="middle" fill="#FFE6CC" fontStyle={n.role==='abstract'?'italic':undefined}>{fit(n.label,22)}</text>
  <line x1={n.x} y1={n.y+head+28} x2={n.x+n.w} y2={n.y+head+28} stroke="#5E5560"/>
  {(n.fields??[]).map((f,i)=>{const y=n.y+head+28+i*18+13,name=fit(f.name,f.key?16:19),avail=n.w-(f.key?34:8)-14,room=Math.floor(avail/6.5)-name.length,type=f.type&&room>0?fit(f.type,room):undefined;return <g key={i}>
   {f.key&&<text x={n.x+6} y={y} fontSize="9.5" fill="#FFCC99" letterSpacing=".04em">{f.key.toUpperCase()}</text>}
   <text x={n.x+(f.key?34:8)} y={y} fontSize="12" fill="#FFE6CC">{name}</text>
   {type&&<text x={n.x+n.w-6} y={y} fontSize="11" textAnchor="end" fill="#A89C8E">{type}</text>}
  </g>;})}
 </>;
}

const fit=(s:string,max:number)=>s.length>max?s.slice(0,max-1)+'…':s;

// A time scale: a mark across the line at each tick, with its label above a level line or left of an upright one.
function AxisLine({axis}:{axis:Axis}){
 const level=axis.y1===axis.y2;
 return <g className="dg-axis">
  <line x1={axis.x1} y1={axis.y1} x2={axis.x2} y2={axis.y2} stroke="#7A6E78"/>
  {axis.ticks.map((t,i)=><g key={i}>
   <line x1={level?t.x:t.x-4} y1={level?t.y-4:t.y} x2={level?t.x:t.x+4} y2={level?t.y+4:t.y} stroke="#C6B8A8"/>
   {t.label&&<text x={level?t.x:t.x-8} y={level?t.y-8:t.y+4} fontSize="11" textAnchor={level?'middle':'end'} fill="#A89C8E">{t.label}</text>}
  </g>)}
 </g>;
}

// A waterfall row: the label left of its bar, cut to fit before the bar, and the span's length after the bar.
function RowText({n}:{n:PlacedNode}){
 const left=n.labelX??0;
 return <>
  <text x={left} y={n.y+n.h/2+4} fontSize="12.5" fill="#FFE6CC">{fit(n.label,Math.max(4,Math.floor((n.x-left-8)/6.5)))}</text>
  <text x={n.x+n.w+6} y={n.y+n.h/2+4} fontSize="11" fill="#A89C8E">{n.note}</text>
 </>;
}

// A box's outline: a data store is a drum, a state is rounded, and a lifecycle's end state has a second ring.
function Shape({n,kind,marked}:{n:PlacedNode;kind:DiagramKind;marked:boolean}){
 const [bg,edge]=fillOf(n.role),stroke=marked?'#FFE6CC':edge,width=marked?2.4:1.4;
 if(n.role==='store'){const e=7,{x,y,w,h}=n;
  return <><path d={`M${x} ${y+e} A${w/2} ${e} 0 0 1 ${x+w} ${y+e} V${y+h-e} A${w/2} ${e} 0 0 1 ${x} ${y+h-e} Z`} fill={bg} stroke={stroke} strokeWidth={width}/><path d={`M${x} ${y+e} A${w/2} ${e} 0 0 0 ${x+w} ${y+e}`} fill="none" stroke={stroke} strokeWidth={width}/></>;}
 const pill=!tableKind(kind)&&(n.role==='start'||n.role==='end'),rx=pill?n.h/2:kind==='lifecycle'?18:8;
 return <>
  <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={rx} fill={bg} stroke={stroke} strokeWidth={width} strokeDasharray={n.role==='outside'||n.role==='wait'?'4 4':undefined}/>
  {kind==='lifecycle'&&n.role==='end'&&<rect x={n.x+4} y={n.y+4} width={n.w-8} height={n.h-8} rx={rx-4} fill="none" stroke={stroke} strokeWidth={1}/>}
 </>;
}

export function AskDiagram({diagram,choice}:{diagram:Diagram;choice?:number|null}){
 const [live,setLive]=useState(()=>!reducedMotion()),[run,setRun]=useState(0),[step,setStep]=useState<number|null>(null);
 const hidden=usePageHidden(),svgRef=useRef<SVGSVGElement>(null),[failed,setFailed]=useState<string|null>(null),[recording,setRecording]=useState(false);
 const [vertical]=useState(narrow),[webp]=useState(()=>encodes('image/webp')),[video]=useState(()=>records()&&!reducedMotion());
 const tables=tableKind(diagram.kind),wide=tables||['tree','timeline','waterfall'].includes(diagram.kind);
 const content=JSON.stringify(diagram);
 const layout=useMemo(()=>layoutDiagram(diagram,vertical&&diagram.kind!=='sequence'),[content,vertical]),marks=choiceMarks(diagram,choice),legend=legendOf(diagram);
 const later=(s:number)=>!live&&step!==null&&s>step;
 const flip=()=>{setLive(value=>!value);setStep(null);setRun(value=>value+1);};
 const next=()=>{setLive(false);setStep(value=>value===null?0:value+1>=layout.steps?null:value+1);};
 const label=diagram.title||kindNames[diagram.kind];
 const save=(format:Format)=>{const svg=svgRef.current;if(!svg||recording)return;const copy=exported(svg,layout.width,layout.height),name=`${diagram.title||'diagram'}.${format}`;
  setFailed(null);const fail=()=>setFailed(format);
  if(format==='webm'){setRecording(true);saveWebm(copy,layout.width,layout.height,name,ok=>{setRecording(false);if(!ok)fail();});return;}
  const xml=new XMLSerializer().serializeToString(copy);
  if(format==='svg')download(new Blob([xml],{type:'image/svg+xml'}),name);else saveImage(xml,layout.width,layout.height,name,`image/${format}`,fail);};
 const formats:Format[]=['svg','png','jpeg',...(webp?['webp' as const]:[]),...(video?['webm' as const]:[])];
 // in a data flow every arrow carries data, so every arrow runs while live
 const runs=(role:string|undefined,i:number)=>diagram.kind==='dataflow'||role==='main'||!!marks?.links.has(i);
 return <figure className={`dg${wide?' wide':''}${live?' live':''}${hidden?' paused':''}${marks?' marked':''}`} aria-label={`Diagram: ${label}`}>
  <style>{CSS}</style>
  <figcaption className="dg-bar"><span className="dg-t">{label}</span>
   <button className="dg-b" aria-pressed={live} onClick={flip} title="Live plays the drawing step by step; Still shows it at rest">{live?'live':'still'}</button>
   <button className="dg-b" onClick={next} title="Show the drawing one step at a time">{step===null?'step':`step ${step+1} of ${layout.steps}`} ▸</button>
   {formats.map(f=><button key={f} className="dg-b" onClick={()=>save(f)} disabled={recording} title={saveTitles[f]}>{f==='webm'&&recording?'recording…':`save ${f}`}</button>)}
   {failed&&<span className="dg-err" role="alert">{failed.toUpperCase()} save failed</span>}
  </figcaption>
  <svg key={run} ref={svgRef} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label={`${label}: ${diagram.nodes.map(n=>n.label).join(', ')}`} style={{width:wide?`${layout.width}px`:undefined,maxWidth:`${layout.width}px`}} fontFamily="'Barlow Semi Condensed','Helvetica Neue',Arial,sans-serif">
   {MARKERS}
   {layout.frames.map(f=><g key={f.label} className="dg-frame"><rect x={f.x} y={f.y} width={f.w} height={f.h} rx={10} fill="#ffffff08" stroke="#5E5560" strokeDasharray="6 4"/><text x={f.x+10} y={f.y+15} fontSize="12" fill="#B58FB8" letterSpacing=".06em">{f.label.length>Math.floor((f.w-16)/7)?f.label.slice(0,Math.floor((f.w-16)/7)-1)+'…':f.label}</text></g>)}
   {layout.lifelines.map((l,i)=><line key={i} x1={l.x} y1={l.y1} x2={l.x} y2={l.y2} stroke="#4A424D" strokeDasharray="4 5"/>)}
   {layout.axis&&<AxisLine axis={layout.axis}/>}
   {layout.links.map((l,i)=>{const on=!marks||marks.links.has(i),ends=endsOf(diagram.kind,l.role);return <g key={i} className={`dg-s${later(l.step)?' dg-later':''}${on?'':' dg-dim'}${runs(l.role,i)?' dg-flow':''}`} style={{'--s':l.step} as React.CSSProperties}>
    <path d={l.d} fill="none" stroke={strokeOf(l.role)} strokeWidth={marks?.links.has(i)?2.6:1.6} strokeDasharray={ends.dashed?'6 5':undefined} markerStart={markerUrl(ends.start)} markerEnd={markerUrl(ends.end)}/>
   </g>;})}
   {layout.nodes.map(n=>{const on=!marks||marks.nodes.has(n.id),table=tables,lines=wrap(n.label),room=Math.floor(n.w/6.2),wrapped=n.note?wrap(n.note,room):[],note=wrapped.length>1?wrapped[0].slice(0,room-1)+'…':wrapped[0];
    const textTop=n.y+n.h/2-((lines.length-1)*15+(note?13:0))/2+5;
    return <g key={n.id} className={`dg-s${later(n.step)?' dg-later':''}${on?'':' dg-dim'}`} style={{'--s':n.step} as React.CSSProperties}>
     <title>{[n.label,n.note].filter(Boolean).join(' · ')}</title>
     <Shape n={n} kind={diagram.kind} marked={!!marks?.nodes.has(n.id)}/>
     {table&&<TableText n={n}/>}
     {n.labelX!==undefined&&<RowText n={n}/>}
     {!table&&n.labelX===undefined&&lines.map((line,i)=><text key={i} x={n.x+n.w/2} y={textTop+i*15} fontSize="14" textAnchor="middle" fill="#FFE6CC">{line}</text>)}
     {!table&&n.labelX===undefined&&note&&<text x={n.x+n.w/2} y={textTop+lines.length*15-2} fontSize="11.5" textAnchor="middle" fill="#C6B8A8">{note}</text>}
    </g>;})}
   {layout.links.map((l,i)=>l.label&&<g key={`label${i}`} className={`dg-s${later(l.step)?' dg-later':''}${!marks||marks.links.has(i)?'':' dg-dim'}`} style={{'--s':l.step} as React.CSSProperties}>
    <text x={l.lx} y={l.ly} fontSize="12" textAnchor="middle" fill="#D9CDBD" stroke="#000" strokeWidth="3" paintOrder="stroke">{l.label}</text>
   </g>)}
  </svg>
  {legend.length>0&&<ul className="dg-legend" aria-label="Legend">{legend.map(item=><li key={item.kind+item.role}>
   {item.kind==='node'?<i style={{background:fillOf(item.role)[0],borderColor:fillOf(item.role)[1],borderStyle:item.role==='outside'||item.role==='wait'?'dashed':'solid'}}/>:<b style={{borderColor:strokeOf(item.role),borderStyle:linkEnds[item.role]?.dashed?'dashed':'solid'}}/>}{item.words}</li>)}</ul>}
 </figure>;
}

const CSS=`
.dg{margin:0;display:flex;flex-direction:column;gap:6px;min-width:0;max-width:100%}
.dg svg{width:100%;height:auto;max-height:300px;display:block}
.dg.wide{overflow-x:auto}
.dg.wide svg{max-height:none}
.dg-bar{display:flex;align-items:center;flex-wrap:wrap;gap:4px 16px}
.dg-t{font:600 13px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--peach);margin-right:auto}
.dg-b{background:none;border:1px solid #5E5560;border-radius:999px;color:var(--dim);font:600 12px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;padding:6px 12px;min-height:30px}
.dg-b[aria-pressed=true]{color:var(--text);border-color:var(--text)}
.dg-b:hover{color:var(--text)}
.dg-err{font:600 12px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:#E5484D}
.dg-legend{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:4px 16px;color:var(--dim);font-size:13.5px}
.dg-legend li{display:flex;align-items:center;gap:6px}
.dg-legend i{width:14px;height:10px;border:1.4px solid;border-radius:3px}
.dg-legend b{width:18px;border-top:2px solid}
.dg .dg-s{transition:opacity .2s}
.dg .dg-later{opacity:.1}
.dg .dg-dim{opacity:${MOTION.dim}}
.dg.live .dg-s{animation:dg-in ${MOTION.fade}s ease-out both;animation-delay:calc(var(--s) * ${MOTION.gap}s)}
.dg.live .dg-flow path{animation:dg-run ${MOTION.run}s linear ${MOTION.runs};animation-delay:calc(var(--s) * ${MOTION.gap}s + ${MOTION.fade}s)}
.dg.paused *{animation-play-state:paused!important}
.dg-b:disabled{opacity:.5}
@keyframes dg-in{from{opacity:0;transform:translateY(${MOTION.rise}px)}}
/* the dashes exist only while the path runs, so a main path at rest is solid again */
@keyframes dg-run{from{stroke-dasharray:7 5;stroke-dashoffset:0}to{stroke-dasharray:7 5;stroke-dashoffset:-${MOTION.dash}}}
@media (max-width:760px){.dg svg{max-height:none}.dg-b{min-height:36px;padding:8px 12px}}
`;
