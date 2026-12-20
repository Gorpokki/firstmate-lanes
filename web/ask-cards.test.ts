import {test,expect} from 'bun:test';
import {createElement,createRef} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {QUICK_LIMITS,carries,quickDone,sittingEnergy,type QuickLimits,askDecks,blocks,currentId,DEFER_CAP,deckOrder,energyCounts,judge,moveTarget,mustWork,mustWorkNow,openCards,overdueCount,pointsOf,QUICK_ANSWER,SAVED_DECK,sittingFull,standIn,stepFrom,weightCounts} from './ask-cards';
import {answerFor,askInstance,type SittingAnswer} from './sitting';
import {AskCards,Choices,DeckList,deal,openable} from './AskCards';
import type {Ask,Fleet,Lane} from './stations';

const choice:Ask={key:'pick-store',form:'choice',question:'Which store keeps the example notes?',reason:'The notes move next week.',choices:[{label:'Files',effect:'One file per note'},{label:'Database',effect:'One table'}],pick:1,pick_reason:'Search is faster.',effort:'quick',asked:'2026-01-09T12:00:00Z',answerable:true};
const discussion:Ask={key:'plan-scope',form:'discussion',topic:'How far the example plan goes',must_decide:['The first step','Who reviews it'],reason:'The plan blocks the next build.',effort:'read',asked:'2026-01-08T12:00:00Z',answerable:true};
const older:Ask={...choice,key:'old-quick',question:'Which colour is the example shed?',asked:'2026-01-01T12:00:00Z'};
const lane=(id:string,secondMate:string,asks:Ask[],extra:Partial<Lane>={}):Lane=>({id,name:id,home:'main',secondMate,state:asks.length?'needs you':'working',now:'Example',asks,...extra});
const fleet=(lanes:Lane[]):Fleet=>({updatedAt:new Date().toISOString(),stationLanes:lanes,hiddenAsks:0,hiddenDecisions:0,autonomyShare:0,changedLanes:[]});
const keys=(deck:{cards:{ask:Ask}[]})=>deck.cards.map(card=>card.ask.key);

const think:Ask={...choice,key:'pick-host',question:'Which host runs the example job?',effort:'read'};

test('the stand-in weight reads the crew label: quick is Quick, an open topic is Deep, other to-read asks are Think; the user can change it',()=>{
 expect([standIn(choice).weight,standIn(discussion).weight,standIn(think).weight]).toEqual(['quick','deep','think']);
 expect(standIn(think).reason).toBe('the crew marked it to read; 2 choices');
 const card={lane:lane('a','build',[think]),ask:think,id:'x'};
 expect(judge(card,{x:'deep'})).toEqual({weight:'deep',reason:'changed by you',mine:true});
});

test('Low deals one quick answer deck from every lane, the most blocking asks first, then the oldest',()=>{
 const blocking={...choice,key:'blocks',waits_on_this:'The example build.'};
 const decks=askDecks(fleet([lane('a','build',[choice,discussion,blocking,think]),lane('Garden shed','',[older])]),'low');
 expect(decks.map(d=>[d.name,keys(d)])).toEqual([[QUICK_ANSWER,['blocks','old-quick','pick-store']]]);
});

test('blocks is 1 for an ask that names crew work waiting on the answer, and 0 for one that does not',()=>{
 const card=(ask:Ask)=>({lane:lane('a','build',[ask]),ask,id:askInstance('a',ask.key,ask.asked)});
 expect([blocks(card({...choice,waits_on_this:'The example build.'})),blocks(card(choice))]).toEqual([1,0]);
});

test('the crew pick and its reason sit on the choice they name, with no separate line under the choices',()=>{
 const html=renderToStaticMarkup(createElement(Choices,{card:{lane:lane('a','build',[choice]),ask:choice,id:'x'},noteRef:createRef<HTMLInputElement>(),save:()=>{}}));
 const buttons=html.split('</button>');
 const pick=buttons.find(part=>part.includes('Search is faster.'))!;
 expect(pick).toContain('Database');
 expect(pick).toContain('crew pick');
 expect(buttons.find(part=>part.includes('Files'))).not.toContain('crew pick');
 expect(html).not.toContain('★ Search is faster.');
});

test('a weight picked during a check-in does not reorder the open deck: the order is the one the check-in dealt',()=>{
 const f=fleet([lane('a','build',[choice,think])]);
 const id=askInstance('a',choice.key,choice.asked);
 expect(askDecks(f,'ok',{dealt:{},mine:{[id]:'deep'},pinned:new Set([id])}).map(keys)).toEqual([['pick-store','pick-host']]);
 expect(askDecks(f,'ok',{dealt:{[id]:'deep'}}).map(keys)).toEqual([['pick-host','pick-store']]);
});

test('OK deals quick and think asks per context, lightest first; High deals think and deep asks per context, heaviest first',()=>{
 const f=fleet([lane('a','build',[choice,discussion,think]),lane('Garden shed','',[older]),lane('d','design',[],{invalidAsks:2})]);
 expect(askDecks(f,'ok').map(d=>[d.name,keys(d),d.returned])).toEqual([['build',['pick-store','pick-host'],0],['Garden shed',['old-quick'],0],['design',[],2]]);
 expect(askDecks(f,'high').map(d=>[d.name,keys(d),d.returned])).toEqual([['build',['plan-scope','pick-host'],0],['design',[],2]]);
});

test('a deferred card waits for High, where it comes first; after the cap it must be worked through, first in its deck',()=>{
 const fresh={...choice,key:'new-pick',asked:new Date().toISOString()};
 const f=fleet([lane('a','build',[fresh,think,{...think,key:'old-host',asked:'2026-01-01T12:00:00Z'}])]);
 const id=(ask:Ask)=>askInstance('a',ask.key,ask.asked),deferred={[id(fresh)]:1,[id(think)]:DEFER_CAP};
 expect(askDecks(f,'low',{deferred}).map(keys)).toEqual([]);
 const high=askDecks(f,'high',{deferred});
 expect(high.map(d=>[d.name,keys(d)])).toEqual([[SAVED_DECK,['pick-host','new-pick']],['build',['old-host']]]);
 expect(high[0].cards.map(card=>mustWork(card,deferred))).toEqual([true,false]);
 expect(mustWork({...high[0].cards[1],ask:choice},{[high[0].cards[1].id]:1})).toBe(true); // waited past the cap after one defer
 expect(mustWork(high[1].cards[0],{})).toBe(false);
 expect(energyCounts(f,{deferred})).toEqual({low:0,ok:1,high:3});
});

test('one count for every lane, split by weight; sent and read-only cards leave the decks',()=>{
 const f=fleet([lane('a','build',[choice,discussion,{...older,answerable:false}])]);
 const gone=new Set([askInstance('a','plan-scope',discussion.asked)]);
 expect(weightCounts(openCards(f))).toEqual({quick:1,think:0,deep:1});
 expect(askDecks(f,'low',{gone}).map(d=>[d.name,keys(d),d.readOnly])).toEqual([[QUICK_ANSWER,['pick-store'],1]]);
 expect(askDecks(f,'high',{gone})).toEqual([]);
});

test('a sitting is full at eight points (Quick 1, Think 2, Deep 4), or at the size set by hand',()=>{
 const deck=askDecks(fleet([lane('a','build',[1,2,3,4].map(n=>({...think,key:`plan-${n}`})))]),'ok')[0];
 const answer=(n:number)=>Object.fromEntries(deck.cards.slice(0,n).map(card=>[card.id,{lane:'a',key:card.ask.key,kind:'skip' as const,asked:card.ask.asked}]));
 expect([pointsOf(deck.cards,{}),sittingFull(deck,answer(3)),sittingFull(deck,answer(4)),sittingFull(deck,answer(2),{},2)]).toEqual([8,false,true,true]);
});

test('think later moves a card to the end of its deck; back and next walk the order, past the end is the deck end',()=>{
 const deck=askDecks(fleet([lane('a','build',[choice,{...choice,key:'two'},older])]),'low')[0],[first,second,third]=deck.cards.map(card=>card.id);
 const order=deckOrder(deck,new Set([first]),{});
 expect(order).toEqual([second,third,first]);
 expect([stepFrom(order,second,1),stepFrom(order,first,1),stepFrom(order,null,-1),stepFrom(order,second,-1)]).toEqual([third,null,first,second]);
});

test('the page opens on the energy check-in with one count for every lane and what each level deals',()=>{
 const html=renderToStaticMarkup(createElement(AskCards,{fleet:fleet([lane('a','build',[choice,discussion]),lane('Garden shed','',[older])]),error:''}));
 for(const text of ['Ask decks','3</b> to answer across every lane · 2 quick · 0 think · 1 deep','How much energy do you have now?','only quick asks','quick and think asks','heavy asks first'])expect(html).toContain(text);
 expect(html).not.toContain('read only');
});

test('nothing to answer says so, and a failed first read says the fleet is unavailable',()=>{
 expect(renderToStaticMarkup(createElement(AskCards,{fleet:fleet([lane('c','build',[])]),error:''}))).toContain('Nothing needs you now.');
 const down=renderToStaticMarkup(createElement(AskCards,{fleet:null,error:'Error: 503'}));
 expect(down).toContain('The fleet is unavailable.');
 expect(down).toContain('Error: 503');
});

test('a deck shows the card the user moved to, else its first open card; null is its end card',()=>{
 const order=['a','b','c'],answered=(id:string)=>id==='a';
 expect([currentId(order,undefined,answered),currentId(order,'c',answered),currentId(order,'gone',answered),currentId(order,null,answered),currentId(order,undefined,()=>true)]).toEqual(['b','c','b',null,'a']);
 expect(energyCounts(null,{})).toEqual({low:0,ok:0,high:0});
});

test('a card put off during a High check-in waits for the next High check-in: out of its deck and count until then',()=>{
 const f=fleet([lane('a','build',[choice,think])]);
 const id=askInstance('a',choice.key,choice.asked),deferred={[id]:1},putOff=new Set([id]);
 expect(askDecks(f,'high',{deferred,putOff}).map(d=>[d.name,keys(d)])).toEqual([['build',['pick-host']]]);
 expect(energyCounts(f,{deferred,putOff})).toEqual({low:0,ok:1,high:1});
 expect(askDecks(f,'high',{deferred}).map(d=>[d.name,keys(d)])).toEqual([[SAVED_DECK,['pick-store']],['build',['pick-host']]]);
});

test('a weight the user picks keeps the card in its open deck for the rest of the check-in',()=>{
 const f=fleet([lane('a','build',[choice])]);
 const id=askInstance('a',choice.key,choice.asked),mine={[id]:'deep' as const};
 expect(askDecks(f,'low',{mine}).map(keys)).toEqual([]);
 expect(askDecks(f,'low',{mine,pinned:new Set([id])}).map(keys)).toEqual([['pick-store']]);
});

test('a card past the defer cap is held until it is answered: a card deferred once and not yet old is not held',()=>{
 const fresh={...choice,key:'fresh-pick',asked:new Date().toISOString()};
 const card={lane:lane('a','build',[fresh]),ask:fresh,id:askInstance('a',fresh.key,fresh.asked)};
 expect([mustWorkNow(card,{[card.id]:2},false),mustWorkNow(card,{[card.id]:2},true),mustWorkNow(card,{[card.id]:1},false)]).toEqual([true,false,false]);
});

test('the overdue count names the deferred asks past the cap, and none of them is forced into Low or OK',()=>{
 const fresh={...choice,key:'fresh-pick',asked:new Date().toISOString()},twice={...choice,key:'twice-pick',asked:new Date().toISOString()},waited={...choice,key:'waited-pick'};
 const f=fleet([lane('a','build',[fresh,twice,waited])]);
 const id=(ask:Ask)=>askInstance('a',ask.key,ask.asked);
 const deferred={[id(fresh)]:1,[id(twice)]:2,[id(waited)]:1};
 expect(overdueCount(openCards(f),deferred)).toBe(2);
 expect(askDecks(f,'low',{deferred}).map(keys)).toEqual([]);
 expect(askDecks(f,'ok',{deferred}).map(keys)).toEqual([]);
});

test('a stop past a work-through card ends the check-in: no next deck is offered, and the deck does not reopen',()=>{
 const f=fleet([lane('a','build',[choice,think])]);
 const id=askInstance('a',choice.key,choice.asked),deferred={[id]:DEFER_CAP};
 const at=(position:string|null|undefined)=>deal({fleet:f,energy:'high',open:SAVED_DECK,later:new Set<string>(),at:{[SAVED_DECK]:position},answers:{},deferred,rested:new Set<string>(),mine:{},pickState:{deferred}});
 const stopped=at(null),untouched=at(undefined);
 expect([stopped.halted,stopped.next]).toEqual([true,undefined]);
 expect([untouched.halted,untouched.next]).toEqual([false,undefined]);
});

test('while a work-through card waits at High, its saved deck is the only deck that opens; the other decks lock until it is answered',()=>{
 const f=fleet([lane('a','build',[choice]),lane('b','review',[think])]);
 const waitId=askInstance('a',choice.key,choice.asked),deferred={[waitId]:DEFER_CAP};
 const atHigh=(open:string|null,answers:Record<string,SittingAnswer>,position?:string|null)=>deal({fleet:f,energy:'high',open,later:new Set<string>(),at:{[SAVED_DECK]:position},answers,deferred,rested:new Set<string>(),mine:{},pickState:{deferred}});
 const home=atHigh(null,{});
 expect([home.shown.map(d=>d.name),home.locked,home.next?.name]).toEqual([[SAVED_DECK,'review'],SAVED_DECK,SAVED_DECK]);
 const stopped=atHigh(SAVED_DECK,{},null);
 expect([stopped.halted,stopped.locked,stopped.next]).toEqual([true,SAVED_DECK,undefined]);
 const skipped={[waitId]:answerFor({lane:lane('a','build',[choice]),ask:choice,ref:waitId,round:0},'skip')};
 const answered=atHigh(SAVED_DECK,skipped);
 expect([answered.locked,answered.next?.name]).toEqual([undefined,'review']);
});

test('while the saved deck is locked, the other deck tile is disabled with its reason; openable admits only the saved deck',()=>{
 const f=fleet([lane('a','build',[choice]),lane('b','review',[think])]);
 const waitId=askInstance('a',choice.key,choice.asked),deferred={[waitId]:DEFER_CAP};
 const shown=askDecks(f,'high',{deferred});
 const list=(locked:string|undefined)=>renderToStaticMarkup(createElement(DeckList,{shown,energy:'high',counts:{quick:0,think:0,deep:0},answers:{},mine:{},started:{},locked,checkIn:()=>{},openDeck:()=>{}}));
 const tile=(html:string,name:string)=>html.split('<section').find(part=>part.includes(`aria-label="${name}"`))!;
 const locked=list(SAVED_DECK),free=list(undefined);
 expect([tile(locked,SAVED_DECK).includes('disabled=""'),tile(locked,'review').includes('disabled=""')]).toEqual([false,true]);
 expect(tile(locked,'review')).toContain('Locked until the saved card is worked through');
 expect(tile(free,'review').includes('disabled=""')).toBe(false);
 expect([openable(SAVED_DECK,'review'),openable(SAVED_DECK,SAVED_DECK),openable(undefined,'review')]).toEqual([false,true,true]);
});

test('Next on an answered card of a full sitting returns to the unanswered work-through card, not the deck end',()=>{
 const waits={...choice,key:'wait-pick'};
 const recent=(ms:number)=>new Date(Date.now()-ms).toISOString();
 const d1={...discussion,key:'d1',asked:recent(2000)},d2={...discussion,key:'d2',asked:recent(1000)};
 const f=fleet([lane('a','build',[waits,d1,d2])]);
 const [waitId,d1Id,d2Id]=[waits,d1,d2].map(ask=>askInstance('a',ask.key,ask.asked));
 const deferred={[waitId]:DEFER_CAP,[d1Id]:1,[d2Id]:1};
 const skip=(ask:Ask)=>({lane:'a',key:ask.key,kind:'skip' as const,asked:ask.asked});
 const answers={[d1Id]:skip(d1),[d2Id]:skip(d2)};
 const d=deal({fleet:f,energy:'high',open:SAVED_DECK,later:new Set<string>(),at:{[SAVED_DECK]:d1Id},answers,deferred,rested:new Set<string>(),mine:{},pickState:{deferred}});
 expect([d.full,d.cur,d.waiting?.id]).toEqual([true,d1Id,waitId]);
 expect(moveTarget(d.order,d.cur,1,{answers,full:d.full,waiting:d.waiting})).toBe(waitId);
 expect(moveTarget(d.order,d.cur,1,{answers,full:false,waiting:d.waiting})).toBe(d2Id);
});

test('a work-through card shows no think-later mark, while a card not yet forced keeps its own',()=>{
 const waits={...choice,key:'wait-pick'},fresh={...choice,key:'fresh-pick',asked:new Date(Date.now()-1000).toISOString()};
 const f=fleet([lane('a','build',[waits,fresh])]);
 const waitId=askInstance('a',waits.key,waits.asked),freshId=askInstance('a',fresh.key,fresh.asked);
 const d=deal({fleet:f,energy:'high',open:SAVED_DECK,later:new Set([waitId,freshId]),at:{},answers:{},deferred:{[waitId]:DEFER_CAP,[freshId]:1},rested:new Set<string>(),mine:{},pickState:{deferred:{[waitId]:DEFER_CAP,[freshId]:1}}});
 expect([d.shownLater.has(waitId),d.shownLater.has(freshId)]).toEqual([false,true]);
 expect(d.order).toEqual([waitId,freshId]);
});

test('a work-through card stays first in its deck when the user had marked it think later',()=>{
 const waits={...choice,key:'wait-pick'},fresh={...choice,key:'fresh-pick',asked:new Date(Date.now()-1000).toISOString()};
 const f=fleet([lane('a','build',[waits,fresh])]);
 const waitId=askInstance('a',waits.key,waits.asked),freshId=askInstance('a',fresh.key,fresh.asked);
 const d=deal({fleet:f,energy:'high',open:SAVED_DECK,later:new Set([waitId]),at:{},answers:{},deferred:{[waitId]:DEFER_CAP,[freshId]:1},rested:new Set<string>(),mine:{},pickState:{deferred:{[waitId]:DEFER_CAP,[freshId]:1}}});
 expect(d.order).toEqual([waitId,freshId]);
});

// A quick-answer sitting (ADR 0013). All data is synthetic.
const q=(key:string,extra:Partial<Ask>={}):Ask=>({...choice,key,question:`Synthetic question ${key}?`,...extra});
const step=(key:string,extra:Partial<Ask>={}):Ask=>({key,form:'step',step:'Press the example button.',how:'It is on the shelf.',reason:'Only the reader can reach it.',effort:'quick',asked:'2026-01-09T12:00:00Z',answerable:true,...extra});
const three=[{label:'A',effect:'a'},{label:'B',effect:'b'},{label:'C',effect:'c'}];
const quickKeys=(asks:Ask[],limits?:QuickLimits)=>askDecks(fleet([lane('a','build',asks)]),'low',{quick:limits}).flatMap(keys);

test('a quick sitting orders recommended picks, then actions, then one picture, then one analysis',()=>{
 const asks=[q('analysis',{effort:'read'}),q('picture',{diagram:{} as never}),step('action'),q('plain',{pick:undefined}),q('rec')];
 // analysis has effort read, so Low would not deal it by weight: the reader marked it quick
 const mine=Object.fromEntries(asks.map(a=>[askInstance('a',a.key,a.asked),'quick' as const]));
 const out=askDecks(fleet([lane('a','build',asks)]),'low',{mine}).flatMap(keys);
 expect(out).toEqual(['rec','plain','action','picture','analysis']);
});

test('a quick sitting keeps at most one picture choice and one analysis',()=>{
 const mine=(as:Ask[])=>Object.fromEntries(as.map(a=>[askInstance('a',a.key,a.asked),'quick' as const]));
 const asks=[q('p1',{diagram:{} as never}),q('p2',{diagram:{} as never}),q('n1',{effort:'read'}),q('n2',{effort:'read'})];
 expect(askDecks(fleet([lane('a','build',asks)]),'low',{mine:mine(asks)}).flatMap(keys)).toEqual(['p1','n1']);
});

test('a quick sitting leaves out what the crew can do, unchecked runs, three-option designs, open topics and results that need an experiment design',()=>{
 const asks=[q('ok'),q('crew',{crew_can_do:true}),step('run',{run_unchecked:true}),step('checked'),q('design',{choices:three}),{...discussion,effort:'quick'},q('experiment',{needs_experiment_design:true})];
 expect(quickKeys(asks).sort()).toEqual(['checked','ok']);
});

test('a quick sitting deals the item cap the reader set, not the default, when twelve picks are eligible',()=>{
 const picks=Array.from({length:12},(_,i)=>q(`k${i}`));
 expect(quickKeys(picks,{...QUICK_LIMITS,items:10})).toHaveLength(10);
 expect(quickKeys(picks)).toHaveLength(QUICK_LIMITS.items);
});

test('a quick sitting stops at the item cap and at the minute cap',()=>{
 const picks=Array.from({length:9},(_,i)=>q(`k${i}`,{asked:`2026-01-0${i+1}T12:00:00Z`}));
 expect(quickKeys(picks)).toHaveLength(QUICK_LIMITS.items);
 expect(quickKeys(picks,{...QUICK_LIMITS,items:20,minutes:3})).toHaveLength(3);
 expect(quickKeys(picks,{...QUICK_LIMITS,items:2})).toHaveLength(2);
});

test('the sitting is full at the cap, and after a failed step or a clarifying question',()=>{
 const f=fleet([lane('a','build',[q('a1'),q('a2'),q('a3'),step('a4')])]);
 const deck=askDecks(f,'low')[0],ans=(ids:string[],kind:SittingAnswer['kind'])=>Object.fromEntries(ids.map(id=>[id,{kind} as SittingAnswer]));
 const [one,...rest]=deck.cards.map(c=>c.id);
 expect(sittingFull(deck,ans([one],'choice'))).toBe(false);
 expect(sittingFull(deck,ans([one],'cannot'))).toBe(true);
 expect(sittingFull(deck,ans([one],'grill'))).toBe(true);
 expect(sittingFull(deck,ans([one,...rest],'choice'),{},undefined,99,{...QUICK_LIMITS,items:2})).toBe(true);
 expect(sittingFull(deck,ans([one,...rest],'choice'),{},undefined,99,{...QUICK_LIMITS,minutes:4})).toBe(true);
});

test('a size set by hand replaces only the item cap: a Can\'t do it answer or the minute cap still stops a Low sitting',()=>{
 const f=fleet([lane('a','build',[q('a1'),q('a2'),q('a3'),step('a4')])]);
 const deck=askDecks(f,'low')[0],[one,...rest]=deck.cards.map(card=>card.id);
 const ans=(ids:string[],kind:SittingAnswer['kind'])=>Object.fromEntries(ids.map(id=>[id,{kind} as SittingAnswer]));
 expect(sittingFull(deck,ans([one],'cannot'),{},10)).toBe(true);
 expect(sittingFull(deck,ans([one],'choice'),{},10)).toBe(false);
 expect(sittingFull(deck,ans([one],'choice'),{},1)).toBe(true);
 expect(sittingFull(deck,ans([one,...rest],'choice'),{},10,99,{...QUICK_LIMITS,minutes:4})).toBe(true);
});

test('a later energy correction changes which decks are dealt; with no correction the check-in label stands',()=>{
 const f=fleet([lane('a','build',[choice,think])]);
 const low={energy:'low' as const,at:100};
 expect(askDecks(f,sittingEnergy(low)).map(keys)).toEqual([['pick-store']]);
 expect(askDecks(f,sittingEnergy(low,[{energy:'ok',at:500}])).map(keys)).toEqual([['pick-store','pick-host']]);
});

test('only a choice, an own answer or a done step is observed energy; a skip, a stop or a grill is not',()=>{
 const kinds:SittingAnswer['kind'][]=['choice','own','done','skip','cannot','grill'];
 expect(kinds.map(kind=>carries({lane:'a',key:'k',kind,asked:'2026-01-01T12:00:00Z'}))).toEqual([true,true,true,false,false,false]);
});

test('a Can\'t do it answer makes the quick deck full, and a stopped quick deck deals only its answered card',()=>{
 const asks=[q('a1',{asked:'2026-01-01T12:00:00Z'}),q('a2',{asked:'2026-01-02T12:00:00Z'}),q('a3',{asked:'2026-01-03T12:00:00Z'})];
 const f=fleet([lane('a','build',asks)]);
 const one=askInstance('a','a1',asks[0].asked);
 const answers={[one]:{lane:'a',key:'a1',kind:'cannot',asked:asks[0].asked} as SittingAnswer};
 expect(keys(askDecks(f,'low',{answers,stopped:true})[0])).toEqual(['a1']);
 expect(quickDone(askDecks(f,'low',{answers})[0],answers)).toBe(true);
 expect(quickDone(askDecks(f,'low')[0],{[one]:{lane:'a',key:'a1',kind:'choice',asked:asks[0].asked} as SittingAnswer})).toBe(false);
});

test('a stopped quick deck deals no open card once 5 of 6 are sent; unstopped, the next 6 deal',()=>{
 const asks=Array.from({length:12},(_,i)=>q(`a${i+1}`,{asked:`2026-01-${String(i+1).padStart(2,'0')}T12:00:00Z`}));
 const f=fleet([lane('a','build',asks)]);
 const sent=new Set(asks.slice(0,5).map(ask=>askInstance('a',ask.key,ask.asked)));
 expect(keys(askDecks(f,'low',{gone:sent})[0])).toEqual(['a6','a7','a8','a9','a10','a11']);
 expect(askDecks(f,'low',{gone:sent,stopped:true})).toEqual([]);
});

test('the quick deck is full at its 6-item cap in every room: Glance does not stop it at 4 points',()=>{
 const asks=Array.from({length:8},(_,i)=>q(`g${i+1}`,{asked:`2026-01-${String(i+1).padStart(2,'0')}T12:00:00Z`}));
 const deck=askDecks(fleet([lane('a','build',asks)]),'low',{room:'glance'})[0];
 const answered=(n:number)=>Object.fromEntries(deck.cards.slice(0,n).map(card=>[card.id,{lane:'a',key:card.ask.key,kind:'choice',asked:card.ask.asked} as SittingAnswer]));
 expect(deck.cards).toHaveLength(6);
 expect([4,6].map(n=>sittingFull(deck,answered(n),{},undefined,4))).toEqual([false,true]);
});

test('a new check-in starts a quick sitting: an earlier Can\'t do it draft stays answered but does not stop or fill it',()=>{
 const asks=Array.from({length:8},(_,i)=>q(`r${i+1}`,{asked:`2026-01-${String(i+1).padStart(2,'0')}T12:00:00Z`}));
 const f=fleet([lane('a','build',asks)]);
 const draft={[askInstance('a','r1',asks[0].asked)]:{lane:'a',key:'r1',kind:'cannot',asked:asks[0].asked} as SittingAnswer};
 const deck=askDecks(f,'low',{answers:draft,sitting:new Set<string>()})[0];
 expect(keys(deck)).toEqual(['r1','r2','r3','r4','r5','r6','r7']);
 expect(sittingFull(deck,draft,{},undefined,4,QUICK_LIMITS,new Set<string>())).toBe(false);
});

test('a later energy correction outweighs the check-in label, and so does a heavier card the reader answered',()=>{
 const low={energy:'low' as const,at:100};
 expect(sittingEnergy(low)).toBe('low');
 expect(sittingEnergy(low,[{energy:'ok',at:500}])).toBe('ok');
 expect(sittingEnergy(low,[{energy:'ok',at:50}])).toBe('low'); // before the check-in: not a correction
 expect(sittingEnergy(low,[{energy:'ok',at:200},{energy:'high',at:300}])).toBe('high');
 expect(sittingEnergy(low,[],['quick','think'])).toBe('ok');
 expect(sittingEnergy({energy:'high',at:1},[],['quick'])).toBe('high');
});

test('a quick sitting keeps an answered card when a new pick arrives and would push it past the cap, so its stop still counts',()=>{
 const asks=[q('p1',{asked:'2026-01-01T12:00:00Z'}),q('p2',{asked:'2026-01-02T12:00:00Z'}),q('p3',{asked:'2026-01-03T12:00:00Z'}),q('p4',{asked:'2026-01-04T12:00:00Z'}),step('s1',{asked:'2026-01-05T12:00:00Z'}),step('s2',{asked:'2026-01-06T12:00:00Z'})];
 const s2=askInstance('a','s2','2026-01-06T12:00:00Z');
 const answers={[s2]:{lane:'a',key:'s2',kind:'cannot',asked:'2026-01-06T12:00:00Z'} as SittingAnswer};
 const deck=askDecks(fleet([lane('a','build',[...asks,q('new',{asked:'2026-02-01T12:00:00Z'})])]),'low',{answers})[0];
 expect(keys(deck)).toEqual(['p1','p2','p3','p4','new','s2']);
 expect(sittingFull(deck,answers)).toBe(true);
});

