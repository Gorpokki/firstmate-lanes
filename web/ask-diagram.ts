// An ask's drawing (ADR 0007): where its boxes and arrows go, and in which step each one appears.
// Pure layout, no DOM, so the tests can check it.
export type DiagramNode={id:string;label:string;note?:string;role?:string;group?:string};
export type DiagramLink={from:string;to:string;label?:string;role?:string};
export type DiagramKind='flow'|'sequence'|'architecture'|'dataflow'|'lifecycle';
export type Diagram={kind:DiagramKind;title?:string;nodes:DiagramNode[];links:DiagramLink[];choice_paths?:string[][]};

export type PlacedNode=DiagramNode&{x:number;y:number;w:number;h:number;step:number};
export type PlacedLink=DiagramLink&{d:string;lx:number;ly:number;step:number};
export type Lifeline={x:number;y1:number;y2:number};
// a named group of an architecture: the frame drawn round its boxes
export type Frame={label:string;x:number;y:number;w:number;h:number};
export type Layout={width:number;height:number;steps:number;nodes:PlacedNode[];links:PlacedLink[];lifelines:Lifeline[];frames:Frame[]};

const W=150,H=50,PAD=14;
// a label is centred on its anchor; about 6.5px a character, so half of it reaches each side
const halfLabel=(text?:string)=>(text?.length??0)*3.25;

// An architecture gives each group its own run of layers, in the order the groups first appear, and lays out
// the boxes inside a group by their longest path; a link to an earlier group counts as a back link. Each run of
// ungrouped boxes that are next to each other in the list is its own run, with no frame, in that same order.
function groupLayers(d:Diagram):{layer:Map<string,number>;back:Set<number>}{
 const groupOf=new Map<string,string|number>(),layer=new Map<string,number>(),back=new Set<number>();
 let run=0,inRun=false;
 for(const n of d.nodes){
  if(n.group){groupOf.set(n.id,n.group);inRun=false;}
  else{if(!inRun)run++;inRun=true;groupOf.set(n.id,run);}
 }
 let base=0;
 for(const g of new Set(groupOf.values())){
  const inside=d.links.flatMap((l,i)=>groupOf.get(l.from)===g&&groupOf.get(l.to)===g?[i]:[]);
  const sub=layers({kind:'flow',nodes:d.nodes.filter(n=>groupOf.get(n.id)===g),links:inside.map(i=>d.links[i])});
  sub.back.forEach(k=>back.add(inside[k]));
  for(const [id,k] of sub.layer)layer.set(id,base+k);
  base+=Math.max(...sub.layer.values())+1;
 }
 d.links.forEach((l,i)=>{if(groupOf.get(l.from)!==groupOf.get(l.to)&&layer.get(l.to)!<layer.get(l.from)!)back.add(i);});
 return {layer,back};
}

// Layers by longest forward path; a link marked back, or one that closes a cycle, does not push its target down.
function layers(d:Diagram):{layer:Map<string,number>;back:Set<number>}{
 if(d.kind==='architecture')return groupLayers(d);
 const back=new Set<number>(),seen=new Set<string>(),stack=new Set<string>();
 const out=(id:string)=>d.links.map((l,i)=>[l,i] as const).filter(([l])=>l.from===id);
 const visit=(id:string)=>{seen.add(id);stack.add(id);for(const [l,i] of out(id)){if(l.role==='back'||stack.has(l.to)||l.to===id)back.add(i);else if(!seen.has(l.to))visit(l.to);}stack.delete(id);};
 for(const n of d.nodes)if(!seen.has(n.id))visit(n.id);
 const layer=new Map(d.nodes.map(n=>[n.id,0]));
 for(let pass=0;pass<d.nodes.length;pass++)d.links.forEach((l,i)=>{if(!back.has(i))layer.set(l.to,Math.max(layer.get(l.to)!,layer.get(l.from)!+1));});
 return {layer,back};
}

export function layoutFlow(d:Diagram,vertical:boolean):Layout{
 const {layer,back}=layers(d),depth=Math.max(...layer.values())+1;
 const cols:string[][]=Array.from({length:depth},()=>[]);
 for(const n of d.nodes)cols[layer.get(n.id)!].push(n.id);
 // one barycenter pass: a box sits near the boxes that point to it, which removes most crossings
 const rank=new Map<string,number>();
 cols.forEach(col=>{col.sort((a,b)=>bary(a)-bary(b));col.forEach((id,i)=>rank.set(id,i));});
 function bary(id:string){const from=d.links.filter(l=>l.to===id&&rank.has(l.from)).map(l=>rank.get(l.from)!);return from.length?from.reduce((s,r)=>s+r,0)/from.length:d.nodes.findIndex(n=>n.id===id)/100;}
 const across=Math.max(...cols.map(c=>c.length));
 const detour=d.links.map((l,i)=>l.from!==l.to&&(back.has(i)||layer.get(l.to)!-layer.get(l.from)!>1));
 const lanes=d.links.flatMap((_,i)=>detour[i]?[i]:[]);
 const selfLoops=d.links.some(l=>l.from===l.to);
 const widestGap=Math.max(0,...d.links.flatMap((l,i)=>l.label&&!detour[i]?[2*halfLabel(l.label)+12]:[]));
 const gapAlong=vertical?42:Math.max(58,widestGap),gapAcross=vertical?14:selfLoops?34:20;
 const sizeAlong=vertical?H:W,sizeAcross=vertical?W:H;
 const spanAcross=across*sizeAcross+(across-1)*gapAcross;
 const framed=d.kind==='architecture'&&d.nodes.some(n=>n.group),top=PAD+(selfLoops?24:0)+(framed?FRAME_TOP:0),side=Math.max(PAD,...d.links.map(l=>halfLabel(l.label)+12));
 const offset=(r:number)=>4+6*r;
 const origin=vertical?top:side,acrossStart=vertical?side:top,endAlong=Math.max(vertical?PAD+24:side,offset(lanes.length));
 const boxEnd=acrossStart+spanAcross;
 const selfOverhang=vertical?Math.max(0,...d.links.flatMap(l=>l.from===l.to&&l.label?[halfLabel(l.label)-9]:[])):0;
 const laneGap=(i:number)=>vertical&&d.links[i].label?16+2*halfLabel(d.links[i].label):14;
 const laneAt:number[]=[];let laneRun=boxEnd+16+selfOverhang;
 for(const i of lanes){laneAt.push(laneRun);laneRun+=laneGap(i);}
 const lane=(r:number)=>laneAt[r];
 const laneLast=lanes.length?lane(lanes.length-1):boxEnd;
 const maxHalf=Math.max(0,...lanes.map(i=>halfLabel(d.links[i].label)));
 const pos=new Map<string,PlacedNode>();
 cols.forEach((col,k)=>{const slack=(spanAcross-(col.length*sizeAcross+(col.length-1)*gapAcross))/2;col.forEach((id,i)=>{
  const along=origin+k*(sizeAlong+gapAlong),acrossAt=acrossStart+slack+i*(sizeAcross+gapAcross);
  const node=d.nodes.find(n=>n.id===id)!;
  pos.set(id,{...node,x:vertical?acrossAt:along,y:vertical?along:acrossAt,w:W,h:H,step:k});
 });});
 const u=(n:PlacedNode)=>vertical?n.y:n.x,v=(n:PlacedNode)=>vertical?n.x:n.y;
 const at=(p:number,q:number)=>vertical?{x:q,y:p}:{x:p,y:q};
 const sides=new Map<string,{port:string;node:PlacedNode;other:number}[]>();
 const attach=(key:string,port:string,node:PlacedNode,other:PlacedNode)=>sides.set(key,[...(sides.get(key)??[]),{port,node,other:v(other)}]);
 d.links.forEach((l,i)=>{if(l.from===l.to)return;const a=pos.get(l.from)!,b=pos.get(l.to)!,forward=b.step>a.step;
  attach(`${l.from}>`,`${i}s`,a,b);attach(`${l.to}${forward?'<':'>'}`,`${i}d`,b,a);});
 const port=new Map<string,number>();
 for(const list of sides.values()){list.sort((p,q)=>p.other-q.other);list.forEach((e,k)=>port.set(e.port,v(e.node)+sizeAcross*(k+1)/(list.length+1)));}
 const detourAt=(i:number)=>{const l=d.links[i],a=pos.get(l.from)!,b=pos.get(l.to)!,forward=b.step>a.step,r=lanes.indexOf(i),o=offset(r);
  const c1=u(a)+sizeAlong+o,c2=forward?u(b)-o:u(b)+sizeAlong+o;
  return {c1,c2,mid:(c1+c2)/2,ends:forward?u(b):u(b)+sizeAlong,run:lane(r)};};
 const alongTotal=origin+depth*sizeAlong+(depth-1)*gapAlong+endAlong;
 const acrossTotal=Math.max(boxEnd+(vertical?side:PAD),lanes.length?laneLast+(vertical?22+2*maxHalf:14):0);
 const width=vertical?acrossTotal:alongTotal,height=vertical?alongTotal:acrossTotal;
 const built=d.links.map((l,i)=>{const a=pos.get(l.from)!,b=pos.get(l.to)!,step=back.has(i)?depth-1:b.step;
  if(l.from===l.to){const x=a.x+a.w-24,y=a.y;
   return {link:l,d:`M${x} ${y} C${x} ${y-22} ${x+30} ${y-22} ${x+30} ${y}`,trace:bezier([x,y],[x,y-22],[x+30,y-22],[x+30,y]),lx:x+15,ly:y-20,step};}
  const pa=port.get(`${i}s`)!,pb=port.get(`${i}d`)!;
  if(!detour[i]){const start=u(a)+sizeAlong,m=(start+u(b))/2,p=at(start,pa),c1=at(m,pa),c2=at(m,pb),q=at(u(b),pb),lab=at(m,(pa+pb)/2+(vertical?0:-6));
   return {link:l,d:`M${p.x} ${p.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${q.x} ${q.y}`,trace:bezier([p.x,p.y],[c1.x,c1.y],[c2.x,c2.y],[q.x,q.y]),lx:lab.x,ly:lab.y,step};}
  const g=detourAt(i),pts=[[u(a)+sizeAlong,pa],[g.c1,pa],[g.c1,g.run],[g.c2,g.run],[g.c2,pb],[g.ends,pb]].map(([p,q])=>at(p,q));
  const lab=vertical?at(g.mid+4,g.run+6+halfLabel(l.label)):at(g.mid,g.run-4);
  return {link:l,d:'M'+pts.map(p=>`${p.x} ${p.y}`).join(' L'),trace:polyline(pts.map(p=>[p.x,p.y] as Pt)),lx:lab.x,ly:lab.y,step};
 });
 const spots=placeLabels(built,d.nodes.map(n=>pos.get(n.id)!),width,height);
 return {width,height,steps:depth,nodes:d.nodes.map(n=>pos.get(n.id)!),links:built.map((b,i)=>({...b.link,d:b.d,lx:spots[i].x,ly:spots[i].y,step:b.step})),lifelines:[],frames:framed?framesOf([...pos.values()]):[]};
}

const FRAME_TOP=22,FRAME_PAD=10;
// One frame round the boxes of each named group, with room for its name above them.
function framesOf(nodes:PlacedNode[]):Frame[]{
 const groups=[...new Set(nodes.flatMap(n=>n.group?[n.group]:[]))];
 return groups.map(label=>{const members=nodes.filter(n=>n.group===label);
  const l=Math.min(...members.map(n=>n.x))-FRAME_PAD,t=Math.min(...members.map(n=>n.y))-FRAME_TOP,r=Math.max(...members.map(n=>n.x+n.w))+FRAME_PAD,b=Math.max(...members.map(n=>n.y+n.h))+FRAME_PAD;
  return {label,x:l,y:t,w:r-l,h:b-t};});
}

type Pt=[number,number];
type Box={l:number;r:number;t:number;b:number};

function bezier(p:Pt,c1:Pt,c2:Pt,q:Pt):Pt[]{
 const out:Pt[]=[];
 for(let s=0;s<=40;s++){const t=s/40,m=1-t;out.push([0,1].map(k=>m*m*m*p[k]+3*m*m*t*c1[k]+3*m*t*t*c2[k]+t*t*t*q[k]) as Pt);}
 return out;
}

function polyline(pts:Pt[]):Pt[]{
 const out:Pt[]=[];
 for(let k=0;k+1<pts.length;k++){const [x1,y1]=pts[k],[x2,y2]=pts[k+1],n=Math.max(1,Math.ceil(Math.hypot(x2-x1,y2-y1)/8));for(let s=0;s<n;s++)out.push([x1+(x2-x1)*s/n,y1+(y2-y1)*s/n]);}
 out.push(pts[pts.length-1]);
 return out;
}

// Every label takes its own spot: its preferred one when that is free, else the best candidate inside the drawing.
// Free means clear of every box, every other label and every other link's drawn path, and nearer to its own
// link's drawn path than to any other link's. Without a free spot, the candidate that breaks the fewest of these
// wins, then the one nearest its own link.
function placeLabels(items:{link:DiagramLink;trace:Pt[];lx:number;ly:number}[],boxes:PlacedNode[],width:number,height:number):{x:number;y:number}[]{
 const boxAt=(x:number,y:number,label:string):Box=>{const h=halfLabel(label);return {l:x-h,r:x+h,t:y-10,b:y+3};};
 const overlap=(a:Box,b:Box)=>a.l<b.r&&b.l<a.r&&a.t<b.b&&b.t<a.b;
 const drawn=items.flatMap((o,j)=>o.trace.map(([x,y])=>({x,y,j})));
 const reach=Math.max(width,height),offsets:[number,number][]=[];
 for(let s=-reach;s<=reach;s+=4)offsets.push([s,0],[0,s]);
 offsets.sort((p,q)=>Math.abs(p[0])+Math.abs(p[1])-Math.abs(q[0])-Math.abs(q[1]));
 const placed:Box[]=[];
 return items.map((item,i)=>{
  const label=item.link.label;
  if(!label)return {x:item.lx,y:item.ly};
  const inside=(x:number,y:number)=>{const q=boxAt(x,y,label);return q.l>=0&&q.r<=width&&q.t>=0&&q.b<=height;};
  const violations=(x:number,y:number)=>{
   const q=boxAt(x,y,label);
   const blocked=boxes.some(n=>overlap(q,{l:n.x,r:n.x+n.w,t:n.y,b:n.y+n.h}))||placed.some(p=>overlap(q,p))?1:0;
   let crosses=0,near=Infinity,who=-1;
   for(const p of drawn){
    // a line that only touches the label's edge still counts, so rounding cannot put a label on a line
    if(p.j!==i&&p.x>q.l-1&&p.x<q.r+1&&p.y>q.t-1&&p.y<q.b+1)crosses=1;
    const dx=(p.x-x)**2;if(dx>=near)continue;const d=dx+(p.y-y)**2;if(d<near){near=d;who=p.j;}
   }
   return blocked*4+crosses+(who===i?0:2);
  };
  const ownGap=(s:{x:number;y:number})=>Math.min(...item.trace.map(([px,py])=>(px-s.x)**2+(py-s.y)**2));
  const candidates=offsets.map(([dx,dy])=>({x:item.lx+dx,y:item.ly+dy})).filter(s=>inside(s.x,s.y));
  let spot:{x:number;y:number}={x:item.lx,y:item.ly},spotViolations=Infinity,spotGap=Infinity;
  for(const s of candidates){
   const v=violations(s.x,s.y);
   if(v===0){spot=s;break;}
   if(v<spotViolations){spot=s;spotViolations=v;spotGap=ownGap(s);}
   else if(v===spotViolations){const gap=ownGap(s);if(gap<spotGap){spot=s;spotGap=gap;}}
  }
  placed.push(boxAt(spot.x,spot.y,label));
  return spot;
 });
}

// A sequence: one column per participant, one row per message, in the order given.
export function layoutSequence(d:Diagram):Layout{
 const colW=Math.max(120,W),rowH=44,top=PAD+H+18,side=Math.max(PAD,...d.links.map(l=>halfLabel(l.label)+12));
 const nodes=d.nodes.map((n,i)=>({...n,x:side+i*colW+(colW-W)/2+8,y:PAD,w:W-16,h:H,step:0}));
 const mid=(id:string)=>{const n=nodes.find(item=>item.id===id)!;return n.x+n.w/2;};
 const links=d.links.map((l,j)=>{const y=top+j*rowH+rowH/2,x1=mid(l.from),x2=mid(l.to);
  if(l.from===l.to)return {...l,d:`M${x1} ${y-8} h28 v16 h-28`,lx:x1+34,ly:y-12,step:j+1};
  return {...l,d:`M${x1} ${y} L${x2} ${y}`,lx:(x1+x2)/2,ly:y-7,step:j+1};});
 const height=top+d.links.length*rowH+PAD;
 return {width:side*2+d.nodes.length*colW,height,steps:d.links.length+1,nodes,links,lifelines:nodes.map(n=>({x:n.x+n.w/2,y1:n.y+n.h,y2:height-PAD/2})),frames:[]};
}

export const layoutDiagram=(d:Diagram,vertical:boolean)=>d.kind==='sequence'?layoutSequence(d):layoutFlow(d,vertical);

// The boxes a choice touches, and the arrows between two of them; empty when the crew gave no path for it.
export function choiceMarks(d:Diagram,choice:number|null|undefined):{nodes:Set<string>;links:Set<number>}|null{
 const path=choice==null?undefined:d.choice_paths?.[choice];
 if(!path?.length)return null;
 const between=(a:string,b:string)=>d.links.flatMap((l,i)=>l.from===a&&l.to===b?[i]:[]);
 const steps=path.slice(1).map((to,k)=>[path[k],to]);
 return {nodes:new Set(path),links:new Set(steps.flatMap(([a,b])=>{const forward=between(a,b);return forward.length?forward:between(b,a);}))};
}

export const nodeRoles:Record<string,string>={start:'start',step:'step',check:'check',risk:'risk',end:'end',outside:'outside the lane',store:'data store',wait:'waiting'};
export const linkRoles:Record<string,string>={main:'main path',branch:'branch',error:'on failure',back:'loops back'};
// The legend lists only the roles this drawing uses.
export function legendOf(d:Diagram):{kind:'node'|'link';role:string;words:string}[]{
 const used=(roles:(string|undefined)[],names:Record<string,string>,kind:'node'|'link')=>Object.keys(names).filter(r=>roles.includes(r)).map(role=>({kind,role,words:names[role]}));
 return [...used(d.nodes.map(n=>n.role),nodeRoles,'node'),...used(d.links.map(l=>l.role),linkRoles,'link')];
}

// At most two lines of about `max` characters; a longer label ends in an ellipsis.
export function wrap(text:string,max=19):string[]{
 const lines:string[]=[];let line='';
 for(const word of text.split(/\s+/).filter(Boolean)){
  if(!line)line=word;else if((line+' '+word).length<=max)line+=' '+word;else{lines.push(line);line=word;}
 }
 if(line)lines.push(line);
 const cut=lines.slice(0,2).map(l=>l.length>max?l.slice(0,max-1)+'…':l);
 if(lines.length>2)cut[1]=cut[1].slice(0,max-1).replace(/…?$/,'…');
 return cut;
}
