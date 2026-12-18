// An ask's drawing (ADR 0007): where its boxes and arrows go, and in which step each one appears.
// Pure layout, no DOM, so the tests can check it.
export type DiagramField={name:string;type?:string;key?:string};
export type DiagramNode={id:string;label:string;note?:string;role?:string;group?:string;fields?:DiagramField[]};
export type DiagramLink={from:string;to:string;label?:string;role?:string};
export type DiagramKind='flow'|'sequence'|'architecture'|'dataflow'|'lifecycle'|'erd'|'class'|'tree';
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
   // neighbours in one row meet in the middle of the gutter between them; anything else runs along the gutter above the target's row
   // in one column, out to the link's own lane on the right, along it, and back in
   if(cols===1)pts=[[out,ya],[gx1,ya],[gx1,yb],[into,yb]];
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

export function layoutDiagram(d:Diagram,vertical:boolean):Layout{
 if(d.kind==='sequence')return layoutSequence(d);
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
