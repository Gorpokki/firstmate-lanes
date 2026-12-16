import {expect,test} from 'bun:test';
import {displayText,shownText} from './display-text';
test('machine tokens are dropped and a pr token becomes a link',()=>{
 expect(displayText('PR ready pr=https://example.test/o/r/pull/1 mode=direct-PR yolo=on')).toEqual({text:'PR ready',pr:'https://example.test/o/r/pull/1'});
 expect(shownText('waiting corr=abc123 pending-reply-id=r_9 on review')).toBe('waiting on review');
 expect(displayText('x pr=javascript:alert(1)').pr).toBeUndefined();
});
test('prose with = and backtick spans stay; token-only lines fall back to raw',()=>{
 expect(shownText('set a = b and keep `x=1` here')).toBe('set a = b and keep `x=1` here');
 expect(shownText('mode=direct-PR yolo=on')).toBe('mode=direct-PR yolo=on');
 expect(shownText('odd ` tick mode=x')).toBe('odd ` tick');
});
