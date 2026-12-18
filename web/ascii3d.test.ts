import {expect,test} from 'bun:test';
import {detailFor,frame,render,shipMesh,type Frame} from './ascii3d';
import {carouselCam,carouselScene} from './scenes';

// A lumpy hull of 4,000 triangles, many smaller than a sub cell, as converted ship models are.
function hull(rings:number,segs:number){
 const P=(i:number,j:number)=>{const u=i/rings*Math.PI,v=j/segs*2*Math.PI,r=1+.08*Math.sin(5*u)*Math.cos(7*v);return [Math.cos(u)*r,.3*Math.sin(u)*Math.cos(v)*r,.4*Math.sin(u)*Math.sin(v)*r];};
 const out:number[]=[];
 for(let i=0;i<rings;i++)for(let j=0;j<segs;j++){const a=P(i,j),b=P(i+1,j),c=P(i+1,j+1),d=P(i,j+1);out.push(...a,...b,...c,...a,...c,...d);}
 return Int16Array.from(out,x=>Math.round(x*32000));
}

test('a dense hull renders the same glyphs and colours as before the raster was made faster',()=>{
 const q=hull(40,50),m=shipMesh({lod:[q,q]}),w=110,h=46;
 let f:Frame|null=null,digest=0;
 for(let k=0;k<60;k++){
  f=frame(f,w,h,9,18);
  render(f,carouselScene(m,'working','#9BE7FF',1),carouselCam(m,-.65+k*.0375,.35,1,w*9,h*18),'lit');
  for(let i=0;i<f.glyph.length;i++){const s=f.glyph[i]!+f.color[i]!;for(let c=0;c<s.length;c++)digest=(Math.imul(digest,31)+s.charCodeAt(c))|0;}
 }
 expect(m.n).toBe(4000);
 expect(digest).toBe(956638213); // taken from the renderer before the change
});

test('a ship drawn small takes the low level of detail, a large one keeps the high level',()=>{
 expect(detailFor(8*5.4/2,5.4)).toBe(0); // a yard berth: 8 sub cells per hull radius
 expect(detailFor(38*3.6/2,3.6)).toBe(0); // the size the low level is checked at
 expect(detailFor(72*3.6/2,3.6)).toBe(1); // the side panel ship
});
