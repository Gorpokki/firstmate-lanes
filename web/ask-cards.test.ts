import {test,expect} from 'bun:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {askDecks,currentId,deckOrder,doorCounts,openCards,pointsOf,QUICK_PULL,SAVED_DECK,sittingFull,stepFrom,weightCounts} from './ask-cards';
import {askInstance} from './sitting';
import {AskCards} from './AskCards';
import type {Ask,Fleet,Lane} from './stations';

const choice:Ask={key:'pick-store',form:'choice',question:'Which store keeps the example notes?',reason:'The notes move next week.',choices:[{label:'Files',effect:'One file per note'},{label:'Database',effect:'One table'}],pick:1,pick_reason:'Search is faster.',effort:'quick',asked:'2026-01-09T12:00:00Z',answerable:true};
const discussion:Ask={key:'plan-scope',form:'discussion',topic:'How far the example plan goes',must_decide:['The first step','Who reviews it'],reason:'The plan blocks the next build.',effort:'read',asked:'2026-01-08T12:00:00Z',answerable:true};
const older:Ask={...choice,key:'old-quick',question:'Which colour is the example shed?',asked:'2026-01-01T12:00:00Z'};
const lane=(id:string,secondMate:string,asks:Ask[],extra:Partial<Lane>={}):Lane=>({id,name:id,home:'main',secondMate,state:asks.length?'needs you':'working',now:'Example',asks,...extra});
const fleet=(lanes:Lane[]):Fleet=>({updatedAt:new Date().toISOString(),stationLanes:lanes,hiddenAsks:0,hiddenDecisions:0,autonomyShare:0,changedLanes:[]});
const keys=(deck:{cards:{ask:Ask}[]})=>deck.cards.map(card=>card.ask.key);

test('the deep session has a deck per second mate, or per lane when it has none, oldest first; quick asks are in the quick pull',()=>{
 const decks=askDecks(fleet([lane('a','build',[choice,discussion,{...discussion,key:'old-plan',asked:'2026-01-01T12:00:00Z'}]),lane('Garden shed','',[{...discussion,key:'shed'},older]),lane('c','',[]),lane('d','design',[],{invalidAsks:2})]),'deep');
 expect(decks.map(d=>[d.name,keys(d),d.returned])).toEqual([['build',['old-plan','plan-scope'],0],['Garden shed',['shed'],0],['design',[],2]]);
});

test('the quick pull is one deck of the quick asks from every lane: asks that name waiting crew work first, then the oldest',()=>{
 const blocking={...choice,key:'blocks',waits_on_this:'The example build.'};
 const decks=askDecks(fleet([lane('a','build',[choice,discussion,blocking]),lane('Garden shed','',[older])]),'quick');
 expect(decks.map(d=>[d.name,keys(d)])).toEqual([[QUICK_PULL,['blocks','old-quick','pick-store']]]);
});

test('one count for every lane, split by weight; a saved card waits first in the deep session; sent and read-only cards leave',()=>{
 const f=fleet([lane('a','build',[choice,discussion,{...older,answerable:false}])]);
 const saved=new Set([askInstance('a','pick-store',choice.asked)]),gone=new Set([askInstance('a','plan-scope',discussion.asked)]);
 expect(weightCounts(openCards(f))).toEqual({quick:1,think:1,deep:0});
 const deep=askDecks(f,'deep',saved,gone);
 expect(deep.map(d=>[d.name,keys(d),d.readOnly])).toEqual([[SAVED_DECK,['pick-store'],0]]);
 expect(askDecks(f,'quick',saved,gone).map(d=>[d.name,keys(d),d.readOnly])).toEqual([[QUICK_PULL,[],1]]);
});

test('a sitting is full at eight points: quick is one point, think two',()=>{
 const deck=askDecks(fleet([lane('a','build',[1,2,3,4].map(n=>({...discussion,key:`plan-${n}`})))]),'deep')[0];
 const answer=(n:number)=>Object.fromEntries(deck.cards.slice(0,n).map(card=>[card.id,{lane:'a',key:card.ask.key,kind:'skip' as const,asked:card.ask.asked}]));
 expect([pointsOf(deck.cards),sittingFull(deck,answer(3)),sittingFull(deck,answer(4))]).toEqual([8,false,true]);
});

test('think later moves a card to the end of its deck; back and next walk the order, past the end is the deck end',()=>{
 const deck=askDecks(fleet([lane('a','build',[choice,{...choice,key:'two'},older])]),'quick')[0],[first,second,third]=deck.cards.map(card=>card.id);
 const order=deckOrder(deck,new Set([first]));
 expect(order).toEqual([second,third,first]);
 expect([stepFrom(order,second,1),stepFrom(order,first,1),stepFrom(order,null,-1),stepFrom(order,second,-1)]).toEqual([third,null,first,second]);
});

test('the page opens on the quick pull: one count for every lane, both doors, and the pull tile with a start button',()=>{
 const html=renderToStaticMarkup(createElement(AskCards,{fleet:fleet([lane('a','build',[choice,discussion]),lane('Garden shed','',[older])]),error:''}));
 for(const text of ['Ask decks','3</b> to answer across every lane · 2 quick · 1 think · 0 deep','Quick pull · 2','Deep session · 1','Start · 2','2 points'])expect(html).toContain(text);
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
 expect(doorCounts(null,new Set(),new Set())).toEqual({counts:{quick:0,think:0,deep:0},quick:0,deep:0});
});
