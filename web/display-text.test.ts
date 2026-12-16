import {expect,test} from 'bun:test';
import {shownText} from './display-text';
test('machine tokens, pr tokens included, are dropped',()=>{
 expect(shownText('PR ready pr=https://example.test/o/r/pull/1 mode=direct-PR yolo=on')).toBe('PR ready');
 expect(shownText('waiting corr=abc123 pending-reply-id=r_9 on review')).toBe('waiting on review');
});
test('prose with = and backtick spans stay; a line of only tokens shows no message',()=>{
 expect(shownText('set a = b and keep `x=1` here')).toBe('set a = b and keep `x=1` here');
 expect(shownText('odd ` tick mode=x')).toBe('odd ` tick');
 expect(shownText('mode=direct-PR yolo=on')).toBe('no message');
 expect(shownText('pr=https://github.com/o/r/pull/5')).toBe('no message');
 expect(shownText('')).toBe('');
});
