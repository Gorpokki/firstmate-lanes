import React from "react";
// The text a surface shows for a status line: bare name=value machine tokens are dropped, a pr=<url> token becomes
// `pr` (a link where the surface can show one), backtick spans and prose with " = " stay. A line that is only tokens
// falls back to the raw line. The stored text is unchanged. display_text.go holds the same rule for the terminal.
const TOKEN=/(^|\s)([a-z0-9_-]+)=(\S+)/g;
export function displayText(raw:string):{text:string;pr?:string} {
 const parts=raw.split('`');
 let pr:string|undefined;
 const strip=(s:string)=>s.replace(TOKEN,(_m,lead:string,name:string,value:string)=>{if(name==='pr'&&!pr&&/^https?:\/\//.test(value))pr=value;return lead;});
 const stripped=parts.length%2===1?parts.map((p,i)=>i%2?p:strip(p)).join('`'):strip(raw); // unbalanced backticks: no code spans
 const text=stripped.split(/\s+/).filter(Boolean).join(' ');
 return text?{text,pr}:{text:raw};
}
export const shownText=(raw:string)=>displayText(raw).text;
/** A lane's last word: the cleaned text, then a plain link when the line carried a pr= link. */
export const LastWord=({text,className}:{text:string;className?:string})=>{const {text:shown,pr}=displayText(text);return <p className={className}>{shown}{pr&&<> <a href={pr} target="_blank" rel="noreferrer">pull request</a></>}</p>;};
