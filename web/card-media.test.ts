import {test,expect} from 'bun:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {reportShelf,type Lane,type Media} from './stations';
import {ChoicePicture,MediaList} from './CardMedia';
import {AskExtras} from './display-text';

const report=(key:string,at:string,read=false)=>({key,title:`Report ${key}`,summary:'Synthetic summary.',at,read});
const lane:Lane={id:'mate/route',name:'Route',home:'main',secondMate:'mate',state:'working',now:'n',asks:[],reports:[report('a','2026-01-01T00:00:00Z'),report('b','2026-01-02T00:00:00Z',true),report('c','2026-01-03T00:00:00Z')]};
const media=(file:string,kind:Media['kind'],extra:Partial<Media>={}):Media=>({file,kind,url:`/lane-media/x/${file}`,...extra});

test('the shelf puts unread reports newest first and keeps a report marked here as read',()=>{
 expect(reportShelf(lane).unread.map(r=>r.key)).toEqual(['c','a']);
 const shelf=reportShelf(lane,new Set(['mate/route|c|2026-01-03T00:00:00Z']));
 expect(shelf.unread.map(r=>r.key)).toEqual(['a']);
 expect(shelf.read.map(r=>r.key)).toEqual(['c','b']);
});

test('a card shows pictures, a before and after pair, a video and a page, and each choice picture beside its choice',()=>{
 const items=[media('a.png','picture'),media('old.png','picture',{side:'before'}),media('new.png','picture',{side:'after'}),media('clip.webm','video'),media('mock.html','page',{caption:'Mock'}),media('north.png','picture',{choice:0}),{file:'no-url.png',kind:'picture'} as Media];
 const html=renderToStaticMarkup(createElement(MediaList,{items}));
 expect(html).toContain('aria-label="Before and after"');
 expect(html).toContain('<video src="/lane-media/x/clip.webm" controls=""');
 expect(html).toContain('href="/lane-media/x/mock.html" target="_blank"');
 expect(html).not.toContain('north.png'); // shown beside its choice only
 expect(html).not.toContain('no-url.png'); // a lane with no media folder shows none
 expect(renderToStaticMarkup(createElement(ChoicePicture,{items,choice:0}))).toContain('src="/lane-media/x/north.png"');
 expect(renderToStaticMarkup(createElement(ChoicePicture,{items,choice:1}))).toBe('');
});

test('a sided item beyond the first before and after pair is still drawn, not dropped',()=>{
 const items=[media('old.png','picture',{side:'before'}),media('new.png','picture',{side:'after'}),media('old2.png','picture',{side:'before'}),media('new2.webm','video',{side:'after'})];
 const html=renderToStaticMarkup(createElement(MediaList,{items}));
 expect(html).toContain('src="/lane-media/x/old2.png"');
 expect(html).toContain('<video src="/lane-media/x/new2.webm"');
});

test('an ask with an explainer shows that report as the card body',()=>{
 const ask={key:'k',form:'choice',question:'Q?',reason:'r',effort:'read',asked:'2026-01-01T00:00:00Z',answerable:true,explainer:'a'};
 expect(renderToStaticMarkup(createElement(AskExtras,{ask,lane}))).toContain('aria-label="Explainer: Report a"');
 expect(renderToStaticMarkup(createElement(AskExtras,{ask:{...ask,explainer:'missing'},lane}))).not.toContain('Explainer');
});
