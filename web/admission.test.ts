import {test,expect} from 'bun:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AdmissionWarnings,SimulationWarnings,WarnDot} from './admission';

const DIAGNOSTIC='missing, stale or failed reference validation certificate';

test('a Keys control carries a dot only while a diagnostic exists',()=>{
 expect(renderToStaticMarkup(createElement(WarnDot,{warnings:[DIAGNOSTIC]}))).toContain('class="warndot"');
 expect(renderToStaticMarkup(createElement(WarnDot,{warnings:[]}))).toBe('');
});

test('the Keys box lists the diagnostic open, and renders nothing without one',()=>{
 const html=renderToStaticMarkup(createElement(AdmissionWarnings,{warnings:[DIAGNOSTIC]}));
 expect(html).toContain('Model admission warnings</span>');
 expect(html).toContain(`<p>${DIAGNOSTIC}</p>`);
 expect(renderToStaticMarkup(createElement(AdmissionWarnings,{warnings:[]}))).toBe('');
});

test('the simulation page shows the diagnostic in a section collapsed by default',()=>{
 const html=renderToStaticMarkup(createElement(SimulationWarnings,{warnings:[DIAGNOSTIC]}));
 expect(html).toMatch(/^<details><summary>Model admission warnings<\/summary>/);
 expect(html).toContain(`<p>${DIAGNOSTIC}</p>`);
 expect(html).not.toContain(' open');
 expect(renderToStaticMarkup(createElement(SimulationWarnings,{warnings:[]}))).toBe('');
});
