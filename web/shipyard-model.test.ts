import {test,expect} from 'bun:test';
import type {Lane} from './stations';
import {nameRows,namesShown,startZoom,yardOf} from './shipyard-model';
import {ISO,fitYard,yardCols,yardLayout} from './scenes';

test('a berth name breaks only between words and ends at a whole word',()=>{
 expect(nameRows('Compare three cache layers',12,3)).toEqual(['Compare','three cache','layers']);
 expect(nameRows('Compare three cache layers for the example lane',12,2)).toEqual(['Compare','three cache…']);
});

test('only a working lane is a hull in work, the one the drones build',()=>{
 const as=(state:string,sourceState=state)=>yardOf({state,sourceState} as Lane);
 expect(['needs you','waiting','working','done','holding'].map(s=>as(s))).toEqual(['lit','lit','hull','launched','scaffold']);
 expect(as('holding','working')).toBe('scaffold'); // gone quiet: no drones
 expect(as('needs you','blocked')).toBe('stalled');
});

test('a hyphen-joined name breaks after a hyphen, and inside a piece only when the piece alone is too wide',()=>{
 expect(nameRows('onboarding-guide-rewrite',14,3)).toEqual(['onboarding-','guide-rewrite']);
 expect(nameRows('infra-repo-architecture-review',16,3)).toEqual(['infra-repo-','architecture-','review']);
 expect(nameRows('api-retry-backoff',20,3)).toEqual(['api-retry-backoff']);
 expect(nameRows('cache-warmup-research',7,4)).toEqual(['cache-','warmup-','resear-','ch']);
 expect(nameRows('cache-warmup-research-plan-update',11,3)).toEqual(['cache-','warmup-','research-…']);
 expect(nameRows('infra-repo-architecture-review-notes',11,2)).toEqual(['infra-…']);
});

const yardOfLanes=(n:number)=>Array.from({length:n},(_,i)=>({id:`l${i}`,name:`lane ${i}`,yard:'hull' as const,color:'#fff',hot:false,failed:false}));
const startSpacing=(n:number,W:number,H:number,stacked:boolean)=>{
 const {berths}=yardLayout(yardOfLanes(n),()=>null,yardCols(n),26,27),fit=fitYard(berths,ISO.yaw,ISO.pitch,W,H,26);
 return 26*fit.fit*startZoom(fit.fit,26,fit.fitW,stacked);
};

test('a narrow side-by-side field with many lanes keeps every berth name at the start',()=>{
 expect(namesShown(startSpacing(20,560,400,false))).toBe(true);
 expect(namesShown(startSpacing(12,421,300,false))).toBe(true);
});

test('the stacked phone layout starts about 190 px from berth to berth, whatever the field width',()=>{
 expect(startSpacing(9,360,420,true)).toBeCloseTo(190,6);
});
