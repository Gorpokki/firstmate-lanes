// The playback's one ship: the lane viewer's ASCII renderer drawing a small wedge hull, with the repair marks as line segments
// in the ship's own scene (so they turn with the hull) and the explosion of a failed run.
import {frame,paint,render,shipMesh} from './ascii3d';
import type {Frame,Scene,Seg} from './ascii3d';
import {blastFrame,carouselCam,carouselScene,startBlast,CAR0,SPIN} from './scenes';
import type {Blast} from './scenes';
import {inHue,shipHex} from './Holo';

export {CAR0,SPIN};
// a four-sided wedge: nose (1,0,0), stern face at x=-.72 (y +-.34, z +-.3)
const WEDGE=[1,0,0,-.72,.34,.3,-.72,-.34,.3, 1,0,0,-.72,-.34,-.3,-.72,.34,-.3, 1,0,0,-.72,.34,-.3,-.72,.34,.3, 1,0,0,-.72,-.34,.3,-.72,-.34,-.3,
 -.72,.34,.3,-.72,.34,-.3,-.72,-.34,-.3, -.72,.34,.3,-.72,-.34,-.3,-.72,-.34,.3, -.2,.04,.97,-.8,.04,.26,-.55,.04,.26, -.2,-.04,-.97,-.55,-.04,-.26,-.8,-.04,-.26];
const q=Int16Array.from(WEDGE,v=>Math.round(v*32767));
const mesh=shipMesh({lod:[q,q]});
export const makeBlast=(seed:number)=>startBlast(shipMesh({lod:[q,q]}),CAR0.yaw,CAR0.pitch,seed);

const mix=(a:string,b:string,k:number)=>'#'+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-k)+parseInt(b.slice(i,i+2),16)*k).toString(16).padStart(2,'0')).join('');
export const mixHex=mix;
// A cross-section of the wedge at x is the stern rectangle scaled by (1-x)/1.72.
const MARK_X=[-.38,-.1,.18],AMBER='#FFB000',HOT='#FFFFFF';
export function repairMarks(n:number,age:number[],style:'band'|'patch'):Seg[]{
 const out:Seg[]=[];
 for(let k=0;k<Math.min(n,MARK_X.length);k++){
  const x0=MARK_X[k]!,f=Math.max(0,Math.min(1,(age[k]??9)/1.4)),color=mix(HOT,AMBER,f); // a mark flashes white, then settles to amber
  const seg=(a:number[],b:number[],ch?:string)=>out.push({a:a as Seg['a'],b:b as Seg['b'],color,id:0,ch});
  if(style==='patch'){
   const sf=(x:number)=>(1-x)/1.72,y=(x:number)=>.34*sf(x)+.03,hz=(x:number)=>.3*sf(x)*.8,xa=x0-.2,xb=x0+.2;
   const P=[[xa,y(xa),-hz(xa)],[xb,y(xb),-hz(xb)],[xb,y(xb),hz(xb)],[xa,y(xa),hz(xa)]];
   for(let i=0;i<4;i++)seg(P[i]!,P[(i+1)%4]!,'█');
   seg(P[0]!,P[2]!,'╳');seg(P[1]!,P[3]!,'╳');
  }else{
   const ring=(x:number)=>{const s=(1-x)/1.72*1.045,hy=.34*s,hz=.3*s;return [[x,hy,-hz],[x,hy,hz],[x,-hy,hz],[x,-hy,-hz]];};
   const A=ring(x0),B=ring(x0-.075);
   for(let i=0;i<4;i++){seg(A[i]!,A[(i+1)%4]!,'█');seg(B[i]!,B[(i+1)%4]!,'█');seg(A[i]!,B[(i+1)%4]!,'╳');}
  }
 }
 return out;
}

export type Ship={cv:HTMLCanvasElement;ctx:CanvasRenderingContext2D;f:Frame|null;cw:number;ch:number;w:number;h:number;px:number;py:number;font:string};
export function makeShip(cv:HTMLCanvasElement,pw:number,ph:number,fontPx:number):Ship{
 cv.width=pw;cv.height=ph;
 const ctx=cv.getContext('2d')!,font=`${fontPx}px Menlo,'SF Mono',Consolas,monospace`;ctx.font=font;
 const cw=ctx.measureText('M').width||fontPx*.6,ch=Math.round(fontPx*1.25);
 return {cv,ctx,f:null,cw,ch,w:Math.max(4,Math.floor(pw/cw)),h:Math.max(2,Math.floor(ph/ch)),px:pw,py:ph,font};
}
export type Pose={hex:string;prog:number;yaw:number;marks:{n:number;age:number[]};style:'band'|'patch';blast?:{b:Blast;t:number}};
export function drawShip(S:Ship,o:Pose){
 S.f=frame(S.f,S.w,S.h,S.cw,S.ch);S.f.ex=undefined; // a still exposure per frame: a frame depends on its own time only
 const tone=shipHex(o.hex);let scene:Scene,cam;
 if(o.blast){
  const r=blastFrame(o.blast.b,tone,o.prog,o.blast.t,o.yaw,CAR0.pitch,{zoom:.8,w:S.w,h:S.h,cw:S.cw,ch:S.ch},'dot');scene=r.scene;cam=r.cam;
 }else{
  scene=carouselScene(mesh,'working',tone,o.prog,'dot');cam=carouselCam(mesh,o.yaw,CAR0.pitch,.8,S.px,S.py);
  if(o.marks.n>0)scene={...scene,segs:repairMarks(o.marks.n,o.marks.age,o.style)};
 }
 render(S.f,inHue(scene,o.hex),cam,'lit');
 paint(S.ctx,S.f,S.font,'#000');
}
