import type {Lane} from './stations';
// A lane's shown name, made unique: lanes that share a name add their id, and a second mate's own lane adds its tag. A unique name stays as it is.
export function laneLabels(lanes:readonly Lane[]):Map<string,string>{
 const count=new Map<string,number>();
 for(const l of lanes)count.set(l.name,(count.get(l.name)??0)+1);
 const out=new Map<string,string>();
 for(const l of lanes){
  const base=(count.get(l.name)??0)>1?`${l.name} · ${l.id}`:l.name;
  out.set(l.id,l.kind==='secondmate'?`${base} · second mate`:base);
 }
 return out;
}
export const laneLabel=(labels:Map<string,string>,l:Lane)=>labels.get(l.id)??l.name;
