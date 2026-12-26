import type {Scene} from './ascii3d';
import type {Berth} from './scenes';
import type {Lane} from './stations';

const NAME_SPACING_PX=84;
export const namesShown=(spacingPx:number)=>spacingPx>=NAME_SPACING_PX-1e-9;
export function startZoom(base:number,gx:number,fitW:number,stacked:boolean){
 const per=Math.max(1,gx*base),spaced=Math.max(1,190/per);
 return stacked?spaced:Math.max(1,NAME_SPACING_PX/per,Math.min(spaced,fitW/base));
}

export const yardOf=(lane:Lane)=>/blocked|failed/.test(lane.sourceState??'')?'stalled':lane.state==='done'?'launched':lane.state==='working'?'hull':lane.state==='needs you'||lane.state==='waiting'?'lit':'scaffold';
export const YARD_KEY=['How far built · frame: holding · hull: working · launched: done','Its state · lit: needs you or waiting · grey ship: blocked'];
export const YARD_HELP='drag moves the yard · shift + drag or two fingers turn it · the wheel or a pinch zooms · double click or double tap: the start';

export function nameRows(t:string,w:number,rows=2):string[]{
 const pieces=t.trim().split(/\s+/).flatMap(word=>word.split(/(?<=-)/).map((s,i)=>({s,sp:i===0}))),out:{t:string;stops:number[]}[]=[];
 let line='',stops:number[]=[];
 const push=()=>{out.push({t:line,stops});line='';stops=[];};
 for(const piece of pieces){
  let word=piece.s;
  const gap=line?(piece.sp?1:0):0;
  if(line&&line.length+gap+word.length>w)push();
  while(word.length>w){if(line)push();line=word.slice(0,w-1)+'-';word=word.slice(w-1);push();}
  line=line?`${line}${piece.sp?' ':''}${word}`:word;stops.push(line.length);
 }
 if(line)push();
 if(out.length<=rows)return out.map(o=>o.t);
 const keep=out.slice(0,rows);
 for(;;){
  while(keep.length&&keep.at(-1)!.stops.at(-1)!==keep.at(-1)!.t.length)keep.pop();
  const last=keep.at(-1);
  if(!last)return [t.slice(0,w-1)+'…'];
  if(last.t.length+1<=w)return [...keep.slice(0,-1).map(o=>o.t),last.t+'…'];
  if(last.stops.length>1)keep[keep.length-1]={t:last.t.slice(0,last.stops.at(-2)!),stops:last.stops.slice(0,-1)};
  else if(keep.length<rows)return [...keep.map(o=>o.t),'…'];
  else keep.pop();
 }
}
const NAME_HOT='#C9BCAB',NAME_REST='#9C9184';
function calm(sc:Scene,on:number|undefined,hot:(id:number)=>boolean):Scene{
 return {...sc,
  objs:sc.objs.map(o=>({...o,glow:(o.glow??1)*(hot(o.id)?1.3:1)})),
  segs:(sc.segs??[]).filter(s=>!(s.back&&s.id!==on)).map(s=>s.back?{...s,color:'#4A4450'}:s),
  dots:(sc.dots??[]).filter(d=>!(d.id!==on&&'•≈~·'.includes(d.ch))).map(d=>{const m=/^rgb\((\d+),(\d+),255\)$/.exec(d.color);return m?{...d,color:`rgb(${Number(m[2])>>3},${Number(m[2])>>1},${Number(m[2])>>2})`}:d;}),
 };
}
export const berthNames=(sc:Scene,berths:Berth[],sel:string,max:number):Scene=>({
 ...calm(sc,berths.find(b=>b.lane.id===sel)?.i,id=>!!berths[id]?.lane.hot),
 labels:berths.map(b=>{const on=b.lane.id===sel;return {p:[(b.x0+b.x1)/2,b.y1+1.5,b.at[2]-Math.max(...berths.filter(o=>o.at[2]===b.at[2]).map(o=>o.zf))],text:nameRows(b.lane.name,max,3).join('\n'),color:on?'#FFF4DC':b.lane.hot?NAME_HOT:NAME_REST,id:b.i,bg:on?'#000000e6':undefined};}),
});
