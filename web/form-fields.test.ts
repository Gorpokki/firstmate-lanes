import {expect,test} from 'bun:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Settings} from './Playback';
import {DEFAULTS} from './playback-model';
import {ShipPicker} from './Simulation';

const fields=(html:string)=>html.match(/<(input|select|textarea)\b[^>]*>/g)??[];
const named=(tag:string)=>/\b(name|id)="[^"]+"/.test(tag);

test('every settings field has a name', () => {
 const tags=fields(renderToStaticMarkup(createElement(Settings,{cfg:DEFAULTS,set:()=>{}})));
 expect(tags.length).toBeGreaterThan(0);
 expect(tags.filter(t=>!named(t))).toEqual([]);
 const names=tags.map(t=>/name="([^"]+)"/.exec(t)![1]);
 expect(new Set(names).size).toBe(names.length);
});

test('the ship picker has a name', () => {
 const tags=fields(renderToStaticMarkup(createElement(ShipPicker,{meshes:[],setMeshId:()=>{}})));
 expect(tags.length).toBe(1);
 expect(tags.filter(t=>!named(t))).toEqual([]);
});
