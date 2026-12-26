import {fleetOrder,knownTime,stateColors,type Fleet,type Lane} from './stations';

export type FleetDisplay='grid'|'yard'|'shipping';
export const SHIP_STATES:Record<string,string>={working:stateColors.working!,paused:stateColors.waiting!,blocked:stateColors['needs you']!,'pr ready':stateColors.done!,stale:stateColors.holding!};
export const shipPill=(lane:Lane)=>lane.shipState&&SHIP_STATES[lane.shipState]?{label:lane.shipState,color:SHIP_STATES[lane.shipState]!}:null;
export {shippingLanes} from './stations';

export function shippingIndex(lanes:readonly Lane[],id:string,step=0):number{
 if(!lanes.length)return -1;
 const index=Math.max(0,lanes.findIndex(lane=>lane.id===id));
 return (index+step+lanes.length)%lanes.length;
}

export const GROUPS:[string,string][]=[['needs you','Need you'],['waiting','Waiting, not on you'],['working','Working'],['done','Done']];
export const YARD_STATES:[string,string][]=[['needs you','need you'],['waiting','waiting'],['working','working'],['done','done'],['holding','holding']];
export const YARD_SHOWN=['needs you','waiting','working','done'];
export const goneQuiet=(lane:Lane)=>lane.state==='holding'&&lane.sourceState==='working';

export const OLD_DONE_DAYS=14;
export const isOldDone=(lane:Lane,now=Date.now())=>lane.state==='done'&&now-knownTime(lane.updatedAt)>OLD_DONE_DAYS*864e5;

export function deriveFleet(fleet:Fleet,now=Date.now()){
 const rows=fleetOrder(fleet),hold=rows.filter(lane=>lane.state==='holding'),quiet=hold.filter(goneQuiet).length;
 const old=rows.filter(lane=>isOldDone(lane,now));
 return {
  rows,hold,quiet,old,parked:hold.length-quiet,
  groups:GROUPS.map(([state,label])=>({state,label,lanes:rows.filter(lane=>lane.state===state&&!old.includes(lane)),old:state==='done'?old:[]})).filter(group=>group.lanes.length||group.old.length),
  shares:YARD_STATES.map(([state,label])=>({state,label,count:rows.filter(lane=>lane.state===state).length})).filter(share=>share.count),
 };
}
export const shownStates=(shown:string[],present:string[])=>present.some(s=>shown.includes(s))?shown:present;
export function clickShown(shown:string[],state:string,present:string[]){
 const showing=shownStates(shown,present),next=showing.includes(state)?showing.filter(s=>s!==state):[...showing,state];
 return present.some(s=>next.includes(s))?next:shown;
}
export const yardLanes=(board:ReturnType<typeof deriveFleet>,showing:string[],older:boolean)=>board.rows.filter(lane=>showing.includes(lane.state)&&(older||!board.old.includes(lane)));
