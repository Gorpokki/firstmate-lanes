import {test,expect} from 'bun:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {askContexts} from './ask-cards';
import {AskCards} from './AskCards';
import type {Ask,Fleet,Lane} from './stations';

const choice:Ask={key:'pick-store',form:'choice',question:'Which store keeps the example notes?',reason:'The notes move next week.',choices:[{label:'Files',effect:'One file per note'},{label:'Database',effect:'One table'}],pick:1,pick_reason:'Search is faster.',effort:'quick',asked:'2026-01-09T12:00:00Z',answerable:true};
const discussion:Ask={key:'plan-scope',form:'discussion',topic:'How far the example plan goes',must_decide:['The first step','Who reviews it'],reason:'The plan blocks the next build.',effort:'read',asked:'2026-01-08T12:00:00Z',answerable:true};
const lane=(id:string,secondMate:string,asks:Ask[],extra:Partial<Lane>={}):Lane=>({id,name:id,home:'main',secondMate,state:asks.length?'needs you':'working',now:'Example',asks,...extra});
const fleet=(lanes:Lane[]):Fleet=>({updatedAt:new Date().toISOString(),stationLanes:lanes,hiddenAsks:0,hiddenDecisions:0,autonomyShare:0,changedLanes:[]});

test('cards group by second mate, oldest ask first; returned decisions count without cards',()=>{
 const contexts=askContexts(fleet([lane('a','build',[choice]),lane('b','build',[discussion]),lane('c','',[]),lane('d','design',[],{invalidAsks:2})]));
 expect(contexts.map(c=>[c.name,c.cards.map(card=>card.ask.key),c.returned])).toEqual([['build',['plan-scope','pick-store'],0],['design',[],2]]);
});

test('the page shows the current asks with their real choices and effects, and has no answer control',()=>{
 const html=renderToStaticMarkup(createElement(AskCards,{fleet:fleet([lane('a','build',[choice]),lane('b','',[discussion])]),error:''}));
 for(const text of ['Which store keeps the example notes?','The notes move next week.','Files','One file per note','Database','crew pick','Search is faster.','How far the example plan goes','The first step','no second mate','build'])expect(html).toContain(text);
 expect(html).not.toMatch(/<(button|input|textarea|select|form)\b/);
});

test('a card draws the ask\'s diagram; its only buttons are the drawing\'s own view controls',()=>{
 const drawn:Ask={...choice,diagram:{kind:'flow',title:'Where the notes go',nodes:[{id:'notes',label:'Example notes'},{id:'store',label:'Database'}],links:[{from:'notes',to:'store'}]}};
 const html=renderToStaticMarkup(createElement(AskCards,{fleet:fleet([lane('a','build',[drawn])]),error:''}));
 expect(html).toContain('Where the notes go');
 expect(html.replace(/<figure[\s\S]*?<\/figure>/g,'')).not.toMatch(/<(button|input|textarea|select|form)\b/);
});

test('an empty fleet says nothing waits, and a failed first read says the fleet is unavailable',()=>{
 expect(renderToStaticMarkup(createElement(AskCards,{fleet:fleet([lane('c','build',[])]),error:''}))).toContain('No ask waits for your answer.');
 const down=renderToStaticMarkup(createElement(AskCards,{fleet:null,error:'Error: 503'}));
 expect(down).toContain('The fleet is unavailable.');
 expect(down).toContain('Error: 503');
});
