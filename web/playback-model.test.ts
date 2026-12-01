import {expect,test} from 'bun:test';
import clean from './recordings/clean-lane.json';
import failed from './recordings/failed-lane.json';
import repaired from './recordings/repaired-lane.json';
import tour from './recordings/tour-lane.json';
import index from './recordings/index.json';
import {DEFAULTS,buildTimeline,configFromSearch,fastAt,marksOf,mergeConfig,parseRecording,piecesOf,progAt,vOf} from './playback-model';

const rec=(j:unknown)=>parseRecording(j),C=DEFAULTS;

test('an empty wait-step name is dropped, so the step list only holds names',()=>{
 expect(mergeConfig({waitSpeedUp:{steps:['review','','critic']}}).waitSpeedUp.steps).toEqual(['review','critic']);
});

test('the defaults are the three picks: repair mark, 2.5x normal speed, 6x only over reviewer and critic waits of 5 s or more, with the pill',()=>{
 expect(C.repairMark).toEqual({on:true,style:'band'});expect(C.repairedEndMark.on).toBe(true);
 expect(C.normalSpeed).toBe(2.5);
 expect(C.waitSpeedUp).toEqual({on:true,speed:6,minSeconds:5,steps:['review','critic']});
 expect(C.fastForwardMark.on).toBe(true);
});

test('every sample in the index parses, and the shapes are all there: clean, repaired, failed',()=>{
 const all=[clean,failed,repaired,tour].map(rec);
 expect(index.recordings.sort()).toEqual(['clean-lane.json','failed-lane.json','repaired-lane.json','tour-lane.json']);
 const runs=all.flatMap(r=>r.runs);
 expect(runs.some(r=>r.outcome==='succeeded'&&r.kickbacks===0)).toBe(true);
 expect(runs.some(r=>r.outcome==='succeeded'&&r.kickbacks===1)).toBe(true);
 expect(runs.some(r=>r.outcome==='failed')).toBe(true);
});

test('a bad recording is refused with a message that names the problem',()=>{
 expect(()=>rec({})).toThrow('lane.name');
 expect(()=>rec({lane:{name:'x'},runs:[]})).toThrow('non-empty');
 const run={label:'r',outcome:'succeeded',elapsed_s:10,events:[{t:5,step:'author',result:'pass'}]};
 expect(()=>rec({lane:{name:'x'},runs:[{...run,outcome:'done'}]})).toThrow('outcome');
 expect(()=>rec({lane:{name:'x'},runs:[{...run,elapsed_s:3}]})).toThrow('elapsed_s');
 expect(()=>rec({lane:{name:'x'},runs:[{...run,events:[{t:5,step:'a',result:'pass'},{t:4,step:'b',result:'pass'}]}]})).toThrow('time order');
 const ok=rec({lane:{name:'x'},runs:[run]}).runs[0]!; // optional fields take defaults
 expect(ok).toMatchObject({run_id:'run-1',scripted:false,rounds:1,kickbacks:0,t_first:5});
});

test('speed schedule: reviewer and critic waits of 5 s or more play at 6x, everything else at 2.5x',()=>{
 const run=rec(repaired).runs[1]!,P=piecesOf(run,C);
 const fast=P.filter(p=>p.wait);
 expect(fast.map(p=>p.wait)).toEqual(['review','critic','review','critic']); // every wait here is 8 s or longer
 for(const p of P){
  expect(p.speed).toBe(p.wait?6:2.5);
  expect(p.v1-p.v0).toBeCloseTo((p.t1-p.t0)/p.speed,9); // video time = run time / speed
 }
 expect(P[0]!.t0).toBe(run.t_first);expect(P[P.length-1]!.t1).toBe(run.elapsed_s);
 for(let i=1;i<P.length;i++){expect(P[i]!.t0).toBeCloseTo(P[i-1]!.t1,9);expect(P[i]!.v0).toBeCloseTo(P[i-1]!.v1,9);} // pieces tile the run
 // the first wait is the long reviewer wait before the kick-back: 22 s of run time play in 22/6 video seconds
 expect(fast[0]!.t1-fast[0]!.t0).toBe(22);expect(fast[0]!.v1-fast[0]!.v0).toBeCloseTo(22/6,9);
});

test('settings change the schedule: a higher threshold, the wait switch off, or a speed that is not faster than normal give no fast pieces',()=>{
 const run=rec(repaired).runs[1]!,n=(c:unknown)=>piecesOf(run,mergeConfig(c)).filter(p=>p.wait).length;
 expect(n({})).toBe(4);
 expect(n({waitSpeedUp:{minSeconds:10}})).toBe(2); // both 8 s critic waits now stay normal
 expect(n({waitSpeedUp:{on:false}})).toBe(0);
 expect(n({waitSpeedUp:{speed:2}})).toBe(0);
 expect(n({waitSpeedUp:{steps:['critic']}})).toBe(2);
 const all=piecesOf(run,mergeConfig({waitSpeedUp:{on:false},normalSpeed:5}));
 expect(all.every(p=>p.speed===5)).toBe(true);
 expect(mergeConfig({normalSpeed:'fast',repairMark:{style:'zigzag'}})).toEqual(DEFAULTS); // wrong types keep the default
});

test('the pill shows only inside a fast piece, and never outside the run body',()=>{
 const tl=buildTimeline(rec(repaired),C),s=tl.segs[1]!,w=s.pieces.find(p=>p.wait)!;
 expect(fastAt(s,s.vb0+w.v0+.01)?.wait).toBe('review');
 expect(fastAt(s,s.vb0+w.v1+.01)).not.toBe(w);
 expect(fastAt(s,s.v0)).toBeNull(); // before the body
 expect(fastAt(s,s.vb1+1)).toBeNull(); // after it
 const off=buildTimeline(rec(repaired),mergeConfig({waitSpeedUp:{on:false}}));
 expect(off.segs[1]!.pieces.some(p=>p.wait)).toBe(false);
 expect(off.total).toBeGreaterThan(tl.total); // without the speed-up the same lane takes longer
});

test('repair mark: one per kick-back from the kick-back on; a repaired run keeps it when green, a clean run has none, a failed run loses it when it breaks',()=>{
 const tl=buildTimeline(rec(repaired),C),s=tl.segs[1]!,kick=vOf(s,s.run.events.find(e=>e.kickback)!.t);
 expect(marksOf(s,kick-.1,C).n).toBe(0);
 expect(marksOf(s,kick+.1,C).n).toBe(1);
 expect(marksOf(s,s.vb1+1,C).n).toBe(1); // the repaired end keeps the mark
 expect(marksOf(s,s.vb1+1,mergeConfig({repairedEndMark:{on:false}})).n).toBe(0);
 expect(marksOf(s,kick+.1,mergeConfig({repairMark:{on:false}})).n).toBe(0);
 const c=buildTimeline(rec(clean),C).segs[0]!;
 expect(marksOf(c,c.vb1+1,C).n).toBe(0);
 const f=buildTimeline(rec(failed),C).segs[0]!,k2=vOf(f,f.run.events.filter(e=>e.kickback)[1]!.t);
 expect(marksOf(f,k2+.1,C).n).toBe(2);
 expect(marksOf(f,f.vFail+.1,C).n).toBe(0); // broken: no mark
 expect(marksOf(f,k2+.1,C,true).n).toBe(0); // a failed run's tile carries none
});

test('the timeline plays runs in turn; the hull ends whole on a pass and at half on a failed end',()=>{
 const tl=buildTimeline(rec(tour),C);
 expect(tl.segs.map(s=>s.run.outcome)).toEqual(['succeeded','succeeded','failed']);
 for(let i=1;i<tl.segs.length;i++)expect(tl.segs[i]!.v0).toBe(tl.segs[i-1]!.v1);
 expect(tl.total).toBe(tl.segs[2]!.v1);
 expect(progAt(tl,tl.segs[1]!,tl.segs[1]!.vb1+1)).toBeCloseTo(1,2);
 expect(progAt(tl,tl.segs[2]!,tl.segs[2]!.v1-1)).toBeLessThanOrEqual(.5); // never past half, as the viewer's failed ships
});

test('?cfg= overrides the defaults; broken JSON keeps them',()=>{
 expect(configFromSearch('?cfg='+encodeURIComponent('{"normalSpeed":4,"waitSpeedUp":{"on":false}}'))).toMatchObject({normalSpeed:4,waitSpeedUp:{on:false,speed:6}});
 expect(configFromSearch('?cfg={nope')).toEqual(DEFAULTS);
 expect(configFromSearch('')).toEqual(DEFAULTS);
});
