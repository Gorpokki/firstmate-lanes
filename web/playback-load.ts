// Loading: recordings/index.json lists the files; each is one lane (docs/playback-recordings.md). URLs are relative to the page.
import {parseRecording} from './playback-model';
import type {Recording} from './playback-model';

export type Loaded={file:string;rec:Recording;steps:string[]};
type Node={type?:string;name?:string;children?:Node[]};
const stepsOf=(n:Node):string[]=>n.type==='step'&&n.name?[n.name]:(n.children??[]).flatMap(stepsOf);
const url=(path:string)=>new URL(path,document.baseURI).href;
const getJSON=async(path:string)=>{const r=await fetch(url(path),{cache:'no-store'});if(!r.ok)throw new Error(`${path}: ${r.status}`);return r.json();};
export async function loadRecordings():Promise<{loaded:Loaded[];errors:string[]}>{
 const index=await getJSON('recordings/index.json'),files:string[]=(Array.isArray(index?.recordings)?index.recordings:[]).filter((f:unknown)=>typeof f==='string'&&!f.includes('/')),loaded:Loaded[]=[],errors:string[]=[];
 for(const file of files){
  try{
   const rec=parseRecording(await getJSON(`recordings/${file}`));
   const steps=rec.lane.graph?await getJSON(`recordings/graphs/${rec.lane.graph}`).then(g=>stepsOf(g.root),()=>[]):[];
   loaded.push({file,rec,steps});
  }catch(e){errors.push(`${file}: ${e instanceof Error?e.message:e}`);}
 }
 return {loaded,errors};
}
