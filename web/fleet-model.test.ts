import {test,expect} from 'bun:test';
import type {Fleet} from './stations';
import {clickShown,deriveFleet,goneQuiet,isOldDone,OLD_DONE_DAYS,shipPill,shippingIndex,shippingLanes,shownStates,yardLanes,YARD_SHOWN} from './fleet-model';

const lane=(id:string,state:string,sourceState=state)=>({id,name:id,state,sourceState,secondMate:'',home:'main',now:'',asks:[]});
const fleet:Fleet={updatedAt:'2026-01-10T12:00:00Z',hiddenAsks:0,hiddenDecisions:0,autonomyShare:.5,changedLanes:[],stationLanes:[lane('w','working'),lane('n','needs you'),lane('q','holding','working'),lane('p','holding','parked'),lane('b','holding','blocked'),lane('d','done')]};

test('Fleet groups lanes in play by state and counts the holding row as parked and gone quiet',()=>{
 const board=deriveFleet(fleet);
 expect(board.groups.map(g=>[g.state,g.lanes.map(l=>l.id)])).toEqual([['needs you',['n']],['working',['w']],['done',['d']]]);
 expect(board.hold.map(l=>l.id)).toEqual(['b','p','q']);
 expect([board.parked,board.quiet]).toEqual([2,1]);
 const present=board.shares.map(share=>share.state);
 expect(clickShown(['working'],'working',present)).toEqual(['working']); // the yard filter never hides every state the fleet has
 expect(clickShown(['working'],'done',present)).toEqual(['working','done']);
});

test('the shipyard shows the lanes it has when the stored filter hides them all',()=>{
 const held:Fleet={...fleet,stationLanes:[lane('q','holding','working'),lane('p','holding','parked')]};
 const present=deriveFleet(held).shares.map(share=>share.state);
 expect(present).toEqual(['holding']);
 expect(shownStates(YARD_SHOWN,present)).toEqual(['holding']);
 expect(shownStates(['working'],['needs you','done'])).toEqual(['needs you','done']);
 expect(shownStates(['working'],['working','done'])).toEqual(['working']);
});

test('a refused yard click keeps the holding-hidden default for a fleet that later works',()=>{
 const held:Fleet={...fleet,stationLanes:[lane('q','holding','working'),lane('p','holding','parked')]};
 const present=deriveFleet(held).shares.map(share=>share.state);
 const stored=clickShown(YARD_SHOWN,'holding',present);
 expect(stored).toBe(YARD_SHOWN);
 const worked:Fleet={...fleet,stationLanes:[lane('w','working'),lane('q','holding','working'),lane('p','holding','parked')]};
 const later=shownStates(stored,deriveFleet(worked).shares.map(share=>share.state));
 expect(later).toEqual(YARD_SHOWN);
 expect(later).toContain('working');
});

test('the yard filter keeps a working lane shown in a fleet of working and holding lanes',()=>{
 const worked:Fleet={...fleet,stationLanes:[lane('w','working'),lane('q','holding','working')]};
 const present=deriveFleet(worked).shares.map(share=>share.state);
 expect(present).toEqual(['working','holding']);
 expect(clickShown(YARD_SHOWN,'working',present)).toEqual(YARD_SHOWN);
 expect(clickShown(YARD_SHOWN,'holding',present)).toEqual([...YARD_SHOWN,'holding']);
});

test('gone quiet flags only a holding lane that says it works, never a parked one',()=>{
 expect(goneQuiet(lane('q','holding','working'))).toBe(true);
 expect(goneQuiet(lane('p','holding','paused'))).toBe(false);
 expect(goneQuiet(lane('w','working'))).toBe(false);
});

test('shipping follows the reading and selects by the full lane ID',()=>{
 const a={...lane('cargo','working'),shipping:true};
 const b={...lane('wing/cargo','working'),name:a.name,home:'wing',shipping:true};
 const unknown={...lane('unknown','working'),title:'Ship now'};
 const ships=shippingLanes({...fleet,stationLanes:[unknown,a,b]});
 expect(ships.map(l=>l.id)).toEqual(['cargo','wing/cargo']);
 expect(ships[shippingIndex(ships,a.id,-1)]?.id).toBe(b.id);
 expect(ships[shippingIndex(ships,b.id,1)]?.id).toBe(a.id);
 expect(shippingIndex([b,a],b.id)).toBe(0);
 expect(shippingIndex([a],b.id)).toBe(0);
 expect(shippingIndex([a],a.id,1)).toBe(0);
 expect(shippingIndex([],a.id)).toBe(-1);
});

test('a ship state pill names the state in words and shows nothing for unknown evidence',()=>{
 const ship=(shipState:string)=>({...lane('s','working'),shipState,bead:'sample-1'});
 expect(['working','paused','blocked','pr ready','stale'].map(state=>shipPill(ship(state))?.label)).toEqual(['working','paused','blocked','pr ready','stale']);
 expect(shipPill(ship('unknown'))).toBeNull();
 expect(shipPill(lane('s','working'))).toBeNull();
});

const NOW=Date.parse('2026-12-16T00:00:00Z'),ago=(days:number)=>new Date(NOW-days*864e5).toISOString();
const done=(id:string,days?:number)=>({...lane(id,'done'),updatedAt:days===undefined?undefined:ago(days)});

test('done lanes older than the cutoff fold out of their group; recent and undated ones stay',()=>{
 const f:Fleet={...fleet,stationLanes:[lane('w','working'),done('new',1),done('edge',OLD_DONE_DAYS-0.01),done('old',OLD_DONE_DAYS+1),done('older',60),done('undated')]};
 const board=deriveFleet(f,NOW),d=board.groups.find(g=>g.state==='done')!;
 expect(d.lanes.map(l=>l.id).sort()).toEqual(['edge','new','undated']);
 expect(d.old.map(l=>l.id).sort()).toEqual(['old','older']);
 expect(board.old).toHaveLength(2);
 expect(board.rows).toHaveLength(6); // the shipyard and its share still count every lane
 expect(board.groups.find(g=>g.state==='working')!.old).toEqual([]);
 expect(isOldDone({...lane('h','holding'),updatedAt:ago(90)},NOW)).toBe(false);
});

test('a done lane with Go zero time is unknown, not old',()=>{
 const f:Fleet={...fleet,stationLanes:[lane('w','working'),{...lane('zero','done'),updatedAt:'0001-01-01T00:00:00Z'}]};
 const board=deriveFleet(f,NOW),d=board.groups.find(g=>g.state==='done')!;
 expect(d.lanes.map(l=>l.id)).toEqual(['zero']);
 expect(board.old).toEqual([]);
});

test('a done group of only old lanes still shows, with every lane in its fold',()=>{
 const f:Fleet={...fleet,stationLanes:[lane('w','working'),done('a',20),done('b',30)]};
 const d=deriveFleet(f,NOW).groups.find(g=>g.state==='done')!;
 expect([d.lanes.length,d.old.map(l=>l.id).sort()]).toEqual([0,['a','b']]);
});

test('the shipyard leaves the older done ships out until the row opens',()=>{
 const board=deriveFleet({...fleet,stationLanes:[lane('w','working'),done('new',1),done('old',40)]},NOW);
 expect(yardLanes(board,YARD_SHOWN,false).map(l=>l.id).sort()).toEqual(['new','w']);
 expect(yardLanes(board,YARD_SHOWN,true).map(l=>l.id).sort()).toEqual(['new','old','w']);
 expect(yardLanes(board,['working'],true).map(l=>l.id)).toEqual(['w']);
});
