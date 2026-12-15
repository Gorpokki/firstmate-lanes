import {fleetOrder,stateColors,type Fleet,type Lane} from './stations';

export type FleetDisplay='grid'|'yard'|'shipping';
// A ship's live state as a word in a tinted pill; unknown evidence shows no pill.
export const SHIP_STATES:Record<string,string>={working:stateColors.working!,paused:stateColors.waiting!,blocked:stateColors['needs you']!,'pr ready':stateColors.done!};
export const shipPill=(lane:Lane)=>lane.shipState&&SHIP_STATES[lane.shipState]?{label:lane.shipState,color:SHIP_STATES[lane.shipState]!}:null;
export const shippingLanes=(fleet:Fleet)=>fleet.stationLanes.filter(lane=>lane.shipping);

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

export function deriveFleet(fleet:Fleet){
 const rows=fleetOrder(fleet),hold=rows.filter(lane=>lane.state==='holding'),quiet=hold.filter(goneQuiet).length;
 return {
  rows,hold,quiet,parked:hold.length-quiet,
  groups:GROUPS.map(([state,label])=>({state,label,lanes:rows.filter(lane=>lane.state===state)})).filter(group=>group.lanes.length),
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
