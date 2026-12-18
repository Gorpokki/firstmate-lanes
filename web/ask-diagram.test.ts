import {expect,spyOn,test} from 'bun:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {choiceMarks,layoutDiagram,legendOf,motionAt,motionEnd,MOTION,wrap,type Diagram} from './ask-diagram';
import {AskDiagram,saveImage,saveWebm} from './AskDiagram';
import {neighbour,shownItem,type SittingItem} from './sitting';
import type {Ask,Lane} from './stations';

const flow:Diagram={kind:'flow',title:'Two routes',nodes:[{id:'start',label:'Request',role:'start'},{id:'fast',label:'Fast path',note:'no cache'},{id:'safe',label:'Safe path',role:'check'},{id:'done',label:'Reply',role:'end'}],links:[{from:'start',to:'fast',role:'main'},{from:'start',to:'safe',label:'on error',role:'branch'},{from:'fast',to:'done',role:'main'},{from:'safe',to:'done'},{from:'done',to:'start',label:'retry',role:'back'}],choice_paths:[['start','fast','done'],['start','safe','done']]};
const sequence:Diagram={kind:'sequence',nodes:[{id:'board',label:'Board'},{id:'home',label:'Home'}],links:[{from:'board',to:'home',label:'answers'},{from:'home',to:'home',label:'checks'},{from:'home',to:'board',label:'result'}]};
const shortcut:Diagram={kind:'flow',nodes:[{id:'start',label:'Start'},{id:'cache',label:'Cache'},{id:'done',label:'Done'}],links:[{from:'start',to:'cache'},{from:'cache',to:'done'},{from:'start',to:'done'}],choice_paths:[['start','cache','done'],['start','done']]};
const looped:Diagram={kind:'flow',nodes:[{id:'a',label:'Start'},{id:'b',label:'Retry me'},{id:'c',label:'Done'}],links:[{from:'a',to:'a',label:'retry until it passes'},{from:'a',to:'b'},{from:'b',to:'c'},{from:'c',to:'a',label:'loops back on failure'}]};
const wide:Diagram={kind:'flow',nodes:[{id:'a',label:'Request'},{id:'n',label:'North'},{id:'s',label:'South'},{id:'z',label:'Arrive'}],links:[{from:'a',to:'n'},{from:'a',to:'s'},{from:'n',to:'z'},{from:'s',to:'z'},{from:'z',to:'a',label:'loops back on failure',role:'back'}]};
const fan:Diagram={kind:'flow',nodes:[{id:'a',label:'Ask'},{id:'b',label:'Plan'},{id:'c',label:'Check'},{id:'d',label:'Fix'}],links:[{from:'a',to:'b'},{from:'b',to:'c'},{from:'b',to:'d'},{from:'c',to:'a',label:'retry later',role:'back'},{from:'d',to:'a',label:'give up and restart',role:'back'}]};
const selfRow:Diagram={kind:'flow',nodes:[{id:'a',label:'Ask'},{id:'b',label:'South'},{id:'c',label:'North'}],links:[{from:'a',to:'b',label:'in bad weather'},{from:'a',to:'c'},{from:'c',to:'c',label:'retry until it passes'},{from:'c',to:'a',label:'loops back on failure',role:'back'}]};
const branches:Diagram={kind:'flow',nodes:[{id:'a',label:'Review'},{id:'b',label:'Ship'},{id:'c',label:'Revise'}],links:[{from:'a',to:'b',label:'when it is approved'},{from:'a',to:'c',label:'when it is rejected'}]};
const selfAfter:Diagram={kind:'flow',nodes:[{id:'build',label:'Build'},{id:'test',label:'Test'}],links:[{from:'build',to:'test',label:'when the build passes'},{from:'test',to:'test',label:'retry'}]};
const retries:Diagram={kind:'flow',nodes:[{id:'a',label:'Start'},{id:'b',label:'Work'},{id:'c',label:'Check'},{id:'d',label:'Done'}],links:[{from:'a',to:'b'},{from:'a',to:'c',label:'to c fallback'},{from:'b',to:'d'},{from:'c',to:'d'},{from:'d',to:'a',label:'retry later',role:'back'},{from:'c',to:'a',label:'give up',role:'back'}]};
const outerLane:Diagram={kind:'flow',nodes:[{id:'n0',label:'Start'},{id:'n1',label:'Review'},{id:'n2',label:'Ship'},{id:'n3',label:'Revise'},{id:'n4',label:'Hold'},{id:'n5',label:'Done'}],links:[{from:'n0',to:'n1'},{from:'n0',to:'n2',label:'when approved'},{from:'n3',to:'n5'},{from:'n4',to:'n5',label:'hold'},{from:'n1',to:'n2',label:'fallback'},{from:'n1',to:'n3'}]};
const skips:Diagram={kind:'flow',nodes:[{id:'a',label:'A'},{id:'b',label:'B'},{id:'c',label:'C'},{id:'d',label:'D'}],links:[{from:'a',to:'b'},{from:'b',to:'c'},{from:'c',to:'d'},{from:'a',to:'d',label:'shortcut'},{from:'b',to:'d',label:'mid skip'}]};
const twoBacks:Diagram={kind:'flow',nodes:[{id:'n0',label:'Start'},{id:'n1',label:'Review'},{id:'n2',label:'Ship'},{id:'n3',label:'Revise'},{id:'n4',label:'Hold'},{id:'n5',label:'Done'}],links:[{from:'n2',to:'n2'},{from:'n1',to:'n1'},{from:'n1',to:'n3',label:'skip'},{from:'n4',to:'n2',label:'loops back on failure'},{from:'n2',to:'n4',label:'retry'},{from:'n2',to:'n0'},{from:'n3',to:'n5'},{from:'n5',to:'n1',label:'give up and restart'}]};
// the new kinds, synthetic: a three-group system, a pipeline with stores, and states with a retry
const system:Diagram={kind:'architecture',title:'Example shop',nodes:[{id:'user',label:'Shopper',role:'outside'},{id:'web',label:'Web app',group:'Front end'},{id:'api',label:'Orders API',group:'Back end'},{id:'pay',label:'Payments',group:'Back end'},{id:'db',label:'Orders store',role:'store',group:'Data'}],links:[{from:'user',to:'web',label:'browses'},{from:'web',to:'api',role:'main'},{from:'api',to:'pay',label:'charges'},{from:'api',to:'db',role:'main'},{from:'pay',to:'web',label:'receipt',role:'back'}],choice_paths:[['user','web','api','db']]};
const pipeline:Diagram={kind:'dataflow',nodes:[{id:'events',label:'Click events',role:'start'},{id:'clean',label:'Clean and join'},{id:'lake',label:'Raw store',role:'store'},{id:'report',label:'Weekly report',role:'end'}],links:[{from:'events',to:'clean',label:'json'},{from:'events',to:'lake',label:'raw copy'},{from:'clean',to:'report',label:'rows'}]};
const states:Diagram={kind:'lifecycle',nodes:[{id:'new',label:'Queued',role:'start'},{id:'run',label:'Running'},{id:'hold',label:'Waiting for review',role:'wait'},{id:'done',label:'Shipped',role:'end'},{id:'fail',label:'Failed',role:'risk'}],links:[{from:'new',to:'run',label:'picked up'},{from:'run',to:'hold',label:'tests pass'},{from:'run',to:'fail',label:'error',role:'error'},{from:'hold',to:'done',label:'approved'},{from:'fail',to:'new',label:'retry',role:'back'}]};
const graphKinds=[system,pipeline,states];
// table and tree kinds, synthetic: four tables, four classes, a seven-box tree
const tables:Diagram={kind:'erd',title:'Example orders',nodes:[{id:'customer',label:'customers',fields:[{name:'id',type:'int',key:'pk'},{name:'email',type:'text',key:'uk'},{name:'name',type:'text'}]},{id:'order',label:'orders',fields:[{name:'id',type:'int',key:'pk'},{name:'customer_id',type:'int',key:'fk'},{name:'placed_at',type:'timestamp'}]},{id:'line',label:'order_lines',fields:[{name:'order_id',type:'int',key:'pk fk'},{name:'item_id',type:'int',key:'pk fk'},{name:'count',type:'int'}]},{id:'item',label:'items',fields:[{name:'id',type:'int',key:'pk'},{name:'title',type:'text'}]}],links:[{from:'customer',to:'order',label:'places',role:'one-many'},{from:'order',to:'line',role:'one-many'},{from:'item',to:'line',role:'one-many'},{from:'customer',to:'item',label:'saves',role:'many-many'}],choice_paths:[['customer','order','line']]};
const classes:Diagram={kind:'class',nodes:[{id:'pay',label:'Payment',role:'interface',fields:[{name:'charge(amount)',type:'Receipt'}]},{id:'card',label:'CardPayment',fields:[{name:'number',type:'string'},{name:'charge(amount)',type:'Receipt'}]},{id:'base',label:'BasePayment',role:'abstract',fields:[{name:'log(entry)'}]},{id:'receipt',label:'Receipt',fields:[{name:'total',type:'number'}]}],links:[{from:'card',to:'pay',role:'realizes'},{from:'card',to:'base',role:'inherits'},{from:'card',to:'receipt',label:'returns',role:'uses'},{from:'receipt',to:'base',role:'composes'}]};
const parts:Diagram={kind:'tree',title:'Example repository',nodes:[{id:'root',label:'repository',role:'start'},{id:'web',label:'web'},{id:'go',label:'server'},{id:'docs',label:'docs'},{id:'ui',label:'cards'},{id:'draw',label:'drawing'},{id:'adr',label:'decisions'}],links:[{from:'root',to:'web'},{from:'root',to:'go'},{from:'root',to:'docs'},{from:'web',to:'ui'},{from:'web',to:'draw',label:'layout'},{from:'docs',to:'adr'}]};
const boxKinds=[tables,classes,parts];
// time kinds, synthetic: release events in two groups, and the spans of one request
const events:Diagram={kind:'timeline',title:'Example release',nodes:[{id:'cut',label:'Branch cut',at:'2026-03-02',group:'release'},{id:'build',label:'Build passes',at:'2026-03-02T15:30:00Z',group:'release'},{id:'bug',label:'Bug found',at:'2026-03-04T09:00:00Z',group:'support',role:'risk'},{id:'fix',label:'Fix merged',at:'2026-03-05T11:00:00Z',group:'release'},{id:'ship',label:'Shipped',at:'2026-03-09',group:'release',role:'end'}],links:[{from:'bug',to:'fix',label:'fixed by'}],choice_paths:[['bug','fix','ship']]};
const spans:Diagram={kind:'waterfall',title:'Example request',nodes:[{id:'req',label:'GET /orders',start:0,end:240},{id:'auth',label:'check token',start:4,end:22},{id:'db',label:'query orders',start:25,end:180},{id:'rows',label:'read rows',start:30,end:150},{id:'render',label:'render page',start:182,end:236}],links:[{from:'req',to:'auth'},{from:'req',to:'db'},{from:'db',to:'rows'},{from:'req',to:'render'}]};
const timeKinds=[events,spans];

test('a flow lays out by longest path; a back link does not push its target, and every box stays inside the drawing',()=>{
 for(const vertical of [false,true]){
  const layout=layoutDiagram(flow,vertical),at=(id:string)=>layout.nodes.find(n=>n.id===id)!;
  expect(['start','fast','safe','done'].map(id=>at(id).step)).toEqual([0,1,1,2]);
  expect(layout.steps).toBe(3);
  const along=vertical?'y':'x';
  expect(at('start')[along]).toBeLessThan(at('fast')[along]);
  expect(at('fast')[along]).toBeLessThan(at('done')[along]);
  for(const n of layout.nodes){expect(n.x).toBeGreaterThanOrEqual(0);expect(n.y).toBeGreaterThanOrEqual(0);expect(n.x+n.w).toBeLessThanOrEqual(layout.width);expect(n.y+n.h).toBeLessThanOrEqual(layout.height);}
  expect(layout.links.every(l=>l.d.startsWith('M'))).toBe(true);
 }
 // an unmarked cycle is broken too, so layering ends
 const cycle=layoutDiagram({kind:'flow',nodes:[{id:'a',label:'A'},{id:'b',label:'B'}],links:[{from:'a',to:'b'},{from:'b',to:'a'}]},false);
 expect(cycle.nodes.map(n=>n.step)).toEqual([0,1]);
});

test('a self-loop and a back link are drawn inside the drawing, so no part is clipped',()=>{
 for(const vertical of [false,true]){
  const layout=layoutDiagram(looped,vertical);
  for(const link of layout.links){
   const numbers=link.d.match(/-?\d+(\.\d+)?/g)!.map(Number);
   for(let i=0;i<numbers.length;i+=2){
    expect(numbers[i]).toBeGreaterThanOrEqual(0);expect(numbers[i]).toBeLessThanOrEqual(layout.width);
    expect(numbers[i+1]).toBeGreaterThanOrEqual(0);expect(numbers[i+1]).toBeLessThanOrEqual(layout.height);
   }
   if(link.label){const half=link.label.length*6.5/2;expect(link.lx-half).toBeGreaterThanOrEqual(0);expect(link.lx+half).toBeLessThanOrEqual(layout.width);expect(link.ly-10).toBeGreaterThanOrEqual(0);expect(link.ly).toBeLessThanOrEqual(layout.height);}
  }
 }
});

test('a back link in a vertical flow goes round every box, so its label is never drawn over a box',()=>{
 // two boxes side by side in the middle layer: the return arrow from the last box to the first must clear both
 const layout=layoutDiagram(wide,true),link=layout.links[4],half=link.label!.length*6.5/2;
 // the label's box (about 12px high above its baseline) overlaps no node box
 for(const n of layout.nodes){const overlaps=link.lx+half>n.x&&link.lx-half<n.x+n.w&&link.ly>n.y&&link.ly-12<n.y+n.h;expect(overlaps).toBe(false);}
 expect(link.lx+half).toBeLessThanOrEqual(layout.width);
});

// the drawn curve, sampled: M and L points, and C curves at 40 steps each
function sampled(path:string):[number,number][]{
 const out:[number,number][]=[];let cur:[number,number]=[0,0];
 for(const seg of path.match(/[MLC][^MLC]*/g)!){
  const n=seg.slice(1).trim().split(/\s+/).map(Number),pts:[number,number][]=[];
  for(let i=0;i<n.length;i+=2)pts.push([n[i],n[i+1]]);
  if(seg[0]==='M'){cur=pts[0];out.push(cur);continue;}
  const end=pts[pts.length-1],[c1,c2]=seg[0]==='C'?[pts[0],pts[1]]:[cur,cur];
  for(let s=1;s<=40;s++){const t=s/40,m=1-t;out.push([0,1].map(k=>m*m*m*cur[k]+3*m*m*t*c1[k]+3*m*t*t*c2[k]+t*t*t*end[k]) as [number,number]);}
  cur=end;
 }
 return out;
}

test('no arrow runs through a box it does not join, in either orientation',()=>{
 for(const diagram of [flow,shortcut,looped,wide,...graphKinds,...boxKinds]){
  for(const vertical of [false,true]){
   const layout=layoutDiagram(diagram,vertical);
   const crossings=layout.links.flatMap(link=>{const ends=new Set([link.from,link.to]);return sampled(link.d).flatMap(([x,y])=>layout.nodes.filter(n=>!ends.has(n.id)&&x>n.x+1&&x<n.x+n.w-1&&y>n.y+1&&y<n.y+n.h-1).map(n=>`${link.from}->${link.to} through ${n.id}`));});
   expect(crossings).toEqual([]);
  }
 }
});

test('every link label sits inside the drawing, clear of every box and of every other label, in either orientation',()=>{
 for(const diagram of [flow,looped,wide,selfRow,fan,branches,selfAfter,retries,skips,outerLane,...graphKinds,...boxKinds]){
  for(const vertical of [false,true]){
   const layout=layoutDiagram(diagram,vertical),rect=(link:(typeof layout.links)[number])=>{const half=link.label!.length*6.5/2;return {left:link.lx-half,right:link.lx+half,top:link.ly-10,bottom:link.ly+3};};
   const labelled=layout.links.filter(l=>l.label);
   for(const link of labelled){
    const {left,right,top,bottom}=rect(link);
    expect(left>=0&&right<=layout.width&&top>=0&&bottom<=layout.height).toBe(true);
    expect(layout.nodes.filter(n=>right>n.x&&left<n.x+n.w&&bottom>n.y&&top<n.y+n.h).map(n=>n.id)).toEqual([]);
   }
   labelled.forEach((p,i)=>labelled.slice(i+1).forEach(q=>{const a=rect(p),b=rect(q);expect(a.right>b.left&&a.left<b.right&&a.bottom>b.top&&a.top<b.bottom).toBe(false);}));
   labelled.forEach(p=>{const a=rect(p);layout.links.filter(q=>q!==p).forEach(q=>expect(sampled(q.d).filter(([x,y])=>x>a.left&&x<a.right&&y>a.top&&y<a.bottom)).toEqual([]));});
  }
 }
});

test('every label sits nearer its own arrow than any other arrow, in either orientation',()=>{
 for(const diagram of [flow,shortcut,looped,wide,selfRow,fan,branches,selfAfter,retries,skips,outerLane,twoBacks,...graphKinds,...boxKinds]){
  for(const vertical of [false,true]){
   const layout=layoutDiagram(diagram,vertical),paths=layout.links.map(link=>sampled(link.d));
   layout.links.forEach((link,i)=>{
    if(!link.label)return;
    const nearest=paths.flatMap((p,j)=>p.map(([x,y])=>({j,d:Math.hypot(x-link.lx,y-link.ly)}))).reduce((a,b)=>b.d<a.d?b:a).j;
    expect(`${link.from}->${link.to} ${link.label} nearest ${nearest}`).toBe(`${link.from}->${link.to} ${link.label} nearest ${i}`);
   });
  }
 }
});

// 400 random flows from a fixed seed: any number of boxes, links in any direction (back links and self-loops too),
// and most links labelled. A label nearer another arrow than its own reads as that arrow's label: none may be.
test('in 400 random flows no label sits nearer another arrow than its own, on a phone or a wide screen',()=>{
 const words=['retry','on error','when approved','give up','fallback','skip','loops back on failure','hold','next','checks'];
 for(const vertical of [true,false]){
  let seed=1,labels=0;const wrong:string[]=[];
  const r=()=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};
  for(let k=0;k<400;k++){
   const n=3+Math.floor(r()*5),links=new Map<string,{from:string;to:string;label?:string}>();
   for(let m=2+Math.floor(r()*7);m>0;m--){const from=`n${Math.floor(r()*n)}`,to=`n${Math.floor(r()*n)}`,label=r()<.6?words[Math.floor(r()*words.length)]:undefined;if(!links.has(`${from}>${to}`))links.set(`${from}>${to}`,{from,to,...(label?{label}:{})});}
   const layout=layoutDiagram({kind:'flow',nodes:Array.from({length:n},(_,i)=>({id:`n${i}`,label:`Box ${i}`})),links:[...links.values()]},vertical),paths=layout.links.map(link=>sampled(link.d));
   layout.links.forEach((link,i)=>{
    if(!link.label)return;
    labels++;
    const nearest=paths.flatMap((p,j)=>p.map(([x,y])=>({j,d:Math.hypot(x-link.lx,y-link.ly)}))).reduce((a,b)=>b.d<a.d?b:a).j;
    if(nearest!==i)wrong.push(`diagram ${k}: ${link.from}->${link.to} ${link.label}`);
   });
  }
  expect(labels).toBeGreaterThan(1000);
  expect(wrong).toEqual([]);
 }
});

test('every arrow attaches at its own point and no two arrows lie on top of each other',()=>{
 // a tree's children share their parent's trunk on purpose, so the tree is left out here
 for(const diagram of [flow,shortcut,looped,wide,fan,retries,skips,...graphKinds,tables,classes]){
  for(const vertical of [false,true]){
   const paths=layoutDiagram(diagram,vertical).links.map(link=>sampled(link.d));
   const ends=paths.flatMap(p=>[p[0],p[p.length-1]]);
   for(let i=0;i<ends.length;i++)for(let j=i+1;j<ends.length;j++)expect(Math.hypot(ends[i][0]-ends[j][0],ends[i][1]-ends[j][1])).toBeGreaterThan(1);
   // a crossing touches one or two sample points; running along another arrow touches a stretch of them
   paths.forEach((p,i)=>paths.slice(i+1).forEach(q=>expect(p.filter(([x,y])=>q.some(([s,t])=>Math.abs(x-s)<0.5&&Math.abs(y-t)<0.5)).length).toBeLessThanOrEqual(2)));
  }
 }
});

test('a sequence keeps its long message labels inside the drawing, a self-loop on the last participant included',()=>{
 const messages:Diagram={kind:'sequence',nodes:[{id:'board',label:'Board'},{id:'home',label:'Home'}],links:[{from:'board',to:'home',label:'loops back on failure'},{from:'home',to:'home',label:'retry until it passes'}]};
 const layout=layoutDiagram(messages,true);
 for(const link of layout.links){const half=link.label!.length*6.5/2;expect(link.lx-half).toBeGreaterThanOrEqual(0);expect(link.lx+half).toBeLessThanOrEqual(layout.width);}
});

test('a sequence has one column per participant and one step per message, in order',()=>{
 const layout=layoutDiagram(sequence,true);
 expect(layout.steps).toBe(4);
 expect(layout.lifelines.length).toBe(2);
 expect(layout.links.map(l=>l.step)).toEqual([1,2,3]);
 expect(layout.nodes[0].x).toBeLessThan(layout.nodes[1].x);
});

test('a choice marks its path; a choice without one marks nothing',()=>{
 const marks=choiceMarks(flow,1)!;
 expect([...marks.nodes]).toEqual(['start','safe','done']);
 expect([...marks.links]).toEqual([1,3]);
 expect(choiceMarks(flow,null)).toBeNull();
 expect(choiceMarks(flow,3)).toBeNull();
 expect(choiceMarks(sequence,0)).toBeNull();
});

test('a choice marks only the arrows between neighbouring steps of its ordered path, never a shortcut',()=>{
 expect([...choiceMarks(shortcut,0)!.links]).toEqual([0,1]);
 expect([...choiceMarks(shortcut,1)!.links]).toEqual([2]);
 const withBack:Diagram={...shortcut,links:[...shortcut.links,{from:'done',to:'start',label:'retry',role:'back'}]};
 expect([...choiceMarks(withBack,0)!.links]).toEqual([0,1]);
 expect([...choiceMarks(withBack,1)!.links]).toEqual([2]);
 const reply:Diagram={kind:'sequence',nodes:[{id:'start',label:'Start'},{id:'done',label:'Done'}],links:[{from:'done',to:'start',label:'reply'}],choice_paths:[['start','done']]};
 expect([...choiceMarks(reply,0)!.links]).toEqual([0]);
});

test('the legend names only the roles used, and long labels wrap to two lines',()=>{
 expect(legendOf(flow).map(item=>item.words)).toEqual(['start','check','end','main path','branch','loops back']);
 expect(legendOf(sequence)).toEqual([]);
 expect(wrap('Keep the notes in one plain file')).toEqual(['Keep the notes in','one plain file']);
 const long=wrap('one two three four five six seven eight nine ten');
 expect(long.length).toBe(2);
 expect(long[1].endsWith('…')).toBe(true);
});

test('the card drawing renders its boxes, arrows, legend and controls, and marks the hovered choice',()=>{
 const html=renderToStaticMarkup(createElement(AskDiagram,{diagram:flow,choice:0}));
 for(const text of ['Two routes','Request','Fast path','no cache','on error','main path','loops back','aria-pressed','step','save svg'])expect(html).toContain(text);
 expect(html).toContain('marked');
 expect(html.match(/class="[^"]*dg-dim/g)?.length).toBe(6); // the safe box, the three arrows and the two labels that are not on the path
 expect(renderToStaticMarkup(createElement(AskDiagram,{diagram:flow}))).not.toMatch(/class="[^"]*dg-dim/);
 expect(html).not.toMatch(/<(script|foreignObject)\b/);
});

test('a note too long for its box shows its first line with an ellipsis, so a cut is visible',()=>{
 const noted:Diagram={kind:'flow',nodes:[{id:'a',label:'Ship',note:'only after the security review passes and the captain signs off'}],links:[]};
 const html=renderToStaticMarkup(createElement(AskDiagram,{diagram:noted}));
 expect(html).toContain('>only after the security…</text>');
 expect(html).not.toContain('>review passes');
});

test('back and next move between the cards of a sitting and change no answer',()=>{
 const ask=(key:string):Ask=>({key,form:'choice',question:key,reason:'r',choices:[{label:'A',effect:'a'},{label:'B',effect:'b'}],effort:'quick',asked:'2026-01-01T00:00:00Z',answerable:true});
 const lane={id:'l',name:'l',home:'main',secondMate:'',state:'needs you',now:'',asks:[]} as Lane;
 const sit:SittingItem[]=['one','two','three'].map((key,round)=>({lane,ask:ask(key),ref:key,round}));
 const answers={one:{lane:'l',key:'one',kind:'choice' as const,choice:0,asked:''}};
 expect(shownItem(sit,answers,null)?.ref).toBe('two');
 expect(shownItem(sit,answers,'one')?.ref).toBe('one');
 expect(shownItem(sit,answers,'gone')?.ref).toBe('two');
 expect(neighbour(sit,sit[1],-1)?.ref).toBe('one');
 expect(neighbour(sit,sit[1],1)?.ref).toBe('three');
 expect(neighbour(sit,sit[0],-1)).toBeUndefined();
 expect(neighbour(sit,sit[2],1)).toBeUndefined();
 expect(neighbour(sit,undefined,-1)?.ref).toBe('three');
});

test('an architecture puts each group in its own frame, and the frames never overlap, in either orientation',()=>{
 for(const vertical of [false,true]){
  const layout=layoutDiagram(system,vertical),at=(id:string)=>layout.nodes.find(n=>n.id===id)!;
  expect(layout.frames.map(f=>f.label)).toEqual(['Front end','Back end','Data']);
  // groups take layers in the order they first appear, and a group's own links set its inner order;
  // the shopper has no group and no frame
  expect(['user','web','api','pay','db'].map(id=>at(id).step)).toEqual([0,1,2,3,4]);
  for(const f of layout.frames){
   expect(f.x>=0&&f.y>=0&&f.x+f.w<=layout.width&&f.y+f.h<=layout.height).toBe(true);
   for(const n of layout.nodes){const inside=n.x>=f.x&&n.y>=f.y&&n.x+n.w<=f.x+f.w&&n.y+n.h<=f.y+f.h;expect(inside).toBe(n.group===f.label);}
  }
  layout.frames.forEach((a,i)=>layout.frames.slice(i+1).forEach(b=>expect(a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h).toBe(false)));
 }
 expect(layoutDiagram(flow,false).frames).toEqual([]);
});

test('an ungrouped box after a group is drawn after that group, in both orientations',()=>{
 const shop:Diagram={kind:'architecture',nodes:[{id:'user',label:'Shopper'},{id:'web',label:'Web app',group:'Front end'},{id:'api',label:'Orders API',group:'Back end'},{id:'bank',label:'Card network'}],links:[{from:'user',to:'web'},{from:'web',to:'api'},{from:'api',to:'bank'}]};
 for(const vertical of [false,true]){
  const layout=layoutDiagram(shop,vertical),step=(id:string)=>layout.nodes.find(n=>n.id===id)!.step;
  expect(['user','web','api','bank'].map(step)).toEqual([0,1,2,3]);
  expect(layout.steps).toBe(4);
 }
});

test('a data flow runs every arrow while live; a lifecycle rings its end state; a store is drawn as a drum',()=>{
 const data=renderToStaticMarkup(createElement(AskDiagram,{diagram:pipeline}));
 expect(data.match(/class="dg-s dg-flow"/g)?.length).toBe(3);
 expect(data).toContain('Data flow');
 expect(data).toContain('data store');
 expect(data).toMatch(/<path d="M[^"]*A75 7 0 0 1/);
 const life=renderToStaticMarkup(createElement(AskDiagram,{diagram:states}));
 // the end box has its own outline plus an inner ring
 expect(life.match(/<rect[^>]*fill="none"[^>]*stroke-width="1"/g)?.length).toBe(1);
 expect(life).toContain('waiting');
 const arch=renderToStaticMarkup(createElement(AskDiagram,{diagram:system,choice:0}));
 for(const text of ['Front end','Back end','Data','save png'])expect(arch).toContain(text);
});

test('a picture the browser cannot load reports the failure to the card instead of saving another format',()=>{
 const real=globalThis.Image,createURL=URL.createObjectURL;
 let blobs=0;
 globalThis.Image=class{onload:(()=>void)|null=null;onerror:(()=>void)|null=null;set src(_:string){this.onerror?.();}} as unknown as typeof Image;
 URL.createObjectURL=()=>(blobs++,'blob:none');
 try{let failed=0;saveImage('<svg/>',10,10,'diagram.png','image/png',()=>failed++);expect(failed).toBe(1);expect(blobs).toBe(0);}
 finally{globalThis.Image=real;URL.createObjectURL=createURL;}
});

test('the video plays the card motion: each step fades in, a running path moves only during its runs, and the cycle ends when the last part rests',()=>{
 expect(motionAt(0,0,false)).toEqual({opacity:0,rise:MOTION.rise,dash:null});
 // step 2 waits two gaps, then fades in over one fade; ease-out is past halfway at the midpoint
 expect(motionAt(2*MOTION.gap,2,false).opacity).toBe(0);
 expect(motionAt(2*MOTION.gap+MOTION.fade/2,2,false).opacity).toBeGreaterThan(.5);
 const shown=motionAt(2*MOTION.gap+MOTION.fade,2,true);
 expect(shown.opacity).toBeCloseTo(1);expect(shown.rise).toBeCloseTo(0);expect(shown.dash).toBeCloseTo(0);
 // half a run in, the dashes have moved half the way; after the last run the path is solid again
 expect(motionAt(MOTION.fade+MOTION.run/2,0,true).dash).toBeCloseTo(-MOTION.dash/2);
 expect(motionAt(motionEnd(0,true),0,true).dash).toBeNull();
 expect(motionAt(MOTION.fade+MOTION.run/2,0,false).dash).toBeNull();
 // the card's CSS timing before the video: .55 s gap, .45 s fade, 1.1 s run three times
 expect([MOTION.gap,MOTION.fade,MOTION.run,MOTION.runs]).toEqual([.55,.45,1.1,3]);
 expect(motionEnd(3,false)).toBeCloseTo(2.1);
 expect(motionEnd(3,true)).toBeCloseTo(5.4);
 // without a browser that records and encodes, the card offers only the formats every browser saves
 const html=renderToStaticMarkup(createElement(AskDiagram,{diagram:flow}));
 for(const text of ['save svg','save png','save jpeg'])expect(html).toContain(text);
 for(const text of ['save webp','save webm'])expect(html).not.toContain(text);
});

test('a table kind draws each table on a grid with a row per field; every box stays inside the drawing',()=>{
 for(const diagram of [tables,classes])for(const vertical of [false,true]){
  const layout=layoutDiagram(diagram,vertical);
  for(const n of layout.nodes){expect(n.x>=0&&n.y>=0&&n.x+n.w<=layout.width&&n.y+n.h<=layout.height).toBe(true);expect(n.h).toBeGreaterThanOrEqual(28+Math.max(1,n.fields?.length??0)*18);}
  layout.nodes.forEach((a,i)=>layout.nodes.slice(i+1).forEach(b=>expect(a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h).toBe(false)));
  // a phone puts the tables in one column, so each stays readable
  if(vertical)expect(new Set(layout.nodes.map(n=>n.x)).size).toBe(1);
 }
 const html=renderToStaticMarkup(createElement(AskDiagram,{diagram:tables}));
 for(const text of ['customer_id','timestamp','>PK<','>FK<','>UK<','>PK FK<','one to many','many to many','url(#dg-many)','url(#dg-one)'])expect(html).toContain(text);
 const cls=renderToStaticMarkup(createElement(AskDiagram,{diagram:classes}));
 for(const text of ['«interface»','font-style="italic"','url(#dg-tri)','url(#dg-diamond)','url(#dg-open)','realizes','is made of'])expect(cls).toContain(text);
 // a plain link between tables has no head
 const plain=renderToStaticMarkup(createElement(AskDiagram,{diagram:{...tables,links:[{from:'customer',to:'order'}]}}));
 expect(plain).not.toContain('marker-end');
});

test('a tree puts the root on top and each parent over the middle of its children; a phone shows an outline',()=>{
 const wide=layoutDiagram(parts,false),at=(l:typeof wide,id:string)=>l.nodes.find(n=>n.id===id)!;
 expect(['root','web','ui','adr'].map(id=>at(wide,id).step)).toEqual([0,1,2,2]);
 const kids=(id:string)=>parts.links.filter(l=>l.from===id).map(l=>at(wide,l.to));
 for(const id of ['root','web','docs']){const c=kids(id),centre=(c[0].x+c[c.length-1].x)/2;expect(at(wide,id).x).toBeCloseTo(centre);expect(c.every(k=>k.y>at(wide,id).y)).toBe(true);}
 const outline=layoutDiagram(parts,true);
 // depth first, one row each, indented by depth
 expect([...outline.nodes].sort((a,b)=>a.y-b.y).map(n=>n.id)).toEqual(['root','web','ui','draw','go','docs','adr']);
 expect(at(outline,'ui').x).toBeGreaterThan(at(outline,'web').x);
 expect(at(outline,'web').x).toBeGreaterThan(at(outline,'root').x);
 expect(outline.steps).toBe(3);
});

test('a table that points at itself keeps its loop inside the drawing, in either orientation',()=>{
 const self:Diagram={kind:'erd',nodes:[{id:'staff',label:'staff',fields:[{name:'id',key:'pk'},{name:'manager_id',key:'fk'}]},{id:'team',label:'teams'}],links:[{from:'staff',to:'team',label:'works in',role:'one-many'},{from:'team',to:'staff',label:'led by'},{from:'staff',to:'staff',label:'reports to',role:'one-many'}]};
 for(const vertical of [false,true]){const layout=layoutDiagram(self,vertical);
  for(const [x,y] of layout.links.flatMap(l=>sampled(l.d)))expect(x>=0&&y>=0&&x<=layout.width&&y<=layout.height).toBe(true);}
});

test('an arrow from a table below into a table in its own column never climbs above that table',()=>{
 // base sits in the top row, b in the row below it: the arrow must not rise past base's top edge
 const inherits:Diagram={kind:'class',nodes:[{id:'base',label:'Base'},{id:'a',label:'A'},{id:'b',label:'B'},{id:'c',label:'C'}],links:[{from:'a',to:'base',role:'inherits'},{from:'b',to:'base',role:'inherits'},{from:'c',to:'base',role:'inherits'}]};
 for(const vertical of [false,true]){
  const layout=layoutDiagram(inherits,vertical),base=layout.nodes.find(n=>n.id==='base')!,b=layout.links.find(l=>l.from==='b')!;
  expect(Math.min(...sampled(b.d).map(([,y])=>y))).toBeGreaterThanOrEqual(base.y);
 }
});

test('a timeline runs its events on a clock, in time order, with a band per group; a phone runs it top down',()=>{
 const wide=layoutDiagram(events,false),at=(l:typeof wide,id:string)=>l.nodes.find(n=>n.id===id)!;
 const order=['cut','build','bug','fix','ship'];
 // later events sit further along, and each box shows its exact time in UTC
 for(const l of [wide,layoutDiagram(events,true)]){const along=order.map(id=>l===wide?at(l,id).x:at(l,id).y);expect([...along].sort((a,b)=>a-b)).toEqual(along);expect(order.map(id=>at(l,id).step)).toEqual([0,1,2,3,4]);}
 expect(at(wide,'cut').note).toBe('2026-03-02');
 expect(at(wide,'build').note).toBe('2026-03-02 15:30');
 expect(wide.frames.map(f=>f.label)).toEqual(['release','support']);
 expect(at(wide,'bug').y).toBeGreaterThan(at(wide,'fix').y);
 // the gap between events follows the clock: four days from the fix to shipping is wider than one day before it
 expect(at(wide,'ship').x-at(wide,'fix').x).toBeGreaterThan(at(wide,'fix').x-at(wide,'bug').x);
 expect(wide.axis!.ticks.length).toBeGreaterThan(1);
 expect(wide.axis!.ticks.every(t=>new Date(t.label).toISOString().slice(0,10)===t.label)).toBe(true);
 const phone=layoutDiagram(events,true);
 expect(phone.frames).toEqual([]);
 expect(at(phone,'bug').note).toBe('2026-03-04 09:00 · support');
 expect(new Set(phone.nodes.map(n=>n.x)).size).toBe(1);
 // a timeline needs no links
 expect(layoutDiagram({...events,links:[]},false).nodes.length).toBe(5);
 const html=renderToStaticMarkup(createElement(AskDiagram,{diagram:events}));
 for(const text of ['dg-axis','2026-03-04','Bug found'])expect(html).toContain(text);
});

test('a waterfall nests each span under its parent and draws its bar on a shared scale',()=>{
 for(const vertical of [false,true]){
  const l=layoutDiagram(spans,vertical),at=(id:string)=>l.nodes.find(n=>n.id===id)!;
  // depth first, one row each, each child indented under its parent
  expect([...l.nodes].sort((a,b)=>a.y-b.y).map(n=>n.id)).toEqual(['req','auth','db','rows','render']);
  expect(at('rows').labelX!).toBeGreaterThan(at('db').labelX!);
  expect(at('db').labelX!).toBeGreaterThan(at('req').labelX!);
  // the bars share one scale: a child's bar sits inside its parent's
  for(const [p,c] of [['req','db'],['db','rows'],['req','render']]){expect(at(c).x).toBeGreaterThanOrEqual(at(p).x);expect(at(c).x+at(c).w).toBeLessThanOrEqual(at(p).x+at(p).w+0.001);}
  expect((at('db').w)/(at('req').w)).toBeCloseTo(155/240);
  expect(at('db').note).toBe('155 ms');
  expect(l.axis!.ticks[0].label).toBe('0 ms');
  for(const n of l.nodes)expect(n.x+n.w<=l.width&&n.labelX!>=0).toBe(true);
 }
 expect(layoutDiagram({...spans,nodes:spans.nodes.map(n=>({...n,end:(n.end??0)*100}))},false).nodes.find(n=>n.id==='req')!.note).toBe('24 s');
 const html=renderToStaticMarkup(createElement(AskDiagram,{diagram:spans}));
 for(const text of ['query orders','155 ms','dg-axis'])expect(html).toContain(text);
 // a nesting line has no head
 expect(html).not.toContain('marker-end');
});

test('a timeline axis labels a sub-day span with its date and time, so repeated ticks stay distinct',()=>{
 const day:Diagram={kind:'timeline',nodes:[{id:'a',label:'Start',at:'2026-03-02'},{id:'b',label:'Next day',at:'2026-03-03'}],links:[]};
 // a one-day span runs on six-hour steps, in UTC
 expect(layoutDiagram(day,false).axis!.ticks.map(t=>t.label)).toEqual(['Mar 2 00:00','Mar 2 06:00','Mar 2 12:00','Mar 2 18:00','Mar 3 00:00']);
});

test('a timeline axis over several years labels each tick with its full date, on an even step',()=>{
 // 2020-01-01 to 2030-01-01 is 3653 days: a 365-day step gives 10 ticks (too many), a 730-day step gives 5
 const decade:Diagram={kind:'timeline',nodes:[{id:'a',label:'Start',at:'2020-01-01'},{id:'b',label:'End',at:'2030-01-01'}],links:[]};
 const labels=layoutDiagram(decade,false).axis!.ticks.map(t=>t.label);
 expect(labels.length).toBeGreaterThan(1);
 expect(labels.every(l=>new Date(l).toISOString().slice(0,10)===l)).toBe(true);
 for(let i=1;i<labels.length;i++)expect(Date.parse(labels[i])-Date.parse(labels[i-1])).toBe(730*24*60*60*1000);
});

test('a waterfall or timeline across an enormous span still draws at most seven ticks',()=>{
 const far:Diagram={kind:'waterfall',nodes:[{id:'a',label:'Whole',start:0,end:1.7e18},{id:'b',label:'Part',start:0,end:1e9}],links:[{from:'a',to:'b'}]};
 expect(layoutDiagram(far,false).axis!.ticks.length).toBeLessThanOrEqual(7);
 const years:Diagram={kind:'timeline',nodes:[{id:'a',label:'Start',at:'0000-01-01'},{id:'b',label:'End',at:'9999-12-31'}],links:[]};
 expect(layoutDiagram(years,false).axis!.ticks.length).toBeLessThanOrEqual(7);
});

test('a waterfall whose spans sit at a huge offset draws a few ticks and finishes',()=>{
 const base=1.7e18;
 const far:Diagram={kind:'waterfall',nodes:[{id:'a',label:'Request',start:base,end:base+512},{id:'b',label:'Query',start:base+100,end:base+400}],links:[{from:'a',to:'b'}]};
 expect(layoutDiagram(far,false).axis!.ticks.length).toBeLessThanOrEqual(7);
});

test('a short timeline keeps each box under its own time on the axis, not pushed past it',()=>{
 const half:Diagram={kind:'timeline',nodes:[{id:'e0',label:'Start',at:'2026-03-02T09:00:00Z'},{id:'e1',label:'Mid',at:'2026-03-02T09:30:00Z'},{id:'e2',label:'Ten',at:'2026-03-02T10:00:00Z'},{id:'e3',label:'Half',at:'2026-03-02T10:30:00Z'},{id:'e4',label:'End',at:'2026-03-02T11:00:00Z'}],links:[]};
 const l=layoutDiagram(half,false),centre=(id:string)=>{const n=l.nodes.find(m=>m.id===id)!;return n.x+n.w/2;};
 const tick=l.axis!.ticks.find(t=>t.label==='Mar 2 10:00')!;
 expect(Math.abs(centre('e2')-tick.x)).toBeLessThan(1);
 const gaps=['e0','e1','e2','e3'].map((id,i)=>centre(['e1','e2','e3','e4'][i])-centre(id));
 for(const g of gaps)expect(Math.abs(g-gaps[0])).toBeLessThan(1);
});

test('a waterfall under a millisecond gets sub-millisecond axis ticks',()=>{
 const sub:Diagram={kind:'waterfall',nodes:[{id:'a',label:'Outer',start:0,end:0.8},{id:'b',label:'Inner',start:0.1,end:0.5}],links:[{from:'a',to:'b'}]};
 expect(layoutDiagram(sub,false).axis!.ticks.map(t=>t.label)).toEqual(['0 ms','0.2 ms','0.4 ms','0.6 ms','0.8 ms']);
});

test('a waterfall axis counts its ticks from the trace start, with no float noise',()=>{
 const frac:Diagram={kind:'waterfall',nodes:[{id:'a',label:'Outer',start:0.7,end:5},{id:'b',label:'Inner',start:1,end:3}],links:[{from:'a',to:'b'}]};
 expect(layoutDiagram(frac,false).axis!.ticks.map(t=>t.label)).toEqual(['0 ms','1 ms','2 ms','3 ms','4 ms']);
});

test('a waterfall axis labels each tick with its offset from the trace start',()=>{
 const off:Diagram={kind:'waterfall',nodes:[{id:'a',label:'Whole',start:0.15,end:0.95},{id:'b',label:'Part',start:0.2,end:0.5}],links:[{from:'a',to:'b'}]};
 expect(layoutDiagram(off,false).axis!.ticks.map(t=>t.label)).toEqual(['0 ms','0.2 ms','0.4 ms','0.6 ms','0.8 ms']);
});

test('a waterfall note under a tenth of a millisecond keeps its digits',()=>{
 const tiny:Diagram={kind:'waterfall',nodes:[{id:'a',label:'Outer',start:0,end:0.8},{id:'b',label:'Inner',start:0.2,end:0.24}],links:[{from:'a',to:'b'}]};
 expect(layoutDiagram(tiny,false).nodes.find(n=>n.id==='b')!.note).toBe('0.04 ms');
});

test('a sub-hour timeline with even gaps keeps every box under its own tick, not pushed along',()=>{
 const quarter:Diagram={kind:'timeline',nodes:[{id:'q0',label:'A',at:'2026-03-02T09:00:00Z'},{id:'q1',label:'B',at:'2026-03-02T09:05:00Z'},{id:'q2',label:'C',at:'2026-03-02T09:10:00Z'},{id:'q3',label:'D',at:'2026-03-02T09:15:00Z'}],links:[]};
 const l=layoutDiagram(quarter,false),centre=(id:string)=>{const n=l.nodes.find(m=>m.id===id)!;return n.x+n.w/2;};
 for(const [id,label] of [['q0','Mar 2 09:00'],['q1','Mar 2 09:05'],['q2','Mar 2 09:10'],['q3','Mar 2 09:15']] as const){
  const tick=l.axis!.ticks.find(t=>t.label===label)!;
  expect(Math.abs(centre(id)-tick.x)).toBeLessThan(1);
 }
});

test('a timeline spanning three years names the year on every tick, on an even step',()=>{
 // 2026-01-01 to 2028-12-01 is 1065 days: a 91-day step gives 12 ticks (too many), a 182-day step gives 6
 const span:Diagram={kind:'timeline',nodes:[{id:'a',label:'Start',at:'2026-01-01'},{id:'b',label:'End',at:'2028-12-01'}],links:[]};
 const labels=layoutDiagram(span,false).axis!.ticks.map(t=>t.label);
 expect(labels.length).toBeGreaterThan(1);
 expect(labels.every(l=>new Date(l).toISOString().slice(0,10)===l)).toBe(true);
 for(let i=1;i<labels.length;i++)expect(Date.parse(labels[i])-Date.parse(labels[i-1])).toBe(182*24*60*60*1000);
});

// A browser's clock, animation frames (none run while the page is hidden) and a MediaRecorder that pauses.
function videoStage({refuse=false}:{refuse?:boolean}={}){
 const listeners=new Set<()=>void>(),frames:(()=>void)[]=[],recorders:FakeRecorder[]=[],drawn:{id:number;recording:boolean}[]=[];
 let images=0;
 const stage={hidden:false,clock:0,recorders,drawn,
  setHidden(hidden:boolean){stage.hidden=hidden;for(const l of listeners)l();},
  advance(ms:number){for(let t=0;t<ms;t+=1000/60){stage.clock+=1000/60;if(!stage.hidden)for(const cb of frames.splice(0))cb();}},
 };
 class FakeRecorder{
  state='inactive';recorded=0;since=0;ondataavailable:((e:{data:Blob})=>void)|null=null;onstop:(()=>void)|null=null;
  constructor(){if(refuse)throw new Error('no recorder');recorders.push(this);}
  start(){this.state='recording';this.since=stage.clock;}
  pause(){if(this.state!=='recording')throw new Error(`pause while ${this.state}`);this.recorded+=stage.clock-this.since;this.state='paused';}
  resume(){if(this.state!=='paused')throw new Error(`resume while ${this.state}`);this.since=stage.clock;this.state='recording';}
  stop(){if(this.state==='inactive')throw new Error('stop while inactive');if(this.state==='recording')this.recorded+=stage.clock-this.since;this.state='inactive';this.ondataavailable?.({data:new Blob(['webm'])});this.onstop?.();}
 }
 class FakeImage{id=0;onload:(()=>void)|null=null;onerror:(()=>void)|null=null;set src(_:string){this.id=images++;this.onload?.();}}
 class FakeSerializer{serializeToString(){return '<svg/>';}}
 class FakeCanvas{
  width=0;height=0;
  getContext(){return {scale(){},drawImage:(img:FakeImage)=>{drawn.push({id:img.id,recording:recorders.at(-1)?.state==='recording'});}};}
  captureStream(){return {};}
 }
 const installed={
  document:{get hidden(){return stage.hidden;},createElement:(tag:string)=>tag==='canvas'?new FakeCanvas():{click(){}},addEventListener:(_:string,l:()=>void)=>{listeners.add(l);},removeEventListener:(_:string,l:()=>void)=>{listeners.delete(l);}},
  MediaRecorder:FakeRecorder,Image:FakeImage,XMLSerializer:FakeSerializer,
  requestAnimationFrame:(cb:()=>void)=>frames.push(cb),
 } as Record<string,unknown>;
 const before=Object.fromEntries(Object.keys(installed).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const url={create:URL.createObjectURL,revoke:URL.revokeObjectURL};
 const now=spyOn(performance,'now').mockImplementation(()=>stage.clock);
 Object.assign(globalThis,installed);
 URL.createObjectURL=()=>'blob:stage';URL.revokeObjectURL=()=>{};
 return {...stage,restore(){
  for(const k of Object.keys(installed)){const d=before[k];if(d)Object.defineProperty(globalThis,k,d);else delete (globalThis as Record<string,unknown>)[k];}
  URL.createObjectURL=url.create;URL.revokeObjectURL=url.revoke;now.mockRestore();
 }};
}
const emptyCopy=()=>({querySelectorAll:()=>[]}) as unknown as SVGSVGElement;

test('a WebM saved while the tab is hidden pauses with the page: the hidden time is not recorded and every frame of the motion is',()=>{
 const stage=videoStage(),saved:boolean[]=[];
 try{
  saveWebm(emptyCopy(),100,50,'diagram.webm',ok=>saved.push(ok));
  stage.advance(200);stage.setHidden(true);stage.advance(5000);stage.setHidden(false);stage.advance(1000);
  expect(saved).toEqual([true]);
  // with no moving parts the cycle is the 0.5 s rest, so about 500 ms is recorded, to within one frame
  const rec=stage.recorders[0];
  expect(rec.recorded).toBeGreaterThanOrEqual(500);
  expect(rec.recorded).toBeLessThan(517);
  const shown=new Set(stage.drawn.filter(d=>d.recording).map(d=>d.id));
  expect([...shown].sort((a,b)=>a-b)).toEqual(Array.from({length:15},(_,i)=>i));
 }finally{stage.restore();}
});

test('a WebM the browser refuses to record reports one failed save and does not throw into the card',()=>{
 const stage=videoStage({refuse:true}),saved:boolean[]=[];
 try{
  expect(()=>saveWebm(emptyCopy(),100,50,'diagram.webm',ok=>saved.push(ok))).not.toThrow();
  expect(saved).toEqual([false]);
 }finally{stage.restore();}
});
