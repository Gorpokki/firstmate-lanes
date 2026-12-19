import {test,expect} from 'bun:test';
import {askDecks,energyCounts,ROOM,roomFor,sittingFull,startRoom,keepRoom} from './ask-cards';
import {paceWords,type Ask,type Fleet,type Lane} from './stations';

const quick:Ask={key:'pick-store',form:'choice',question:'Which store keeps the example notes?',reason:'The notes move next week.',choices:[{label:'Files',effect:'One file per note'},{label:'Database',effect:'One table'}],effort:'quick',asked:'2026-01-09T12:00:00Z',answerable:true};
const think:Ask={...quick,key:'pick-host',effort:'read'};
const lane=(asks:Ask[]):Lane=>({id:'a',name:'a',home:'main',secondMate:'build',state:'needs you',now:'Example',asks});
const fleet=(lanes:Lane[]):Fleet=>({updatedAt:new Date().toISOString(),stationLanes:lanes,hiddenAsks:0,hiddenDecisions:0,autonomyShare:0,changedLanes:[]});

test('a phone-sized or touch-first device opens in Glance; a desk browser opens in Sitting',()=>{
 expect(roomFor({narrow:true,coarse:false})).toBe('glance');
 expect(roomFor({narrow:false,coarse:true})).toBe('glance');
 expect(roomFor({narrow:false,coarse:false})).toBe('sitting');
});

test('a room picked by hand wins over the device guess for this tab only',()=>{
 const kept=new Map<string,string>(),g=globalThis as Record<string,unknown>;
 const was={s:g.sessionStorage,m:g.matchMedia};
 g.sessionStorage={getItem:(k:string)=>kept.get(k)??null,setItem:(k:string,v:string)=>void kept.set(k,v)};
 g.matchMedia=(q:string)=>({matches:q.includes('pointer: coarse')});
 try{
  expect(startRoom()).toBe('glance');
  keepRoom('sitting');
  expect(startRoom()).toBe('sitting');
 }finally{g.sessionStorage=was.s;g.matchMedia=was.m;}
});

test('Glance deals quick cards only and fills at 4 points; Sitting keeps every weight for the energy and 8 points',()=>{
 const f=fleet([lane([quick,think])]);
 expect(askDecks(f,'ok',{room:'glance'}).flatMap(d=>d.cards.map(c=>c.ask.key))).toEqual(['pick-store']);
 expect(askDecks(f,'ok',{room:'sitting'}).flatMap(d=>d.cards.map(c=>c.ask.key)).sort()).toEqual(['pick-host','pick-store']);
 expect(energyCounts(f,{room:'glance'})).toEqual({low:1,ok:1,high:0});
 const deck=askDecks(f,'ok',{room:'sitting'})[0],answers=Object.fromEntries(deck.cards.map(c=>[c.id,{} as never]));
 expect([ROOM.glance.points,ROOM.sitting.points]).toEqual([4,8]);
 expect(sittingFull(deck,answers,{},undefined,ROOM.glance.points)).toBe(false); // 3 points
 expect(sittingFull(deck,answers,{},undefined,3)).toBe(true);
});

test('a Glance card whose weight the user changes stays in its deck until the check-in ends',()=>{
 const f=fleet([lane([quick])]);
 const id=askDecks(f,'low',{room:'glance'})[0].cards[0].id;
 expect(askDecks(f,'ok',{room:'glance',mine:{[id]:'think'}})).toEqual([]);
 expect(askDecks(f,'ok',{room:'glance',mine:{[id]:'think'},pinned:new Set([id])}).flatMap(d=>d.cards.map(c=>c.ask.key))).toEqual(['pick-store']);
});

test('the pace line counts this week in and out, and the age of the oldest open ask',()=>{
 const now=Date.parse('2026-12-18T12:00:00Z');
 expect(paceWords({new:5,closed:3,oldestAsked:'2026-12-14T12:00:00Z'},now)).toBe('this week: 5 new, 3 closed · oldest open: 4 days');
 expect(paceWords({new:0,closed:2},now)).toBe('this week: 0 new, 2 closed · oldest open: none');
});

// A long unbroken string (a path, a URL) in a card must wrap inside the card: otherwise a phone's layout viewport grows past the screen and the page is cut off on the right. The browser check at 360, 390 and 430 px lives in the PR evidence.
test('the Ask decks page wraps long unbroken text instead of growing wider than the phone',async()=>{
 const css=(await Bun.file(new URL('./AskCards.tsx',import.meta.url)).text()).match(/\.ad-page\{[^}]*\}/)?.[0]??'';
 expect(css).toContain('overflow-wrap:anywhere');
});
