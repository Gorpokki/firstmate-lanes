import React from "react";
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
