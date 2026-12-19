import React,{useState} from 'react';
import {ageWords,freshness,returnedWords,type Fleet} from './stations';
import {minutesSince} from './sitting';
import {askContexts,type AskCard,type AskContext} from './ask-cards';
import {AskDiagram} from './AskDiagram';
import {AskExtras} from './display-text';
import {ChoicePicture} from './CardMedia';

// /ask-cards: the open asks as cards, grouped by context, for reading only. The page reads the fleet the board
// already polls; it has no choice, note or send control, and makes no request of its own.
const plural=(n:number,word:string)=>`${n} ${word}${n===1?'':'s'}`;

function Card({card:{lane,ask},context}:{card:AskCard;context:string}){
 const q=ask.question||ask.step||ask.topic||ask.key,crew=ask.pick!==undefined&&!!ask.choices?.[ask.pick];
 const [hover,setHover]=useState<number|null>(null);
 return <article className="ac-card" aria-label={q}>
  <div className="ac-top"><span className="ac-chip">{ask.form==='discussion'?'discussion':ask.form==='step'?'to-do':'choice'}</span><span className={`ac-chip ${ask.effort}`}>{ask.effort==='quick'?'quick':'to read'}</span></div>
  <h3 className="ac-q">{q}</h3>
  <dl className="ac-facts">
   <div><dt>lane</dt><dd>{lane.name}</dd></div>
   <div><dt>waiting</dt><dd>{ageWords(minutesSince(ask.asked))}</dd></div>
   <div><dt>effort</dt><dd>{ask.effort==='quick'?'quick pick':'read first'}</dd></div>
   <div><dt>context</dt><dd>{context}</dd></div>
  </dl>
  {ask.reason&&<aside className="ac-why"><b>Why it matters</b> {ask.reason}</aside>}
  <AskExtras ask={ask} lane={lane}/>
  {ask.diagram&&<AskDiagram diagram={ask.diagram} choice={hover}/>}
  {ask.form==='step'
   ?<p className="ac-why"><b>How</b> {ask.how}</p>
   :ask.form==='discussion'
   ?<ul className="ac-must" aria-label="Must decide">{ask.must_decide!.map((m,i)=><li key={i}>{m}</li>)}</ul>
   :<ol className="ac-opts" aria-label="Choices">{ask.choices!.map((c,i)=><li key={i} className={crew&&ask.pick===i?'rec':''} onMouseEnter={()=>setHover(i)} onMouseLeave={()=>setHover(null)}>
     <span className="n">{i+1}</span><ChoicePicture items={ask.media} choice={i}/><span>{c.label}{c.effect&&<small>{c.effect}</small>}</span>{crew&&ask.pick===i&&<em>crew pick</em>}
    </li>)}</ol>}
  {crew&&ask.pick_reason&&<p className="ac-dim">Crew pick because: {ask.pick_reason}</p>}
  {!crew&&ask.no_pick_reason&&<p className="ac-dim">No crew pick: {ask.no_pick_reason}</p>}
 </article>;
}

function Context({c}:{c:AskContext}){
 return <section className="ac-ctx" aria-label={c.name}>
  <h2 className="ac-h"><span>{c.name}</span><small>{c.cards.length?plural(c.cards.length,'open ask'):'nothing to answer'}</small></h2>
  {c.returned>0&&<p className="ac-dim">{returnedWords(c.returned,c.held)}</p>}
  <div className="ac-grid">{c.cards.map(card=><Card key={`${card.lane.id}|${card.ask.key}`} card={card} context={c.name}/>)}</div>
 </section>;
}

export function AskCards({fleet,error}:{fleet:Fleet|null;error:string}){
 const contexts=fleet?askContexts(fleet):[],open=contexts.reduce((n,c)=>n+c.cards.length,0);
 return <main className="ac-page">
  <style>{CSS}</style>
  <header className="ac-head">
   <h1>Ask cards <small>read only</small></h1>
   <span className="ac-dim">{fleet?freshness(fleet.updatedAt):''}</span>
   <a className="link" href="/">back to the board</a>
  </header>
  <p className="ac-dim">The open asks, grouped by second mate. Nothing on this page answers or sends; answer in the board's Ask station.</p>
  {error&&<p role="alert">{error}</p>}
  {!fleet?<p role="status">{error?'The fleet is unavailable.':'Reading fleet…'}</p>
   :!open?<p className="ac-empty" role="status">No ask waits for your answer.</p>:null}
  {contexts.map(c=><Context key={c.name} c={c}/>)}
 </main>;
}

const CSS=`
.ac-page{max-width:1280px;margin:0 auto;padding:24px 28px 60px;display:flex;flex-direction:column;gap:14px}
.ac-head{display:flex;align-items:baseline;gap:8px 24px;flex-wrap:wrap;border-bottom:4px solid var(--f1);padding-bottom:12px}
.ac-head h1{margin:0;font:600 30px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--peach)}
.ac-head h1 small{font-size:15px;color:var(--dim);margin-left:10px}
.ac-head .link{margin-left:auto;color:var(--dim);font:600 14px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase}
.ac-dim{margin:0;color:var(--dim);font-size:16px}
.ac-empty{font:500 30px/1.2 var(--body);margin:20px 0}
.ac-ctx{display:flex;flex-direction:column;gap:12px;margin-top:14px}
.ac-h{display:flex;align-items:baseline;gap:14px;margin:0;font:600 21px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;padding-left:14px;border-left:9px solid var(--f2);border-radius:4px}
.ac-h small{color:var(--dim);font-size:14px}
.ac-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:16px}
.ac-card{display:flex;flex-direction:column;gap:12px;padding:16px 18px;border:1px solid #4A4252;border-left:9px solid var(--red);border-radius:12px;background:#0E0B11;min-width:0}
.ac-top{display:flex;gap:8px}
.ac-chip{font:600 12.5px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;padding:5px 10px;border-radius:999px;background:#3A3042;color:var(--peach)}
.ac-chip.quick{background:#2F3A2E;color:#BFE3B4}
.ac-q{margin:0;font:500 25px/1.2 var(--body);color:#FFF4DC;text-wrap:balance;overflow-wrap:anywhere}
.ac-facts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:0}
.ac-facts dt{font:600 12px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--dim)}
.ac-facts dd{margin:3px 0 0;font-size:15.5px;overflow-wrap:anywhere}
.ac-why{background:#1A1520;border-radius:8px;padding:10px 12px;font-size:16.5px;color:#D9CDBD;white-space:pre-line}
.ac-why b{color:var(--peach);font-weight:600;margin-right:4px}
.ac-opts,.ac-must{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
.ac-opts li{display:flex;align-items:center;gap:12px;border:1.5px solid #5E5560;border-radius:999px;padding:0 18px 0 0;min-height:44px;overflow:hidden;font-size:18px}
.ac-opts li.rec{border-color:#E8DCCB}
.ac-opts .n{align-self:stretch;width:42px;flex:none;display:grid;place-items:center;background:#3A3042;color:var(--peach);font:500 16px/1 Menlo,monospace}
.ac-opts small{display:block;color:var(--dim);font-size:.85em}
.ac-opts em{margin-left:auto;font:600 12.5px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;font-style:normal;color:var(--text);white-space:nowrap}
.ac-must{list-style:disc;padding-left:1.3em;font-size:17px}
@media (max-width:760px){.ac-page{padding:14px 12px 40px}.ac-grid{grid-template-columns:1fr}.ac-facts{grid-template-columns:repeat(2,minmax(0,1fr))}.ac-q{font-size:21px}.ac-opts li{font-size:16.5px}}
`;
