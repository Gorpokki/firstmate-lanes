import {mateOf,type Lane} from './stations';
// A lane's shown name, made unique: lanes that share a name add their id, and the second mate when ids repeat too. A unique name stays as it is.
export function laneLabels(lanes:readonly Lane[]):Map<string,string>{
 const out=new Map<string,string>();
 for(const name of new Set(lanes.map(l=>l.name))){
  const same=lanes.filter(l=>l.name===name);
  for(const l of same){
   const clash=same.length>1,idRepeats=same.filter(o=>o.id===l.id).length>1;
   out.set(`${l.id}|${mateOf(l)}`,!clash?name:idRepeats?`${name} · ${l.id} · ${mateOf(l)}`:`${name} · ${l.id}`);
  }
 }
 return out;
}
export const laneLabel=(labels:Map<string,string>,l:Lane)=>labels.get(`${l.id}|${mateOf(l)}`)??l.name;
