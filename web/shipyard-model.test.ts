import {test,expect} from 'bun:test';
import type {Lane} from './stations';
import {nameRows,yardOf} from './shipyard-model';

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
});
