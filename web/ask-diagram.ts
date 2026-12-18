// An ask's drawing (ADR 0007): where its boxes and arrows go, and in which step each one appears.
// Pure layout, no DOM, so the tests can check it.
export type DiagramField={name:string;type?:string;key?:string};
export type DiagramNode={id:string;label:string;note?:string;role?:string;group?:string;fields?:DiagramField[];at?:string;start?:number;end?:number};
export type DiagramLink={from:string;to:string;label?:string;role?:string};
export type DiagramKind='flow'|'sequence'|'architecture'|'dataflow'|'lifecycle'|'erd'|'class'|'tree'|'timeline'|'waterfall';
export type Diagram={kind:DiagramKind;title?:string;nodes:DiagramNode[];links:DiagramLink[];choice_paths?:string[][]};

// labelX: a waterfall row's label sits left of its bar, starting there, instead of inside the box
export type PlacedNode=DiagramNode&{x:number;y:number;w:number;h:number;step:number;labelX?:number};
export type PlacedLink=DiagramLink&{d:string;lx:number;ly:number;step:number};
export type Lifeline={x:number;y1:number;y2:number};
// a named group of an architecture: the frame drawn round its boxes
export type Frame={label:string;x:number;y:number;w:number;h:number};
// the time scale of a timeline or waterfall: a line with a mark, and maybe a label, at each tick
export type Axis={x1:number;y1:number;x2:number;y2:number;ticks:{x:number;y:number;label:string}[]};
export type Layout={width:number;height:number;steps:number;nodes:PlacedNode[];links:PlacedLink[];lifelines:Lifeline[];frames:Frame[];axis?:Axis};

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

// A label nearer another arrow than its own reads as that arrow's label. When any label is wrong, or another arrow
// runs through one, the drawing grows (wider gaps between boxes and between the lanes of detour arrows) and the labels
// are placed again. After GROW_TRIES the layout with fewest wrong labels stays, then the one with fewest labels crossed.
const GROW_STEP=16,GROW_TRIES=10;
export function layoutFlow(d:Diagram,vertical:boolean):Layout{
 let best=flowAt(d,vertical,0);
 for(let k=1;k<=GROW_TRIES&&best.score;k++){const next=flowAt(d,vertical,k*GROW_STEP);if(next.score<best.score)best=next;}
 return best.layout;
}

function flowAt(d:Diagram,vertical:boolean,grow:number):{layout:Layout;score:number}{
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
 const gapAlong=(vertical?42:Math.max(58,widestGap))+grow,gapAcross=(vertical?14:selfLoops?34:20)+grow;
 const sizeAlong=vertical?H:W,sizeAcross=vertical?W:H;
 const spanAcross=across*sizeAcross+(across-1)*gapAcross;
 const framed=d.kind==='architecture'&&d.nodes.some(n=>n.group),top=PAD+(selfLoops?24:0)+(framed?FRAME_TOP:0),side=Math.max(PAD,...d.links.map(l=>halfLabel(l.label)+12));
 const offset=(r:number)=>4+6*r;
 const origin=vertical?top:side,acrossStart=vertical?side:top,endAlong=Math.max(vertical?PAD+24:side,offset(lanes.length));
 const boxEnd=acrossStart+spanAcross;
 const selfOverhang=vertical?Math.max(0,...d.links.flatMap(l=>l.from===l.to&&l.label?[halfLabel(l.label)-9]:[])):0;
 const laneGap=(i:number)=>(vertical&&d.links[i].label?16+2*halfLabel(d.links[i].label):14)+grow;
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
 const layout={width,height,steps:depth,nodes:d.nodes.map(n=>pos.get(n.id)!),links:built.map((b,i)=>({...b.link,d:b.d,lx:spots[i].x,ly:spots[i].y,step:b.step})),lifelines:[],frames:framed?framesOf([...pos.values()]):[]};
 const count=(bad:(i:number)=>boolean)=>built.filter((b,i)=>b.link.label&&bad(i)).length;
 return {layout,score:count(i=>labelWrong(built,i,spots[i]))*100+count(i=>!spots[i].free)};
}
// A label is clear of other arrows when its own arrow's drawn path is nearer than any other's by MARGIN px,
// measured to each piece of the path, not only its sample points; a near tie reads as either arrow's label.
const MARGIN=3;
const gap=([ax,ay]:Pt,[bx,by]:Pt,x:number,y:number)=>{const dx=bx-ax,dy=by-ay,t=dx||dy?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy))):0;return Math.hypot(ax+t*dx-x,ay+t*dy-y);};
const pathGap=(trace:Pt[],at:{x:number;y:number})=>Math.min(...trace.map((p,k)=>gap(p,trace[k+1]??p,at.x,at.y)));
const labelWrong=(items:{trace:Pt[]}[],i:number,at:{x:number;y:number})=>{const own=pathGap(items[i].trace,at);return items.some((o,j)=>j!==i&&pathGap(o.trace,at)<own+MARGIN);};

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
function placeLabels(items:{link:DiagramLink;trace:Pt[];lx:number;ly:number}[],boxes:PlacedNode[],width:number,height:number):{x:number;y:number;free:boolean}[]{
 const boxAt=(x:number,y:number,label:string):Box=>{const h=halfLabel(label);return {l:x-h,r:x+h,t:y-10,b:y+3};};
 const overlap=(a:Box,b:Box)=>a.l<b.r&&b.l<a.r&&a.t<b.b&&b.t<a.b;
 const drawn=items.flatMap((o,j)=>o.trace.map(([x,y])=>({x,y,j})));
 const reach=Math.max(width,height),offsets:[number,number][]=[];
 for(let s=-reach;s<=reach;s+=4)offsets.push([s,0],[0,s]);
 offsets.sort((p,q)=>Math.abs(p[0])+Math.abs(p[1])-Math.abs(q[0])-Math.abs(q[1]));
 const placed:Box[]=[];
 return items.map((item,i)=>{
  const label=item.link.label;
  if(!label)return {x:item.lx,y:item.ly,free:true};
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
  let spot:{x:number;y:number}={x:item.lx,y:item.ly},spotViolations=Infinity,spotGap=Infinity,found=false;
  for(const s of candidates){
   const v=violations(s.x,s.y);
   if(v===0){spot=s;found=true;break;}
   if(v<spotViolations){spot=s;spotViolations=v;spotGap=ownGap(s);}
   else if(v===spotViolations){const gap=ownGap(s);if(gap<spotGap){spot=s;spotGap=gap;}}
  }
  placed.push(boxAt(spot.x,spot.y,label));
  return {...spot,free:found};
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

// A table kind (erd, class): one box per node with a header and a row per field, on a grid. Links run in the gutters
// between boxes, so a link never crosses a box; neighbours in one row join side to side.
const TW=176,HEAD=28,ROW=18,GUT=34;
export const tableHeight=(n:DiagramNode)=>HEAD+(n.role==='interface'?12:0)+Math.max(1,n.fields?.length??0)*ROW+8;

// boxes that link to each other sit near each other: breadth first from the first box
function tableOrder(d:Diagram):DiagramNode[]{
 const seen:string[]=[];
 for(const start of d.nodes){if(seen.includes(start.id))continue;const queue=[start.id];seen.push(start.id);
  while(queue.length){const id=queue.shift()!;for(const l of d.links){const next=l.from===id?l.to:l.to===id?l.from:null;if(next&&!seen.includes(next)){seen.push(next);queue.push(next);}}}}
 return seen.map(id=>d.nodes.find(n=>n.id===id)!);
}

export function layoutTables(d:Diagram,vertical:boolean):Layout{
 const order=tableOrder(d),cols=vertical?1:Math.min(4,Math.ceil(Math.sqrt(order.length)));
 const rows=Math.ceil(order.length/cols),gut=GUT+3*d.links.length;
 // each link's own lane in a gutter; in one column every link runs in the right gutter, so a labelled lane
 // leaves room for its label before the next lane
 const lane:number[]=[];let run=6;
 for(const l of d.links){lane.push(run);run+=3+(cols===1&&l.label?2*halfLabel(l.label)+8:0);}
 const rowH=Array.from({length:rows},(_,r)=>Math.max(...order.slice(r*cols,r*cols+cols).map(tableHeight)));
 // one column routes nothing above or left of the boxes, bar a loop over a top edge
 const top=cols===1?PAD+24:PAD+gut,rowTop=rowH.map((_,r)=>top+rowH.slice(0,r).reduce((s,h)=>s+h+gut,0));
 const left=cols===1?PAD:PAD+gut,colX=(c:number)=>left+c*(TW+gut);
 const nodes:PlacedNode[]=order.map((n,i)=>({...n,x:colX(i%cols),y:rowTop[Math.floor(i/cols)],w:TW,h:tableHeight(n),step:i}));
 const width=cols===1?left+TW+run+PAD:colX(cols)+PAD,height=rowTop[rows-1]+rowH[rows-1]+gut+PAD;
 const cellOf=new Map(order.map((n,i)=>[n.id,{c:i%cols,r:Math.floor(i/cols)}]));
 const at=new Map(nodes.map(n=>[n.id,n])),cell=(n:PlacedNode)=>cellOf.get(n.id)!;
 // each link leaves the side of its box that faces the target (the right side within one column) and enters the
 // target's facing side; the ends on one side are spread down it, ordered by where the other end sits
 const sides=d.links.map(l=>{const ca=cell(at.get(l.from)!),cb=cell(at.get(l.to)!);return {out:cb.c>=ca.c?'r':'l',into:cb.c>ca.c?'l':'r',ca,cb};});
 const ends=new Map<string,{i:number;end:'s'|'d';other:number}[]>();
 d.links.forEach((l,i)=>{if(l.from===l.to)return;
  for(const [id,side,end,other] of [[l.from,sides[i].out,'s',at.get(l.to)!.y],[l.to,sides[i].into,'d',at.get(l.from)!.y]] as const){const key=id+side;ends.set(key,[...(ends.get(key)??[]),{i,end,other}]);}});
 const portY=new Map<string,number>();
 for(const [key,list] of ends){const n=at.get(key.slice(0,-1))!;list.sort((p,q)=>p.other-q.other);list.forEach((e,k)=>portY.set(`${e.i}${e.end}`,n.y+HEAD/2+(n.h-HEAD/2-6)*k/Math.max(1,list.length)));}
 const built=d.links.map((l,i)=>{
  const a=at.get(l.from)!,b=at.get(l.to)!,{out:so,into:si,ca,cb}=sides[i],o=lane[i],step=Math.max(a.step,b.step);
  let pts:Pt[];
  // a table that points at itself loops over its own top edge, which no other link uses
  if(a===b)pts=[[a.x+a.w-48,a.y],[a.x+a.w-48,a.y-18],[a.x+a.w-16,a.y-18],[a.x+a.w-16,a.y]];
  else{
   const out=so==='r'?a.x+a.w:a.x,into=si==='l'?b.x:b.x+b.w,ya=portY.get(`${i}s`)!,yb=portY.get(`${i}d`)!;
   const gx1=out+(so==='r'?o:-o),gx2=into+(si==='l'?-o:o);
   // neighbours in one row meet in the middle of the gutter between them; a link within one column runs along its own lane
   // on the right; anything else runs along the gutter above the target's row
   if(ca.c===cb.c)pts=[[out,ya],[gx1,ya],[gx1,yb],[into,yb]];
   else if(ca.r===cb.r&&Math.abs(ca.c-cb.c)===1){const mx=(out+into)/2+(i%3-1)*4;pts=[[out,ya],[mx,ya],[mx,yb],[into,yb]];}
   else{const gy=b.y-o;pts=[[out,ya],[gx1,ya],[gx1,gy],[gx2,gy],[gx2,yb],[into,yb]];}
  }
  pts=pts.filter((p,k)=>!k||p[0]!==pts[k-1][0]||p[1]!==pts[k-1][1]);
  const long=pts.slice(1).map((p,k)=>[pts[k],p]).reduce((m,s)=>Math.hypot(s[1][0]-s[0][0],s[1][1]-s[0][1])>Math.hypot(m[1][0]-m[0][0],m[1][1]-m[0][1])?s:m);
  // in one column a label starts just right of its own lane
  const lx=(long[0][0]+long[1][0])/2+(cols===1?halfLabel(l.label)+4:0);
  return {link:l,d:'M'+pts.map(p=>`${p[0]} ${p[1]}`).join(' L'),trace:polyline(pts),lx,ly:(long[0][1]+long[1][1])/2-4,step};
 });
 const spots=placeLabels(built,nodes,width,height);
 return {width,height,steps:nodes.length,nodes:d.nodes.map(n=>at.get(n.id)!),links:built.map((b,i)=>({...b.link,d:b.d,lx:spots[i].x,ly:spots[i].y,step:b.step})),lifelines:[],frames:[]};
}

// A tree: on a wide screen the root on top and each parent centred over its children; on a phone an outline,
// one row per box, indented by depth. Links are elbows from parent to child.
export function layoutTree(d:Diagram,vertical:boolean):Layout{
 const kids=(id:string)=>d.links.filter(l=>l.from===id).map(l=>l.to);
 const root=d.nodes.find(n=>!d.links.some(l=>l.to===n.id))??d.nodes[0];
 const depth=new Map<string,number>(),slot=new Map<string,number>();let next=0;
 // depth first: an outline row, or a leaf's column, in visiting order; a parent sits over the middle of its children
 const visit=(id:string,k:number):number=>{depth.set(id,k);const cs=kids(id).filter(c=>!depth.has(c));
  if(vertical){slot.set(id,next++);cs.forEach(c=>visit(c,k+1));return slot.get(id)!;}
  if(!cs.length){slot.set(id,next++);return slot.get(id)!;}
  const at=cs.map(c=>visit(c,k+1));slot.set(id,(at[0]+at[at.length-1])/2);return slot.get(id)!;};
 visit(root.id,0);
 for(const n of d.nodes)if(!depth.has(n.id))visit(n.id,0);
 const indent=28,gapX=20,gapY=vertical?12:40;
 const nodes:PlacedNode[]=d.nodes.map(n=>{const k=depth.get(n.id)!,s=slot.get(n.id)!;
  return {...n,x:vertical?PAD+k*indent:PAD+s*(W+gapX),y:vertical?PAD+s*(H+gapY):PAD+k*(H+gapY),w:W,h:H,step:k};});
 const at=new Map(nodes.map(n=>[n.id,n]));
 const built=d.links.map(l=>{const a=at.get(l.from)!,b=at.get(l.to)!,mid=a.y+a.h+gapY/2;
  const pts:Pt[]=vertical?[[a.x+14,a.y+a.h],[a.x+14,b.y+b.h/2],[b.x,b.y+b.h/2]]:[[a.x+a.w/2,a.y+a.h],[a.x+a.w/2,mid],[b.x+b.w/2,mid],[b.x+b.w/2,b.y]];
  return {link:l,d:'M'+pts.map(p=>`${p[0]} ${p[1]}`).join(' L'),trace:polyline(pts),lx:vertical?a.x+14+halfLabel(l.label)+4:b.x+b.w/2+halfLabel(l.label)+4,ly:vertical?b.y+b.h/2-4:mid+(b.y-mid)/2+4,step:b.step};});
 const width=Math.max(...nodes.map(n=>n.x+n.w),...built.map(b=>b.lx+halfLabel(b.link.label)))+PAD,height=Math.max(...nodes.map(n=>n.y+n.h))+PAD;
 const spots=placeLabels(built,nodes,width,height);
 return {width,height,steps:Math.max(...nodes.map(n=>n.step))+1,nodes,links:built.map((b,i)=>({...b.link,d:b.d,lx:spots[i].x,ly:spots[i].y,step:b.step})),lifelines:[],frames:[]};
}

const MIN=60000,HOUR=60*MIN,DAY=24*HOUR;
const CLOCK_STEPS=[MIN,5*MIN,15*MIN,30*MIN,HOUR,3*HOUR,6*HOUR,12*HOUR,DAY,2*DAY,7*DAY,14*DAY,30*DAY,91*DAY,182*DAY,365*DAY,730*DAY,1826*DAY];
// at most `most` ticks: the smallest step from the list that fits, on its multiples
function ticksOf(min:number,max:number,steps:number[],most=6):{step:number;at:number[]}{
 const step=steps.find(s=>(max-min)/s<=most)??10**Math.ceil(Math.log10((max-min)/most)),at:number[]=[];
 const first=Math.ceil(min/step-1e-9),count=Math.floor(max/step+1e-9)-first+1;
 for(let i=0;i<count;i++)at.push((first+i)*step);
 return {step,at};
}
const DURATION_STEPS=[-3,-2,-1,0,1,2,3,4,5,6,7,8,9].flatMap(k=>[1,2,5].map(m=>m*10**k));
// times are shown in UTC, so a drawing reads the same everywhere
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function clockLabel(t:number,step:number):string{
 const d=new Date(t),iso=d.toISOString();
 return step<DAY?`${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${iso.slice(11,16)}`:iso.slice(0,10);
}
export const eventTime=(t:number)=>{const iso=new Date(t).toISOString();return t%DAY?`${iso.slice(0,10)} ${iso.slice(11,16)}`:iso.slice(0,10);};
export const duration=(ms:number)=>ms>=1000?`${+(ms/1000).toFixed(2)} s`:`${ms<1?+ms.toPrecision(2):+ms.toFixed(1)} ms`;
const linePath=(pts:Pt[])=>'M'+pts.map(p=>`${p[0]} ${p[1]}`).join(' L');
// a date alone parses as midnight UTC, the way the server reads it
const timeOf=(n:DiagramNode)=>Date.parse(n.at??'');

// A timeline puts each event on a clock. A wide screen runs time left to right, with a band for each group of
// events; a phone runs it top down in one column and names the group in the box. Boxes that would overlap are
// pushed along in time order, so a crowded moment stays readable; each box shows its exact time.
export function layoutTimeline(d:Diagram,vertical:boolean):Layout{
 const EW=vertical?180:140,EH=46,GAP=12,times=new Map(d.nodes.map(n=>[n.id,timeOf(n)]));
 const order=[...d.nodes].sort((a,b)=>times.get(a.id)!-times.get(b.id)!),rank=new Map(order.map((n,i)=>[n.id,i]));
 const min=Math.min(...times.values()),latest=Math.max(...times.values()),max=latest>min?latest:min+HOUR,{step,at:tickAt}=ticksOf(min,max,CLOCK_STEPS);
 const lanes=[...new Set(d.nodes.map(n=>n.group??''))],banded=!vertical&&lanes.some(Boolean);
 const note=(n:DiagramNode)=>[eventTime(times.get(n.id)!),vertical?n.group:undefined,n.note].filter(Boolean).join(' · ');
 const span=vertical?Math.max(420,(EH+GAP)*d.nodes.length):Math.max(560,(EW+GAP)*d.nodes.length/lanes.length);
 const top=PAD+28,start=vertical?top+4:PAD+54+EW/2,pos=(t:number)=>start+(t-min)/(max-min)*span;
 // the centre of each box along the time line, pushed clear of the box before it in its own lane, and never
 // before an earlier event in another lane, so the boxes keep their time order across the bands
 const centre=new Map<string,number>(),last=new Map<string,number>();let prev=-Infinity;
 for(const n of order){const lane=vertical?'':n.group??'',room=vertical?EH+GAP:EW+GAP;
  prev=Math.max(pos(times.get(n.id)!),(last.get(lane)??-Infinity)+room,prev);centre.set(n.id,prev);last.set(lane,prev);}
 const band=FRAME_TOP+EH+16,laneTop=(n:DiagramNode)=>top+(banded?lanes.indexOf(n.group??'')*(band+GAP)+FRAME_TOP+4:8);
 const ax=PAD+46;
 const nodes:PlacedNode[]=d.nodes.map(n=>({...n,note:note(n),w:EW,h:EH,step:rank.get(n.id)!,
  x:vertical?ax+16:centre.get(n.id)!-EW/2,y:vertical?centre.get(n.id)!:laneTop(n)}));
 const at=new Map(nodes.map(n=>[n.id,n])),right=Math.max(...nodes.map(n=>n.x+n.w));
 const built=d.links.map((l,i)=>{const a=at.get(l.from)!,b=at.get(l.to)!;
  if(vertical){const x=right+12+6*i,pts:Pt[]=[[a.x+a.w,a.y+a.h/2+4],[x,a.y+a.h/2+4],[x,b.y+b.h/2-4],[b.x+b.w,b.y+b.h/2-4]];
   return {link:l,d:linePath(pts),trace:polyline(pts),lx:x+halfLabel(l.label)+4,ly:(a.y+b.y+b.h)/2,step:Math.max(a.step,b.step)};}
  const p:Pt=[a.x+a.w,a.y+a.h/2],q:Pt=[b.x,b.y+b.h/2],c=Math.max(40,Math.abs(q[0]-p[0])/2),c1:Pt=[p[0]+c,p[1]],c2:Pt=[q[0]-c,q[1]];
  return {link:l,d:`M${p[0]} ${p[1]} C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${q[0]} ${q[1]}`,trace:bezier(p,c1,c2,q),lx:(p[0]+q[0])/2,ly:(p[1]+q[1])/2-6,step:Math.max(a.step,b.step)};});
 const labelRight=Math.max(0,...built.map(b=>b.lx+halfLabel(b.link.label)));
 const width=Math.max(right+(vertical&&built.length?12+6*built.length:0),labelRight,vertical?0:pos(max)+EW/2)+PAD;
 const height=Math.max(...nodes.map(n=>n.y+n.h),banded?top+lanes.length*(band+GAP)-GAP:0,vertical?pos(max):0)+PAD;
 const frames:Frame[]=banded?lanes.map((g,i)=>({label:g||'other',x:PAD,y:top+i*(band+GAP),w:width-2*PAD,h:band})):[];
 // a wide screen labels the ticks along the top and draws a faint line down from each; a phone draws a rail with a
 // mark at each event, whose box shows its time
 const axis:Axis=vertical?{x1:ax,y1:top,x2:ax,y2:height-PAD,ticks:order.map(n=>({x:ax,y:centre.get(n.id)!+EH/2,label:''}))}
  :{x1:PAD,y1:top-6,x2:width-PAD,y2:top-6,ticks:tickAt.map(t=>({x:pos(t),y:top-6,label:clockLabel(t,step)}))};
 const spots=placeLabels(built,nodes,width,height);
 return {width,height,steps:d.nodes.length,nodes,links:built.map((b,i)=>({...b.link,d:b.d,lx:spots[i].x,ly:spots[i].y,step:b.step})),
  lifelines:vertical?[]:tickAt.map(t=>({x:pos(t),y1:top-6,y2:height-PAD})),frames,axis};
}

// A waterfall gives each span a row, nested under its parent span, with a bar from its start to its end on a
// shared scale. The labels sit in a column on the left, indented by depth; each bar shows its length beside it.
export function layoutWaterfall(d:Diagram,vertical:boolean):Layout{
 // sized to fit a card: a phone's narrow card, or a wide screen's
 const ROWH=30,BAR=16,LW=vertical?96:170,plot=vertical?140:290,NOTE=vertical?52:60;
 const parent=new Map(d.links.map(l=>[l.to,l.from])),depth=new Map<string,number>(),order:DiagramNode[]=[];
 const visit=(n:DiagramNode,k:number)=>{if(depth.has(n.id))return;depth.set(n.id,k);order.push(n);d.links.filter(l=>l.from===n.id).forEach(l=>visit(d.nodes.find(m=>m.id===l.to)!,k+1));};
 d.nodes.filter(n=>!parent.has(n.id)).forEach(n=>visit(n,0));
 const min=Math.min(...d.nodes.map(n=>n.start??0)),max=Math.max(...d.nodes.map(n=>n.end??0)),{step,at:tickAt}=ticksOf(0,max-min,DURATION_STEPS,vertical?3:6);
 const x0=PAD+LW,pos=(t:number)=>x0+(t-min)/(max-min||1)*plot,top=PAD+28;
 const byStart=[...d.nodes].sort((a,b)=>(a.start??0)-(b.start??0)),rank=new Map(byStart.map((n,i)=>[n.id,i]));
 const nodes:PlacedNode[]=order.map((n,i)=>({...n,note:duration((n.end??0)-(n.start??0)),x:pos(n.start??0),w:Math.max(3,pos(n.end??0)-pos(n.start??0)),
  y:top+i*ROWH+(ROWH-BAR)/2,h:BAR,step:rank.get(n.id)!,labelX:PAD+depth.get(n.id)!*12}));
 const at=new Map(nodes.map(n=>[n.id,n]));
 // a link drops from the start of the parent bar to the child's row
 const built=d.links.map(l=>{const a=at.get(l.from)!,b=at.get(l.to)!,x=a.x+2,pts:Pt[]=[[x,a.y+a.h],[x,b.y+b.h/2],[b.x,b.y+b.h/2]];
  return {link:l,d:linePath(pts),trace:polyline(pts),lx:b.x-halfLabel(l.label)-6,ly:b.y-2,step:b.step};});
 const width=x0+plot+NOTE+PAD,height=top+order.length*ROWH+PAD;
 const digits=Math.max(1,Math.ceil(-Math.log10(step)));
 const label=(t:number)=>step>=1000?`${+(t/1000).toFixed(2)} s`:`${+t.toFixed(digits)} ms`;
 const spots=placeLabels(built,nodes,width,height);
 return {width,height,steps:d.nodes.length,nodes,links:built.map((b,i)=>({...b.link,d:b.d,lx:spots[i].x,ly:spots[i].y,step:b.step})),
  lifelines:tickAt.map(t=>({x:pos(min+t),y1:top-6,y2:height-PAD})),frames:[],axis:{x1:x0,y1:top-6,x2:x0+plot,y2:top-6,ticks:tickAt.map(t=>({x:pos(min+t),y:top-6,label:label(t)}))}};
}

export function layoutDiagram(d:Diagram,vertical:boolean):Layout{
 if(d.kind==='sequence')return layoutSequence(d);
 if(d.kind==='timeline')return layoutTimeline(d,vertical);
 if(d.kind==='waterfall')return layoutWaterfall(d,vertical);
 if(d.kind==='erd'||d.kind==='class')return layoutTables(d,vertical);
 if(d.kind==='tree')return layoutTree(d,vertical);
 return layoutFlow(d,vertical);
}

// The boxes a choice touches, and the arrows between two of them; empty when the crew gave no path for it.
export function choiceMarks(d:Diagram,choice:number|null|undefined):{nodes:Set<string>;links:Set<number>}|null{
 const path=choice==null?undefined:d.choice_paths?.[choice];
 if(!path?.length)return null;
 const between=(a:string,b:string)=>d.links.flatMap((l,i)=>l.from===a&&l.to===b?[i]:[]);
 const steps=path.slice(1).map((to,k)=>[path[k],to]);
 return {nodes:new Set(path),links:new Set(steps.flatMap(([a,b])=>{const forward=between(a,b);return forward.length?forward:between(b,a);}))};
}

export const nodeRoles:Record<string,string>={start:'start',step:'step',check:'check',risk:'risk',end:'end',outside:'outside the lane',store:'data store',wait:'waiting',interface:'interface',abstract:'abstract'};
export const linkRoles:Record<string,string>={main:'main path',branch:'branch',error:'on failure',back:'loops back','one-one':'one to one','one-many':'one to many','many-many':'many to many',inherits:'inherits',realizes:'realizes',composes:'is made of',uses:'uses'};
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

// The card's live motion, in seconds. The card's CSS and the WebM save both read these, so the video plays
// what the card plays: each step fades in and rises a few pixels, then a running path moves its dashes
// a few times and rests.
export const MOTION={gap:.55,fade:.45,rise:3,run:1.1,runs:3,dash:24,dim:.28};
const clamp=(x:number)=>Math.min(1,Math.max(0,x));
// CSS ease-out, cubic-bezier(0,0,.58,1): find the curve point at time x by halving, then read its height
function easeOut(x:number):number{
 const at=(u:number,a:number,b:number)=>3*(1-u)*(1-u)*u*a+3*(1-u)*u*u*b+u*u*u;
 if(x<=0||x>=1)return x;
 let lo=0,hi=1;
 for(let i=0;i<24;i++){const mid=(lo+hi)/2;if(at(mid,0,.58)<x)lo=mid;else hi=mid;}
 return at((lo+hi)/2,0,1);
}
// One part of the drawing at time t: how visible it is, how far below its place it is,
// and, while its path runs, the dash offset (null at rest).
export function motionAt(t:number,step:number,runs:boolean):{opacity:number;rise:number;dash:number|null}{
 const shown=easeOut(clamp((t-step*MOTION.gap)/MOTION.fade)),from=step*MOTION.gap+MOTION.fade,ran=(t-from)/MOTION.run;
 return {opacity:shown,rise:MOTION.rise*(1-shown),dash:runs&&ran>=0&&ran<MOTION.runs?-MOTION.dash*(ran%1):null};
}
// When that part comes to rest: the end of one full cycle is the latest of these.
export const motionEnd=(step:number,runs:boolean)=>step*MOTION.gap+MOTION.fade+(runs?MOTION.run*MOTION.runs:0);
