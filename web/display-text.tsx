import React from "react";
import type {Ask,Lane} from "./stations";
import {MediaList,ReportBody,explainerOf} from "./CardMedia";
// The text a surface shows for a status line: bare name=value machine tokens are dropped (a pr=<url> token too),
// backtick spans and prose with " = " stay. A line that is only tokens shows "no message"; an empty line stays empty.
// The stored text is unchanged. display_text.go holds the same rule for the terminal.
const TOKEN=/(^|\s)[a-z0-9_-]+=\S+/g;
const NO_MESSAGE='no message';
export function shownText(raw:string):string {
 const parts=raw.split('`');
 const strip=(s:string)=>s.replace(TOKEN,'$1');
 const stripped=parts.length%2===1?parts.map((p,i)=>i%2?p:strip(p)).join('`'):strip(raw); // unbalanced backticks: no code spans
 const text=stripped.split(/\s+/).filter(Boolean).join(' ');
 return text||(raw.trim()?NO_MESSAGE:'');
}
/** A lane's last word: the cleaned text, muted when the line held only tokens. */
export const LastWord=({text,className}:{text:string;className?:string})=>{const shown=shownText(text);return <p className={className} style={shown===NO_MESSAGE?{color:'var(--dim)'}:undefined}>{shown}</p>;};

// An ask's explainer, context and media, when it carries them. Each picture opens full size in a new tab.
export function AskExtras({ask,lane}:{ask:Ask;lane?:Lane}){
 const explainer=explainerOf(lane,ask.explainer);
 return <>
  {explainer&&<details className="explainer" open aria-label={`Explainer: ${explainer.title}`}><summary><span className="mkind">explainer</span><b>{explainer.title}</b></summary><ReportBody report={explainer}/></details>}
  {ask.detail&&<p className="adetail">{ask.detail}</p>}
  {!!ask.pictures?.length&&<div className="apics" aria-label="Pictures">{ask.pictures.map((picture,i)=><a key={picture.url} href={picture.url} target="_blank" rel="noreferrer"><img src={picture.url} alt={picture.caption||`Picture ${i+1}`} loading="lazy"/>{picture.caption&&<span>{picture.caption}</span>}</a>)}</div>}
  <MediaList items={ask.media}/>
 </>;
}
