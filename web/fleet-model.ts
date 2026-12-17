import {fleetOrder,knownTime,stateColors,type Fleet,type Lane} from './stations';

export type FleetDisplay='grid'|'yard'|'shipping';
// A ship's live state as a word in a tinted pill; unknown evidence shows no pill.
export const SHIP_STATES:Record<string,string>={working:stateColors.working!,paused:stateColors.waiting!,blocked:stateColors['needs you']!,'pr ready':stateColors.done!,stale:stateColors.holding!};
export const shipPill=(lane:Lane)=>lane.shipState&&SHIP_STATES[lane.shipState]?{label:lane.shipState,color:SHIP_STATES[lane.shipState]!}:null;
export {shippingLanes} from './stations';

// Select by fleet identity, not position: on removal start at the first current ship.
export function shippingIndex(lanes:readonly Lane[],id:string,step=0):number{
 if(!lanes.length)return -1;
 const index=Math.max(0,lanes.findIndex(lane=>lane.id===id));
 return (index+step+lanes.length)%lanes.length;
}

// The heat grid's groups, in the board's order; the holding lanes have their own quiet row.
export const GROUPS:[string,string][]=[['needs you','Need you'],['waiting','Waiting, not on you'],['working','Working'],['done','Done']];
// The yardbar: the share of each lane state, and the filter of the ships the shipyard shows (holding hidden at first).
export const YARD_STATES:[string,string][]=[['needs you','need you'],['waiting','waiting'],['working','working'],['done','done'],['holding','holding']];
export const YARD_SHOWN=['needs you','waiting','working','done'];
// Gone quiet: a working lane with no word for two hours, which the reader holds; every other holding lane is parked.
export const goneQuiet=(lane:Lane)=>lane.state==='holding'&&lane.sourceState==='working';

// A done lane whose last change is older than this many days folds into one "older done lanes" row.
export const OLD_DONE_DAYS=14;
export const isOldDone=(lane:Lane,now=Date.now())=>lane.state==='done'&&now-knownTime(lane.updatedAt)>OLD_DONE_DAYS*864e5; // no or bad time: NaN, never old

export function deriveFleet(fleet:Fleet,now=Date.now()){
 const rows=fleetOrder(fleet),hold=rows.filter(lane=>lane.state==='holding'),quiet=hold.filter(goneQuiet).length;
 const old=rows.filter(lane=>isOldDone(lane,now));
 return {
  rows,hold,quiet,old,parked:hold.length-quiet,
  groups:GROUPS.map(([state,label])=>({state,label,lanes:rows.filter(lane=>lane.state===state&&!old.includes(lane)),old:state==='done'?old:[]})).filter(group=>group.lanes.length||group.old.length),
  shares:YARD_STATES.map(([state,label])=>({state,label,count:rows.filter(lane=>lane.state===state).length})).filter(share=>share.count),
 };
}
// The states the shipyard shows now: the stored filter while it shows any present state, else every present state.
export const shownStates=(shown:string[],present:string[])=>present.some(s=>shown.includes(s))?shown:present;
// One state's ships shown or hidden in the shipyard, from the states it shows now; a click that would hide every state the fleet has is refused and keeps the stored filter.
export function clickShown(shown:string[],state:string,present:string[]){
 const showing=shownStates(shown,present),next=showing.includes(state)?showing.filter(s=>s!==state):[...showing,state];
 return present.some(s=>next.includes(s))?next:shown;
}
// The ships the shipyard draws: the shown states, without the folded older done lanes until their row is opened.
export const yardLanes=(board:ReturnType<typeof deriveFleet>,showing:string[],older:boolean)=>board.rows.filter(lane=>showing.includes(lane.state)&&(older||!board.old.includes(lane)));
