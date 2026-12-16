import {test,expect} from 'bun:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AdmissionWarnings,WarnDot,Warnings} from './admission';

const render=(w:string[])=>renderToStaticMarkup(createElement(Warnings.Provider,{value:w},createElement(WarnDot),createElement(AdmissionWarnings)));

test('with a diagnostic the Keys box lists it and the Keys control carries a dot',()=>{
 const html=render(['missing, stale or failed reference validation certificate']);
 expect(html).toContain('warndot');
 expect(html).toContain('Model admission warnings</span>');
 expect(html).toContain('missing, stale or failed reference validation certificate');
});

test('without a diagnostic there is no dot and no list',()=>{
 expect(render([])).toBe('');
});
