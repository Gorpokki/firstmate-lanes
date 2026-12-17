import {test,expect} from 'bun:test';
import {ageDays,askScopeIds,changedBoxLines,boardSummary,hiddenWords,findFoot,findLanes,fleetOrder,freshness,hiddenTicked,isOld,keepNeedingTicks,keepsKey,laneWords,listPreview,listRows,listTimeWords,overdue,returnedOnly,returnedWords,stateChanges,type Lane} from './stations';
import {Attention,Blurb,CAP,RecentActivity,blurbLabel,blurbTarget,blurbWords,kindOf,newest,oldestFirst} from './LaneOverview';
import {laneLabel,laneLabels} from './lane-labels';
import {buildSitting} from './sitting';
import {shippingLanes} from './fleet-model';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AgeBar,ListStation} from './ListStation';

const lane=(id:string,state:string,secondMate:string,asked:string)=>({id,name:id,state,secondMate,home:'main',now:'Example',asks:asked?[{key:id,form:'discussion',question:'Example?',reason:'Choose',effort:'quick',asked,answerable:true}]:[]});
const fleet={updatedAt:'2026-01-10T12:00:00Z',stationLanes:[lane('old','needs you','build','2026-01-09T12:00:00Z'),lane('new','needs you','design','2026-01-10T11:00:00Z'),lane('work','working','design',''),lane('parked','holding','','')],hiddenAsks:2,hiddenDecisions:0,autonomyShare:0.5,changedLanes:['work']};
const words=(row:{t:[string,string][]}[])=>row.map(part=>part.t.map(([w])=>w).join(''));

test('the List groups by second mate, all shown; each pill hides only its group; a hidden ticked lane stays ticked, is counted and enters the sitting',()=>{
 const ids=(r:ReturnType<typeof listRows>)=>r.groups.map(([m,rows])=>[m,rows.map(row=>row.lane.id)]);
 expect(ids(listRows(fleet,new Set(),Date.parse(fleet.updatedAt)))).toEqual([['build',['old']],['design',['new']]]);
 expect(listRows(fleet).mates).toEqual([['build',1],['design',1]]);
 const ticked=new Set(['old','new']);
 expect(ids(listRows(fleet,new Set(['build'])))).toEqual([['design',['new']]]);
 expect(ids(listRows(fleet,new Set(['design'])))).toEqual([['build',['old']]]);
 expect(listRows(fleet,new Set(['build','design'])).groups).toEqual([]);
 expect(hiddenTicked(fleet,ticked,new Set(['build']))).toBe(1);
 expect(hiddenTicked(fleet,ticked,new Set(['build','design']))).toBe(2);
 expect(hiddenTicked(fleet,ticked,new Set())).toBe(0);
 expect(buildSitting(fleet,[...ticked]).map(item=>item.lane.id).toSorted()).toEqual(['new','old']);
});

test('a lane with no asks has no tick box and never counts toward Decide',()=>{
 const noop=()=>{},board={...fleet,stationLanes:[lane('asked','needs you','build','2026-01-10T11:00:00Z'),lane('bare','needs you','build','')]};
 const html=renderToStaticMarkup(createElement(ListStation,{fleet:board,hidden:new Set<string>(),setHidden:noop,ticked:new Set(['asked']),tick:noop,selected:'',select:noop,openLane:noop,decide:noop}));
 expect(html.match(/class="tick"/g)?.length).toBe(1);
 expect(html).toContain('Tick asked to decide');
 expect(html).not.toContain('Tick bare');
 expect([...keepNeedingTicks(board,new Set(['asked','bare']))]).toEqual(['asked']);
 expect(hiddenTicked(board,new Set(['bare']),new Set(['build']))).toBe(0);
});

test('a lane with only read-only asks has no tick; a mixed lane still does',()=>{
 const ro=(id:string)=>{const l=lane(id,'needs you','build','2026-01-10T11:00:00Z');return {...l,asks:l.asks.map(a=>({...a,answerable:false}))};};
 const mixed=lane('mixed','needs you','build','2026-01-10T11:00:00Z'),board={...fleet,stationLanes:[ro('ro'),{...mixed,asks:[...ro('x').asks,...mixed.asks]}]};
 const noop=()=>{},html=renderToStaticMarkup(createElement(ListStation,{fleet:board,hidden:new Set<string>(),setHidden:noop,ticked:new Set<string>(),tick:noop,selected:'',select:noop,openLane:noop,decide:noop}));
 expect(html).not.toContain('Tick ro ');
 expect(html).toContain('Tick mixed ');
 expect([...keepNeedingTicks(board,new Set(['ro','mixed']))]).toEqual(['mixed']);
 expect(hiddenTicked(board,new Set(['ro']),new Set(['build']))).toBe(0);
});

test('a tick survives only while its lane needs you',()=>{
 expect([...keepNeedingTicks(fleet,new Set(['old','new','work','parked','unknown']))].toSorted()).toEqual(['new','old']);
 const answered={...fleet,stationLanes:fleet.stationLanes.map(l=>l.id==='old'?{...l,state:'working'}:l)};
 expect([...keepNeedingTicks(answered,new Set(['old','new']))]).toEqual(['new']);
});

test('the summary brightens only the need-you numbers and names what changed',()=>{
 const [state,since]=boardSummary(fleet);
 expect(words(state)).toEqual(['2 asks in 2 lanes need you','nothing else needs you','0 ships working','1 holding']);
 expect(state[0].t.filter(([,tone])=>tone==='need').map(([w])=>w)).toEqual(['2','2']);
 expect(words(since)).toEqual(['1 lane changed since your last look','50% ran without you','2 asks older than 7 days hidden']);
 expect(words(boardSummary({...fleet,stationLanes:[{...lane('work','working','',''),shipping:true,shipState:'working'}],changedLanes:[],hiddenAsks:0,hiddenDecisions:0})[0])).toEqual(['nothing needs you','1 ship working']);
});

test('the working count is the carousel\'s working ships, whatever each lane reports',()=>{
 // A second mate can hold while its crews ship, and a crew lane can report working while it ships through its mate.
 const ship=(id:string,state:string,shipState:string)=>({...lane(id,state,'',''),shipping:true,shipState});
 const mixed={...fleet,changedLanes:[],hiddenAsks:0,hiddenDecisions:0,stationLanes:[ship('mate','holding','working'),ship('ready','done','pr ready'),ship('stuck','holding','blocked'),ship('task','working','working'),lane('crew','working','mate',''),lane('idle','holding','','')]};
 const carousel=shippingLanes(mixed).filter(l=>l.shipState==='working').length;
 expect(carousel).toBe(2);
 expect(words(boardSummary(mixed)[0])).toEqual(['nothing needs you','2 ships working','3 holding']);
 expect(words(boardSummary({...mixed,stationLanes:[ship('ready','done','pr ready'),ship('stuck','working','blocked'),lane('crew','working','mate','')]})[0])).toEqual(['nothing needs you','0 ships working']);
 expect(words(boardSummary({...mixed,stationLanes:[]})[0])).toEqual(['nothing needs you','0 ships working']);
});

test('the strip and Find keep one lane order',()=>{
 expect(fleetOrder(fleet).map(l=>l.id)).toEqual(['old','new','work','parked']);
 expect(findLanes(fleet,'PAR').rows.map(l=>l.id)).toEqual(['parked']);
 const sentenced={...fleet,stationLanes:[{...lane('fallback','working','',''),title:'Compare three cache layers in the report'}]};
 expect(findLanes(sentenced,'cache layers').rows.map(l=>l.id)).toEqual(['fallback']);
 expect(findLanes(sentenced,'fallback').rows.map(l=>l.id)).toEqual(['fallback']);
 expect(findLanes(fleet,'  ').n).toBe(0);
 expect(findFoot('zz',0,0)).toBe('No lane has this name.');
});

test('only a lane whose state changed since the reading before lights',()=>{
 expect(stateChanges(null,fleet)).toEqual([]);
 expect(stateChanges({old:'needs you',new:'waiting',work:'working'},fleet)).toEqual(['new']);
});

test('a lane without a status time says its time is unknown',()=>{
 // The server sends Go's zero time.Time for a lane with no status file or record.
 const quiet={...lane('quiet','holding','',''),updatedAt:'0001-01-01T00:00:00Z'};
 expect(laneWords(quiet)).toBe('last word time unknown');
 expect(laneWords({...quiet,updatedAt:'2026-01-10T11:00:00Z'},Date.parse(fleet.updatedAt))).toBe('last word 1 hour ago');
});

test('freshness names old data as a save',()=>{
 const at=Date.parse(fleet.updatedAt);
 expect(freshness(fleet.updatedAt,at+30000)).toBe('Live');
 expect(freshness(fleet.updatedAt,at+5*60000)).toBe('Updated 5 min ago');
 expect(freshness(fleet.updatedAt,at+3*3600000)).toBe('Saved 3 hours ago');
 expect(isOld(fleet.updatedAt,at+9*60000)).toBe(false);
 expect(isOld(fleet.updatedAt,at+10*60000)).toBe(true);
});

test('an ask is overdue from 5.5 days, and that is the day its sixth segment lights tall',()=>{
 const day=1440;
 expect(overdue(5.4*day)).toBe(false);
 expect(overdue(5.5*day)).toBe(true);
 expect(ageDays(5.4*day)).toBe(5);
 expect(ageDays(5.5*day)).toBe(6);
});

test('a tick box keeps only space; a text field keeps every key; a button keeps enter and space',()=>{
 const tick={tagName:'INPUT',type:'checkbox'},text={tagName:'INPUT',type:'text'},button={tagName:'BUTTON'};
 for(const key of ['a','l','f','Enter','/','c','?'])expect(keepsKey(tick,key)).toBe(false);
 expect(keepsKey(tick,'Space')).toBe(true);
 for(const el of [text,{tagName:'INPUT',type:'search'},{tagName:'TEXTAREA'},{tagName:'SELECT'},{tagName:'DIV',isContentEditable:true}])
  for(const key of ['f','Enter','Space','/'])expect(keepsKey(el,key)).toBe(true);
 expect([keepsKey(button,'Enter'),keepsKey(button,'Space'),keepsKey(button,'f')]).toEqual([true,true,false]);
 expect([keepsKey({tagName:'BODY'},'Enter'),keepsKey({tagName:'BODY'},'Space'),keepsKey(null,'f')]).toEqual([false,false,false]);
});

const returnedLane=(id:string,returnedSince:string,updatedAt:string,asked='')=>({...lane(id,'needs you','build',asked),invalidAsks:1,returnedSince,updatedAt});
const boardOf=(...stationLanes:Lane[])=>({updatedAt:'2026-01-10T12:00:00Z',hiddenAsks:0,hiddenDecisions:0,autonomyShare:0,changedLanes:[],stationLanes}) as unknown as Fleet;
const ageOf=(board:Fleet,id:string)=>listRows(board,new Set(),Date.parse(board.updatedAt)).groups.flatMap(([,rows])=>rows).find(r=>r.lane.id===id)?.age;

test('a returned status-line decision takes its age from the decision, not the latest note',()=>{
 const board=boardOf(returnedLane('ann','2026-01-10T11:00:00Z','2026-01-10T08:00:00Z'),returnedLane('zed','2026-01-05T12:00:00Z','2026-01-10T11:59:00Z'));
 expect(fleetOrder(board).map(l=>l.id)).toEqual(['zed','ann']);
 expect(ageOf(board,'zed')).toBe(5*1440);
});

test('a blocked preview reads the cleaned line, so a leading token does not add a second Blocked prefix',()=>{
 const tokened={...lane('tokened','needs you','build',''),now:'corr=abc blocked on CI'} as unknown as Lane;
 expect(listPreview({lane:tokened,age:NaN})).toBe('blocked on CI');
});

test('a record block keeps its reason beside its malformed-ask count; a status-line return shows only its count',()=>{
 const block={...lane('blocked','needs you','build',''),invalidAsks:2,now:'Waiting on the owner to pick the route'} as unknown as Lane;
 const returned={...lane('returned','needs you','build',''),invalidAsks:1,returnedSince:'2026-01-10T11:00:00Z'} as unknown as Lane;
 const asked={...lane('asked','needs you','build','2026-01-10T11:00:00Z'),invalidAsks:1} as unknown as Lane;
 expect(listPreview({lane:block,age:NaN})).toBe('Blocked: Waiting on the owner to pick the route');
 expect(returnedOnly(block)).toBe(false);
 expect(listPreview({lane:returned,age:NaN})).toBe('1 open status-line decision');
 expect(returnedOnly(returned)).toBe(true);
 expect(listPreview({lane:asked,ask:asked.asks[0],age:NaN})).toBe('Example?');
});

test('an undated status-line decision stays unknown despite a later update',()=>{
 const board=boardOf(returnedLane('undated','0001-01-01T00:00:00Z','2026-01-10T11:59:00Z'),returnedLane('recent','2026-01-10T11:00:00Z','2026-01-10T08:00:00Z'),returnedLane('week','','2026-01-10T11:00:00Z','2026-01-03T12:00:00Z'));
 expect(fleetOrder(board).map(l=>l.id)).toEqual(['week','recent','undated']);
 const rows=listRows(board,new Set(),Date.parse(board.updatedAt)).groups[0][1];
 expect(rows.map(r=>r.lane.id)).toEqual(['week','recent','undated']);
 expect(Number.isNaN(ageOf(board,'undated'))).toBe(true);
 expect(rows.map(listTimeWords)).toEqual(['Ask age: 7 days','Decision age: 1 h','Decision time unknown']);
});

test('a lane with a real ask sorts before a lane with only returned status-line decisions, each group oldest first',()=>{
 const board=boardOf(returnedLane('old-returned','2026-01-01T12:00:00Z','2026-01-10T11:00:00Z'),lane('new-ask','needs you','build','2026-01-09T12:00:00Z'),lane('old-ask','needs you','build','2026-01-05T12:00:00Z'),returnedLane('new-returned','2026-01-08T12:00:00Z','2026-01-10T11:00:00Z'));
 const rows=listRows(board,new Set(),Date.parse(board.updatedAt)).groups[0][1];
 expect(rows.map(r=>r.lane.id)).toEqual(['old-ask','new-ask','old-returned','new-returned']);
});

test('returned status-line decisions are counted in plain words, singular and plural',()=>{
 const two={...returnedLane('two','2026-01-10T11:00:00Z','2026-01-10T11:00:00Z'),invalidAsks:2} as unknown as Lane;
 expect(listPreview({lane:two,age:NaN})).toBe('2 open status-line decisions');
 expect(returnedWords(1)).toBe('1 open status-line decision held by the crew.');
 expect(returnedWords(60)).toBe('60 open status-line decisions held by the crew.');
});

test('a block shows the latest lane update, and an undated block does not invent an age',()=>{
 const blocked=lane('zeta','needs you','build','');
 const board=boardOf(returnedLane('alpha','0001-01-01T00:00:00Z','2026-01-10T11:59:00Z'),
  {...blocked,updatedAt:'2026-01-08T12:00:00Z'},{...blocked,id:'quiet',name:'quiet',updatedAt:'0001-01-01T00:00:00Z'});
 expect(fleetOrder(board).map(l=>l.id)).toEqual(['zeta','alpha','quiet']);
 const rows=listRows(board,new Set(),Date.parse(board.updatedAt)).groups[0][1];
 expect(rows.map(listTimeWords)).toEqual(['Updated 2 days ago','Update time unknown','Decision time unknown']);
});

test('only real asks show age bars; List and Ask both mark the sixth day overdue at 5.5 days',()=>{
 const ago=(days:number)=>new Date(Date.now()-days*86400000).toISOString(),noop=()=>{};
 const board=boardOf(lane('week','needs you','',ago(6.6)),lane('edge','needs you','',ago(5.5)),lane('under','needs you','',ago(5.5-1/1440)),
  {...lane('block','needs you','',''),updatedAt:ago(6.8)},returnedLane('decision',ago(6.1),ago(1)));
 const bars=(html:string)=>[...html.matchAll(/<span class="agebar"([^>]*)>(.*?)<\/span>/g)].map(([,attrs,segs])=>[attrs.trim(),(segs.match(/class="od"/g)||[]).length]);
 const list=renderToStaticMarkup(createElement(ListStation,{fleet:board,hidden:new Set<string>(),setHidden:noop,ticked:new Set<string>(),tick:noop,selected:'',select:noop,openLane:noop,decide:noop}));
 const want=[['role="img" aria-label="Overdue"',2],['role="img" aria-label="Overdue"',1],['role="img" aria-label="Age"',0]];
 expect(bars(list)).toEqual(want);
 expect([6.6,5.5,5.5-1/1440].flatMap(days=>bars(renderToStaticMarkup(createElement(AgeBar,{minutes:days*1440}))))).toEqual(want);
});

test('the List labels each column over its own values, groups by second mate and hides only the groups whose pill is off',()=>{
 const noop=()=>{},html=(hidden:Set<string>)=>renderToStaticMarkup(createElement(ListStation,{fleet,hidden,setHidden:noop,ticked:new Set<string>(),tick:noop,selected:'',select:noop,openLane:noop,decide:noop}));
 const sections=(markup:string)=>[...markup.matchAll(/<section aria-label="([^"]+)"/g)].map(m=>m[1]);
 const all=html(new Set());
 expect(sections(all)).toEqual(['build','design']);
 for(const label of ['Time','Lane','Asks','Ask or status'])expect(all).toContain(`>${label}</span>`);
 expect(all).not.toContain('Showing');
 expect(all).toContain('Ask squares: one per day · orange: overdue');
 expect(all).toContain('Quick ask: Example?');
 const omitted=renderToStaticMarkup(createElement(ListStation,{fleet:{...fleet,stationLanes:[{...lane('mixed','needs you','build','2026-01-10T11:00:00Z'),invalidAsks:2}]},hidden:new Set<string>(),setHidden:noop,ticked:new Set<string>(),tick:noop,selected:'',select:noop,openLane:noop,decide:noop}));
 expect(omitted).toContain('title="2 open status-line decisions · Example?"');
 const off=html(new Set(['build']));
 expect(sections(off)).toEqual(['design']);
 expect(off).toContain('aria-pressed="false"');
 expect(off).toContain('Showing 1 of 2 lanes');
});

test('a backlog hold reads as held, with its note and age; no since-date keeps the age unknown; a mixed lane ages by its decision, not its hold',()=>{
 const held=(id:string,since:string,extra={})=>({...lane(id,'needs you','build',''),invalidAsks:1,held:1,holdNote:'Pick the route',heldSince:since,updatedAt:'2026-01-10T11:59:00Z',...extra}) as unknown as Lane;
 const board=boardOf(held('dated','2026-01-05T12:00:00Z'),held('undated','0001-01-01T00:00:00Z'),held('mixed','2026-01-05T12:00:00Z',{invalidAsks:2,returnedSince:'2026-01-09T12:00:00Z'}));
 const rows=listRows(board,new Set(),Date.parse(board.updatedAt)).groups[0][1];
 expect(rows.map(r=>[r.lane.id,listTimeWords(r),listPreview(r)])).toEqual([
  ['dated','Hold age: 5 days','Held: Pick the route'],
  ['mixed','Decision age: 1 day','1 open status-line decision and 1 open hold'],
  ['undated','Hold time unknown','Held: Pick the route']]);
 expect(returnedWords(1,1)).toBe('1 open hold waits on you.');
 expect(returnedWords(2,2)).toBe('2 open holds wait on you.');
 expect(returnedWords(3,1)).toBe('2 open status-line decisions held by the crew and 1 open hold waits on you.');
});

test('the hidden-by-age words split asks from status-line decisions and leave out a zero part',()=>{
 expect(hiddenWords(3,0)).toBe('3 asks older than 7 days hidden');
 expect(hiddenWords(0,114)).toBe('114 status-line decisions older than 7 days hidden');
 expect(hiddenWords(1,1)).toBe('1 ask and 1 status-line decision older than 7 days hidden');
 expect(hiddenWords(3,114)).toBe('3 asks and 114 status-line decisions older than 7 days hidden');
 expect(hiddenWords(0,0)).toBe('');
});

test('changed box: no last look, saved unchanged, saved changed',()=>{
 const f={...fleet,changedLanes:[] as string[]};
 const fmt=(iso:string)=>`at ${iso}`;
 expect(changedBoxLines(f,fmt)).toEqual({look:'No last look saved yet'});
 const saved={...f,lastLookAt:'2026-01-10T11:00:00Z'};
 expect(changedBoxLines(saved,fmt)).toEqual({look:'Last look: at 2026-01-10T11:00:00Z',none:'No lane changed since your last look.'});
 expect(changedBoxLines({...saved,changedLanes:['work']},fmt)).toEqual({look:'Last look: at 2026-01-10T11:00:00Z',none:undefined});
});

test('same shown name: add the lane id; a second mate\'s own lane adds its tag; a unique name stays',()=>{
 const named=(id:string,name:string,mate:string,kind?:string)=>({...lane(id,'working',mate,''),name,kind});
 const label=(lanes:Lane[])=>{const m=laneLabels(lanes);return lanes.map(l=>laneLabel(m,l));};
 expect(label([named('m1/a','Alpha','m1'),named('m1/b','Beta','m1')])).toEqual(['Alpha','Beta']);
 expect(label([named('m1/a','Alpha','m1'),named('m1/b','Alpha','m1'),named('m1/c','Alpha','m1'),named('m1/d','Beta','m1')])).toEqual(['Alpha · m1/a','Alpha · m1/b','Alpha · m1/c','Beta']);
 expect(label([named('m1','Alpha','','secondmate'),named('m1/m1','Alpha','m1')])).toEqual(['Alpha · m1 · second mate','Alpha · m1/m1']);
 expect(label([named('m1/a','Runner farm','m1'),named('m1/b','runner-farm','m1'),named('m1/c','Beta','m1')])).toEqual(['Runner farm · m1/a','runner-farm · m1/b','Beta']);
 expect(label([named('m1','Alpha','','secondmate')])).toEqual(['Alpha · second mate']);
});

const dec=(key:string,at:string,hold=false)=>({key,at,text:`Decision ${key}. More words follow.`,hold});
const openLane=(asks:number,decisions:ReturnType<typeof dec>[],invalid=decisions.length)=>({...returnedLane('x','2026-01-10T11:00:00Z','2026-01-10T11:00:00Z'),asks:Array.from({length:asks},(_,i)=>({key:`a${i}`,question:`Q${i}`,answerable:true})),decisions,invalidAsks:invalid}) as unknown as Lane;

test('the blurb counts asks and decisions in plain words, and hides when nothing is open',()=>{
 expect(blurbWords(openLane(3,Array.from({length:22},(_,i)=>dec(`d${i}`,'2026-01-10T11:00:00Z'))))).toBe('3 open asks and 22 open decisions need attention');
 expect(blurbWords(openLane(1,[]))).toBe('1 open ask needs attention');
 expect(blurbWords(openLane(0,[dec('d','2026-01-10T11:00:00Z')]))).toBe('1 open decision needs attention');
 expect(blurbWords(openLane(0,[]))).toBeUndefined();
});

test('the blurb goes to the Ask station with only asks open, and to the open-issues view with any decision',()=>{
 expect(blurbTarget(openLane(2,[]))).toBe('ask');
 expect(blurbTarget(openLane(2,[dec('d','2026-01-10T11:00:00Z')]))).toBe('issues');
 expect(blurbTarget(openLane(0,[],4))).toBe('issues'); // counted decisions with no text still open the view
});

test('open decisions list oldest first, an undated one last',()=>{
 const list=[dec('c','2026-01-10T12:00:00Z'),dec('undated','0001-01-01T00:00:00Z'),dec('a','2026-01-10T10:00:00Z')];
 expect(oldestFirst(list).map(d=>d.key)).toEqual(['a','c','undated']);
});

test('recent activity shows the newest six lines, newest first',()=>{
 const lines=Array.from({length:9},(_,i)=>({at:`2026-01-10T1${i}:00:00Z`,state:'working',text:`step ${i}`}));
 expect(CAP).toBe(6);
 expect(newest(lines).map(l=>l.text)).toEqual(['step 8','step 7','step 6','step 5','step 4','step 3']);
 expect(newest(lines.slice(0,2)).map(l=>l.text)).toEqual(['step 1','step 0']);
});

test('a decision verb names the line even when its text mentions an answer or a PR',()=>{
 expect(kindOf({at:'',state:'needs-decision',text:'Need your answer on the cache size'})).toBe('Decision opened');
 expect(kindOf({at:'',state:'blocked',text:'Should PR #40 be merged first?'})).toBe('Decision opened');
 expect(kindOf({at:'',state:'resolved',text:'Answered the cache question'})).toBe('Decision closed');
 expect(kindOf({at:'',state:'captain-hold',text:'Wait for PR #12 to be merged'})).toBe('Decision opened');
 expect(kindOf({at:'',state:'captain-held',text:'Answered the cache question'})).toBe('Decision held');
});

test('a lane whose asks cannot be answered here shows why and never sends the captain to an empty Ask station',()=>{
 const readOnly={...openLane(0,[]),home:'local',secondMate:'',asks:[{key:'x',question:'Question x?',answerable:false}]} as unknown as Lane;
 expect(blurbTarget(readOnly)).toBe('issues');
 expect(renderToStaticMarkup(createElement(Blurb,{lane:readOnly,onOpen:()=>{}}))).toContain('see why');
 const view=renderToStaticMarkup(createElement(Attention,{lane:readOnly,askHere:()=>{},back:()=>{}}));
 expect(view).toContain('Local drop-in lanes have no owning home');
 expect(view).not.toContain('answer in the Ask station');
});

test('asks in a lane record that the board could not read are counted without text and link to no log',()=>{
 const record={...openLane(0,[]),invalidAsks:2} as Lane;
 expect(blurbWords(record)).toBe('2 unreadable asks need attention');
 const view=renderToStaticMarkup(createElement(Attention,{lane:record,askHere:()=>{},back:()=>{}}));
 expect(view).toContain('2 asks in the lane record could not be read');
 expect(view.match(/<button/g)).toHaveLength(1);
});

test('a lane whose only open items are backlog holds says they wait on you; holds are counted apart from decisions',()=>{
 const holds={...openLane(0,[dec('h','2026-01-10T11:00:00Z',true)]),held:1} as Lane;
 expect(blurbWords(holds)).toBe('1 open hold needs attention');
 expect(renderToStaticMarkup(createElement(Blurb,{lane:holds,onOpen:()=>{}}))).toContain('see what waits on you');
 const view=renderToStaticMarkup(createElement(Attention,{lane:holds,askHere:()=>{},back:()=>{}}));
 expect(view).toContain('1 open hold · waiting on you');
 expect(view).not.toContain('the crew holds these');
 const mixed={...openLane(0,[dec('d','2026-01-10T11:00:00Z'),dec('h','2026-01-10T11:00:00Z',true)]),held:1} as Lane;
 expect(blurbWords(mixed)).toBe('1 open decision and 1 open hold need attention');
 const mixedView=renderToStaticMarkup(createElement(Attention,{lane:mixed,askHere:()=>{},back:()=>{}}));
 expect(mixedView).toContain('1 open decision · the crew holds these');
 expect(mixedView).toContain('1 open hold · waiting on you');
 expect(renderToStaticMarkup(createElement(Blurb,{lane:mixed,onOpen:()=>{}}))).toContain('open the list');
});

test('opening one lane from the blurb scopes the Ask station to that lane and leaves the List ticks alone',()=>{
 const ticked=new Set(['A','B']);
 expect([...askScopeIds(ticked,'C')]).toEqual(['C']);
 expect([...askScopeIds(ticked)]).toEqual(['A','B']);
 expect([...ticked]).toEqual(['A','B']);
});

test('recent activity counts the whole status log and reports a failed read',()=>{
 const page=Array.from({length:100},(_,i)=>({at:'2026-01-10T11:00:00Z',state:'working',text:`step ${i}`}));
 expect(renderToStaticMarkup(createElement(RecentActivity,{recent:{lines:page,total:250,from:0},failed:false,openLog:()=>{}}))).toContain('full status log, 250 lines');
 expect(renderToStaticMarkup(createElement(RecentActivity,{recent:null,failed:true,openLog:()=>{}}))).toContain('could not be read');
});

test('the blurb link label names what the click opens, for every mix of open items',()=>{
 const ro=(n:number)=>Array.from({length:n},(_,i)=>({key:`r${i}`,question:'Q',answerable:false}));
 const an=(n:number)=>Array.from({length:n},(_,i)=>({key:`a${i}`,question:'Q',answerable:true}));
 const D=dec('d','2026-01-10T11:00:00Z'),H=dec('h','2026-01-10T11:00:00Z',true);
 const mk=(asks:object[],decisions:ReturnType<typeof dec>[],unread=0)=>({...openLane(0,decisions,decisions.length+unread),asks}) as unknown as Lane;
 const cases:[string,Lane,string][]=[
  ['answerable asks only',mk(an(2),[]),'answer them ▸'],
  ['read-only asks only',mk(ro(1),[]),'see why ▸'],
  ['answerable and read-only asks',mk([...an(1),...ro(1)],[]),'open the list ▸'],
  ['decisions only',mk([],[D]),'see what the crew holds ▸'],
  ['holds only',mk([],[H]),'see what waits on you ▸'],
  ['unreadable asks only',mk([],[],2),'see what the record needs ▸'],
  ['asks and holds',mk(an(1),[H]),'open the list ▸'],
  ['read-only asks and holds',mk(ro(1),[H]),'open the list ▸'],
  ['decisions and holds',mk([],[D,H]),'open the list ▸'],
  ['holds and unreadable asks',mk([],[H],1),'open the list ▸'],
  ['decisions and unreadable asks',mk([],[D],1),'open the list ▸'],
  ['asks and decisions',mk(an(1),[D]),'open the list ▸'],
 ];
 for(const [name,lane,label] of cases){expect([name,blurbLabel(lane)]).toEqual([name,label]);expect(renderToStaticMarkup(createElement(Blurb,{lane,onOpen:()=>{}}))).toContain(label);}
});
