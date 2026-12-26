import limits from './perf/budget.json';

export const budget=Object.freeze({...limits});

export type SimulationActivity={hidden:boolean;running:boolean;settled:boolean};
export type SpinActivity={hidden:boolean;spinning:boolean};

export function simulationTicks({hidden,running,settled}:SimulationActivity):boolean{return !hidden&&running&&!settled;}

export function spinTicks({hidden,spinning}:SpinActivity):boolean{return !hidden&&spinning;}

export function spinFrameDue(time:number,last:number):boolean{return time-last>budget.spinFrameMs;}
