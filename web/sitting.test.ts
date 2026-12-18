import {expect,test} from 'bun:test';
import {acceptedAsks,answerFor,answeredLanes,batchReady,buildSitting,onSittingSize,readOnlyReason,reviewAnswers,setSittingSize,sittingSize,undoAnswer,upcomingSitting,type SittingAnswer} from './sitting';
import type {Fleet,Lane} from './stations';

const lane=(id:string,secondMate:string,asks:Lane['asks']):Lane=>({id,name:`Lane ${id}`,home:'main',secondMate,state:'needs you',now:'',asks});
const ask=(key:string,effort='quick',form='choice',asked='2026-01-01T00:00:00Z'):Lane['asks'][number]=>({key,form,question:`Question ${key}?`,topic:`Topic ${key}`,reason:'Reason',choices:[{label:'Yes',effect:'Do it'},{label:'No',effect:'Stop'}],pick:0,pick_reason:'Crew reason',no_pick_reason:'Dashboard reason',effort,asked,answerable:true});
const fleet=(...stationLanes:Lane[]):Fleet=>({updatedAt:'2026-01-02T00:00:00Z',stationLanes,hiddenAsks:0,hiddenDecisions:0,autonomyShare:0,changedLanes:[]});


test('a read-only ask gives its reason: a drop-in lane names its missing home, a lane with a second mate or an answerable ask gives none',()=>{
 const drop={...lane('local/x','',[]),home:'local'};
 expect(readOnlyReason(drop,{...ask('x'),answerable:false})).toBe('Local drop-in lanes have no owning home, so this ask cannot be answered here.');
 expect(readOnlyReason({...lane('local/build','build',[]),home:'local'},{...ask('x'),answerable:false})).toBe('This ask has no verifiable task ID, so it cannot be answered here.');
 expect(readOnlyReason(lane('a','Mate',[]),{...ask('x'),answerable:false})).toBe('This ask has no verifiable task ID, so it cannot be answered here.');
 expect(readOnlyReason(lane('a','Mate',[]),ask('x'))).toBe('');
});

test('an accepted ask stays out of the next sitting only as that same ask: a re-asked key with a new asked time comes back',()=>{
 const data=fleet(lane('a','Mate',[ask('a1'),ask('a2'),ask('a3')]));
 const [a1,a2]=buildSitting(data);
 const sent=new Set(acceptedAsks([{lane:'a',key:'a1',accepted:true,reason:'Accepted'},{lane:'a',key:'a2',accepted:false,reason:'Ask is no longer open'}],[answerFor(a1,'choice',0),answerFor(a2,'choice',0)]));
 expect(upcomingSitting(data,undefined,new Set(),sent,false).map(item=>item.ask.key)).toEqual(['a2','a3']);
 expect(upcomingSitting(fleet(lane('a','Mate',[ask('a1','quick','choice','2026-01-03T00:00:00Z')])),undefined,new Set(),sent,false).map(item=>item.ask.key)).toEqual(['a1']);
 expect(upcomingSitting(fleet(lane('a','Mate',[ask('a1')])),undefined,new Set(),sent,false)).toEqual([]);
});

test('sitting starts with each lane next ask, quick first, groups by mate, and restricts selected lanes',()=>{
 const data=fleet(lane('a','Zed',[ask('a1','read'),ask('a2')]),lane('b','Alpha',[ask('b1')]),lane('c','Alpha',[ask('c1','read')]));
 expect(buildSitting(data).map(item=>item.ask.key)).toEqual(['b1','a2','c1','a1']);
 expect(buildSitting(data,['a']).map(item=>item.ask.key)).toEqual(['a2','a1']);
});

test('once every remaining ask is deferred, they come back in the same quick, mate and age order within the selection',()=>{
 const day=(d:number)=>`2026-01-0${d}T00:00:00Z`;
 const data=fleet(lane('p','A',[ask('pa1','quick','choice',day(3))]),lane('q','A',[ask('qa1','quick','choice',day(1))]),lane('r','B',[ask('rb1','quick','choice',day(2))]),lane('s','A',[ask('sa1','quick','choice',day(4))]));
 const deferred=new Set([`p\0pa1`,`q\0qa1`,`r\0rb1`,`s\0sa1`]);
 expect(upcomingSitting(data,undefined,deferred,new Set(),false).map(item=>item.ask.key)).toEqual(['qa1','pa1','sa1','rb1']);
 expect(upcomingSitting(data,['p'],deferred,new Set(),false).map(item=>item.ask.key)).toEqual(['pa1']);
});

test('under one second mate, each lane next ask comes before any lane second ask',()=>{
 const t=(d:number)=>`2026-01-0${d}T00:00:00Z`;
 const data=fleet(lane('x','M',[ask('x1','read','choice',t(1)),ask('x2','read','choice',t(2)),ask('x3','read','choice',t(3)),ask('x4','read','choice',t(4))]),lane('y','M',[ask('y1','read','choice',t(5))]));
 expect(buildSitting(data).map(item=>item.ask.key)).toEqual(['x1','y1','x2','x3']);
});

test('within quick and within the rest, asks group by second mate (none last) and then run oldest first',()=>{
 const t=(d:number)=>`2026-01-0${d}T00:00:00Z`;
 const data=fleet(lane('a1','A',[ask('a1','read','choice',t(1)),ask('a1q','quick','choice',t(5))]),lane('b1','B',[ask('b1','quick','choice',t(2))]),lane('a2','A',[ask('a2','quick','choice',t(3)),ask('a2r','read','choice',t(2))]),lane('n1','',[ask('n1','quick','choice',t(1))]));
 expect(buildSitting(data).map(item=>item.ask.key)).toEqual(['a2','a1q','b1','n1']);
 expect(buildSitting(data,undefined,new Set([`a2\0a2`,`a1\0a1q`,`b1\0b1`])).map(item=>item.ask.key)).toEqual(['n1','a1','a2r']);
});

test('read-only asks never take sitting slots',()=>{
 const data=fleet(lane('a','Mate',[{...ask('a1'),answerable:false},ask('a2')]));
 expect(buildSitting(data).map(item=>item.ask.key)).toEqual(['a2']);
});

test('answers support choice, own, skip, grill, undo, and defer into a later sitting',()=>{
 const data=fleet(lane('a','Mate',[ask('a1'),ask('a2')]));
 const [first,second]=buildSitting(data);
 expect(answerFor(first,'choice',1)).toMatchObject({lane:'a',key:'a1',kind:'choice',choice:1,asked:first.ask.asked});
 expect(answerFor(first,'own',undefined,'Use the fallback')).toMatchObject({kind:'own',text:'Use the fallback'});
 expect(answerFor(first,'skip')).toMatchObject({kind:'skip'});
 expect(answerFor(first,'grill')).toMatchObject({kind:'grill'});
 const answers:SittingAnswer[]=[answerFor(first,'choice',0)];
 const initial={ [first.ref]:answerFor(first,'choice',0) };
 expect(undoAnswer(initial,first.ref)).toEqual({});
 expect(reviewAnswers(data,answers)).toEqual([{lane:'Lane a',key:'a1',question:'Question a1?',answer:'Yes'}]);
 expect(reviewAnswers(data,[])).toEqual([]);
 expect(buildSitting(data,undefined,new Set([first.ref])).map(item=>item.ask.key)).toEqual(['a2']);
 expect(second.ask.key).toBe('a2');
});

test('a sitting is sendable only when every ask still in it is answered, skipped or deferred',()=>{
 const items=buildSitting(fleet(lane('a','Mate',[ask('a1'),ask('a2')])));
 const [first,second]=items;
 const one={[first.ref]:answerFor(first,'choice',0)};
 expect(batchReady(items,one)).toBe(false);
 const both={...one,[second.ref]:answerFor(second,'skip')};
 expect(batchReady(items,both)).toBe(true);
 expect(batchReady(items,{...both,[second.ref]:answerFor(second,'own',undefined,'Use the fallback')})).toBe(true);
 expect(batchReady(items,undoAnswer(both,second.ref))).toBe(false);
 expect(batchReady(items.filter(item=>item.ref!==second.ref),one)).toBe(true);
 expect(batchReady([],{})).toBe(false);
});

test('a lane is hollow only when each of its asks has an answer',()=>{
 const data=fleet(lane('a','Mate',[ask('a1'),ask('a2')]),lane('b','Mate',[ask('b1')]),lane('c','Mate',[]));
 const [a1,b1,a2]=buildSitting(data);
 expect(answeredLanes(data,{[a1.ref]:answerFor(a1,'choice',0),[b1.ref]:answerFor(b1,'skip')})).toEqual(['b']);
 expect(answeredLanes(data,{[a1.ref]:answerFor(a1,'choice',0),[a2.ref]:answerFor(a2,'own',undefined,'Mine')})).toEqual(['a']);
});

test('a sitting shows four asks unless the reader picks another number, one for a one-lane sitting and one for mixed lanes',()=>{
 const t=(d:number)=>`2026-01-0${d}T00:00:00Z`;
 const data=fleet(lane('x','M',[1,2,3,4,5,6].map(d=>ask(`x${d}`,'read','choice',t(d)))),lane('y','M',[ask('y1','read','choice',t(7))]));
 expect(sittingSize()).toEqual({lane:4,mixed:4});
 expect(buildSitting(data)).toHaveLength(4);
 const saved:Record<string,string>={},seen:number[]=[];
 const storage=globalThis.localStorage;
 Object.defineProperty(globalThis,'localStorage',{value:{setItem:(k:string,v:string)=>{saved[k]=v;}},configurable:true});
 const stop=onSittingSize(()=>seen.push(sittingSize().lane));
 setSittingSize({lane:6});setSittingSize({mixed:2});setSittingSize({lane:99});
 stop();
 Object.defineProperty(globalThis,'localStorage',{value:storage,configurable:true});
 // a number outside the picker falls back to four
 expect(seen).toEqual([6,6,4]);
 expect(JSON.parse(saved['lanes.sitting-size'])).toEqual({lane:4,mixed:2});
 setSittingSize({lane:6});
 expect(upcomingSitting(data,['x'],new Set(),new Set(),false,sittingSize()).map(item=>item.ask.key)).toEqual(['x1','x2','x3','x4','x5','x6']);
 expect(upcomingSitting(data,undefined,new Set(),new Set(),false,sittingSize()).map(item=>item.ask.key)).toEqual(['x1','y1']);
 setSittingSize({lane:4,mixed:4});
});

test('a quick sitting takes its number from its quick asks alone, so one lane of quick asks gets the one-lane number',()=>{
 const t=(d:number)=>`2026-01-0${d}T00:00:00Z`;
 const x=lane('x','M',[ask('x1','quick','choice',t(1)),ask('x2','quick','choice',t(2)),ask('x3','quick','choice',t(3))]);
 const y=lane('y','M',[ask('y1','read','choice',t(4))]);
 const sizes={lane:2,mixed:6};
 expect(upcomingSitting(fleet(x,y),undefined,new Set(),new Set(),true,sizes).map(item=>item.ask.key)).toEqual(['x1','x2']);
 expect(upcomingSitting(fleet(x,y),undefined,new Set(),new Set(),false,sizes).map(item=>item.ask.key)).toEqual(['x1','x2','x3','y1']);
});

test('a sitting of one lane takes the one-lane number and a sitting across lanes the mixed number, whatever lanes are ticked',()=>{
 const t=(d:number)=>`2026-01-0${d}T00:00:00Z`;
 const x=lane('x','M',[1,2,3,4,5,6].map(d=>ask(`x${d}`,'read','choice',t(d))));
 const quiet=lane('y','M',[{...ask('y1'),answerable:false}]);
 const busy=lane('y','M',[ask('y1','read','choice',t(7))]);
 const sizes={lane:2,mixed:6};
 expect(buildSitting(fleet(x,quiet),undefined,new Set(),sizes).map(item=>item.ask.key)).toEqual(['x1','x2']);
 expect(buildSitting(fleet(x,busy),undefined,new Set(),sizes)).toHaveLength(6);
 expect(buildSitting(fleet(x,busy),['x'],new Set(),sizes)).toHaveLength(2);
 expect(buildSitting(fleet(x,busy),['x','y'],new Set(),sizes)).toHaveLength(6);
});

test('a note goes with a choice only when it has words; a to-do answer is done, cannot with a reason, or skip',()=>{
 const [item]=buildSitting(fleet(lane('a','Mate',[ask('a1')])));
 expect(answerFor(item,'choice',1,'  after lunch ').note).toBe('after lunch');
 expect('note' in answerFor(item,'choice',1,'   ')).toBe(false);
 expect('note' in answerFor(item,'own',undefined,'words')).toBe(false);
 const step={...ask('t1','quick','step'),question:undefined,choices:undefined,step:'Plug in the key',how:'Use the left port.'};
 const data=fleet(lane('b','Mate',[step]));
 const [card]=buildSitting(data);
 const cannot=answerFor(card,'cannot',undefined,'No key here');
 expect(cannot).toMatchObject({kind:'cannot',text:'No key here'});
 expect(reviewAnswers(data,[answerFor(card,'done'),cannot])).toEqual([{lane:'Lane b',key:'t1',question:'Plug in the key',answer:'Done'},{lane:'Lane b',key:'t1',question:'Plug in the key',answer:"Can't do it: No key here"}]);
});
