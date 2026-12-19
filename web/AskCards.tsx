import React,{useEffect,useRef,useState} from 'react';
import {ageWords,freshness,returnedWords,type Fleet} from './stations';
import {acceptedAsks,answerFor,minutesSince,undoAnswer,type DeliveryResult,type SittingAnswer,type SittingItem} from './sitting';
import {askDecks,currentId,deckOrder,doorCounts,loadSaved,pointsOf,QUICK_PULL,SAVED_DECK,SITTING_POINTS,sittingFull,stepFrom,storeSaved,weightOf,type AskCard,type Deck,type Door} from './ask-cards';
import {answerWords,StepActions} from './AskStation';
import {AskDiagram} from './AskDiagram';
import {AskExtras} from './display-text';
import {ChoicePicture} from './CardMedia';

// /ask-cards: the open asks as decks behind two doors, a quick pull and a deep session (ADR 0011). A deck opens one
// card at a time. A pick marks the card and does not move on; Next moves on. Think later moves a card to the end of
// its deck; Save for the next deep session moves it to the first deck of that door. A deck's answers go to Firstmate
// together, through the answer intake: at its end, when its sitting is full, or when the user stops and sends.
type Answers=Record<string,SittingAnswer>;
type Props={fleet:Fleet|null;error:string;onConfirm?:(answers:SittingAnswer[])=>Promise<DeliveryResult[]>};
const plural=(n:number,word:string)=>`${n} ${word}${n===1?'':'s'}`;
const question=(card:AskCard)=>card.ask.question||card.ask.step||card.ask.topic||card.ask.key;
const itemOf=(card:AskCard):SittingItem=>({lane:card.lane,ask:card.ask,ref:card.id,round:0});
const crewPick=(card:AskCard)=>card.ask.pick!==undefined&&!!card.ask.choices?.[card.ask.pick];
const isEditing=(target:EventTarget|null)=>target instanceof HTMLElement&&!!target.closest('input,textarea,select,[contenteditable=true]');
const K=({k}:{k:string})=><kbd className="k">{k}</kbd>;
const toggled=(set:ReadonlySet<string>,id:string)=>{const next=new Set(set);next.has(id)?next.delete(id):next.add(id);return next;};
const emptyDeck=(name:string):Deck=>({name,cards:[],readOnly:0,returned:0,held:0});

function Doors({door,quick,deep,set}:{door:Door;quick:number;deep:number;set:(d:Door)=>void}){
 return <div className="ad-doors" role="group" aria-label="Kind of sitting">
  <button aria-pressed={door==='quick'} onClick={()=>set('quick')}>Quick pull · {quick}<small>quick asks from every lane</small></button>
  <button aria-pressed={door==='deep'} onClick={()=>set('deep')}>Deep session · {deep}<small>think and deep asks, one context at a time</small></button>
 </div>;
}

function Tile({deck,n,answered,started,open}:{deck:Deck;n:number;answered:number;started:boolean;open:()=>void}){
 const total=deck.cards.length;
 return <section className={`ad-tile${total?'':' empty'}${deck.name===SAVED_DECK?' saved':''}`} aria-label={deck.name}>
  <h2>{deck.name}</h2>
  <p className="ad-count"><b>{total}</b> to answer</p>
  <div className="ad-bar" role="img" aria-label={`${answered} of ${total} answered`}><i style={{width:`${total?answered/total*100:0}%`}}/></div>
  <p className="ad-dim">{[total&&plural(pointsOf(deck.cards),'point'),deck.name===SAVED_DECK&&'saved by you, comes first',answered&&`${answered} answered, not sent`,deck.readOnly&&`${deck.readOnly} read only`].filter(Boolean).join(' · ')}</p>
  {deck.returned>0&&<p className="ad-dim">{returnedWords(deck.returned,deck.held)}</p>}
  {total?<button className="ad-go" onClick={open}>{started?'Continue':'Start'} · {total}<K k={String(n)}/></button>:<span className="ad-none">Nothing to answer here</span>}
 </section>;
}

type CardProps={card:AskCard;given?:SittingAnswer;later:boolean;saved:boolean;noteRef:React.RefObject<HTMLInputElement|null>;ownRef:React.RefObject<HTMLInputElement|null>;save:(a:SittingAnswer)=>void};
type ChoiceProps={card:AskCard;i:number;chosen:boolean;rec:boolean;pick:()=>void;hover:(i:number|null)=>void};
function ChoiceButton({card,i,chosen,rec,pick,hover}:ChoiceProps){
 const choice=card.ask.choices![i];
 return <button className={`ad-opt${chosen?' chosen':''}${rec?' rec':''}`} aria-pressed={chosen} onClick={pick} onMouseEnter={()=>hover(i)} onMouseLeave={()=>hover(null)} onFocus={()=>hover(i)} onBlur={()=>hover(null)}>
  <kbd>{i+1}</kbd><ChoicePicture items={card.ask.media} choice={i}/><span>{choice.label}{choice.effect&&<small>{choice.effect}</small>}</span>{rec&&<em>★ crew pick</em>}
 </button>;
}
type ChoicesProps={card:AskCard;given?:SittingAnswer;noteRef:React.RefObject<HTMLInputElement|null>;save:(a:SittingAnswer)=>void};
function Choices({card,given,noteRef,save}:ChoicesProps){
 const {ask}=card,item=itemOf(card),crew=crewPick(card),chosen=given?.kind==='choice'?given.choice:undefined;
 const [hover,setHover]=useState<number|null>(null);
 return <>
  {ask.diagram&&<AskDiagram diagram={ask.diagram} choice={hover??chosen}/>}
  <div className="ad-opts" role="group" aria-label="Choices">{(ask.choices||[]).map((choice,i)=><ChoiceButton key={`${i}-${choice.label}`} card={card} i={i} chosen={chosen===i} rec={crew&&ask.pick===i} pick={()=>save(answerFor(item,'choice',i,noteRef.current?.value))} hover={setHover}/>)}</div>
  {crew&&ask.pick_reason&&<p className="ad-dim">★ {ask.pick_reason}</p>}
  {!crew&&ask.no_pick_reason&&<p className="ad-dim">No crew pick: {ask.no_pick_reason}</p>}
  {!!ask.choices?.length&&<input ref={noteRef} className="ad-note" maxLength={300} defaultValue={given?.kind==='choice'?given.note:''} placeholder="Note for the crew, sent with your pick (optional)" aria-label="Note for the crew, sent with your pick" autoComplete="off" onBlur={event=>{if(given?.kind==='choice')save(answerFor(item,'choice',given.choice,event.currentTarget.value));}}/>}
 </>;
}

// A to-do card's drawing and its Done, Can't do it and Skip.
function Step({card,given,save}:{card:AskCard;given?:SittingAnswer;save:(a:SittingAnswer)=>void}){
 const item=itemOf(card);
 return <div className="ad-step">
  {card.ask.diagram&&<AskDiagram diagram={card.ask.diagram}/>}
  <StepActions given={given} done={()=>save(answerFor(item,'done'))} cannot={text=>save(answerFor(item,'cannot',undefined,text))} skip={()=>save(answerFor(item,'skip'))}/>
 </div>;
}

function OwnAnswer({given,ownRef,keep}:{given?:SittingAnswer;ownRef:React.RefObject<HTMLInputElement|null>;keep:(text:string)=>void}){
 return <form className="ad-own" onSubmit={event=>{event.preventDefault();const text=String(new FormData(event.currentTarget).get('own')??'').trim();if(text){keep(text);(document.activeElement as HTMLElement|null)?.blur();}}}>
  <kbd>o</kbd><input ref={ownRef} name="own" defaultValue={given?.kind==='own'?given.text:''} placeholder="Your own answer, if no choice fits" aria-label="Your own answer" autoComplete="off" onKeyDown={event=>{if(event.key==='Escape')event.currentTarget.blur();}}/><button type="submit">keep my answer</button>
 </form>;
}

function Chips({card,later,saved}:{card:AskCard;later:boolean;saved:boolean}){
 const {ask,lane}=card,weight=weightOf(ask);
 return <div className="ad-chips"><span>{ask.form==='step'?'to-do':ask.form}</span><span className={weight}>{weight}</span>{later&&<span className="later">think later</span>}{saved&&<span className="later">saved for deep session</span>}<span className="ad-dim">{lane.name} · waiting {ageWords(minutesSince(ask.asked))}</span></div>;
}
// Why the card matters: its reason, the crew work waiting on it, what a discussion must decide, and how to do a to-do step.
function Why({ask}:{ask:AskCard['ask']}){
 return <>
  {ask.reason&&<p className="ad-why"><b>Why it matters</b> {ask.reason}</p>}
  {ask.waits_on_this&&<p className="ad-why"><b>Waits on your answer</b> {ask.waits_on_this}</p>}
  {ask.form==='discussion'&&!!ask.must_decide?.length&&<ul className="ad-must" aria-label="Must decide">{ask.must_decide.map((m,i)=><li key={i}>{m}</li>)}</ul>}
  {ask.form==='step'&&<p className="ad-why"><b>How</b> {ask.how}</p>}
 </>;
}

const Given=({item,given}:{item:SittingItem;given:SittingAnswer})=><p className="ad-given" role="status">Your answer: {given.kind==='own'&&<i>your words: </i>}{answerWords(item,given)}</p>;

// One card: the question, why it matters, its drawing, and its answer controls. Nothing here moves to the next card.
function FocusCard({card,given,later,saved,noteRef,ownRef,save}:CardProps){
 const {ask,lane}=card,item=itemOf(card),headRef=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{headRef.current?.focus({preventScroll:true});},[card.id]);
 return <article className="ad-card" aria-label={question(card)}>
  <Chips card={card} later={later} saved={saved}/>
  <h3 ref={headRef} tabIndex={-1} className="ad-q">{question(card)}</h3>
  <Why ask={ask}/>
  <AskExtras ask={ask} lane={lane}/>
  {ask.form==='step'?<Step card={card} given={given} save={save}/>:<Choices card={card} given={given} noteRef={noteRef} save={save}/>}
  {ask.form!=='step'&&<OwnAnswer given={given} ownRef={ownRef} keep={text=>save(answerFor(item,'own',undefined,text))}/>}
  {given&&<Given item={item} given={given}/>}
 </article>;
}

// The quick pull's crew picks on one list: the user ticks the picks they agree with; only those become answers.
function PickList({cards,take,close}:{cards:AskCard[];take:(ids:string[])=>void;close:()=>void}){
 const [marked,setMarked]=useState<ReadonlySet<string>>(new Set());
 return <article className="ad-card" aria-label="Crew picks">
  <h3 className="ad-q" tabIndex={-1}>Tick the crew picks you agree with</h3>
  <ul className="ad-picks">{cards.map(card=><li key={card.id}><label><input type="checkbox" checked={marked.has(card.id)} onChange={()=>setMarked(old=>toggled(old,card.id))}/><span>{question(card)}<b>★ {card.ask.choices![card.ask.pick!].label}</b>{card.ask.pick_reason&&<small>{card.ask.pick_reason}</small>}</span></label></li>)}</ul>
  <div className="ad-acts"><button className="ad-go" disabled={!marked.size} onClick={()=>take([...marked])}>Take {plural(marked.size,'marked pick')}</button><button className="ad-link" onClick={close}>back to the cards<K k="k"/></button></div>
 </article>;
}

const endTitle=(answered:number,full:boolean,delivery?:DeliveryResult[])=>delivery?`${plural(delivery.filter(r=>r.accepted).length,'answer')} sent`:!answered?'End of this deck':`${full?'This sitting is full: ':''}${plural(answered,'answer')} ready to send`;
// The next deck, else the other door, else the all-clear. Offered, never opened by itself.
function Offer({next,other,clear,open}:{next?:Deck;other:{name:string;count:number};clear:boolean;open:()=>void}){
 if(next)return <button className="ad-go alt" onClick={open}>Next deck: {next.name} · {next.cards.length}<K k="enter"/></button>;
 if(other.count)return <button className="ad-go alt" onClick={open}>{other.name} · {other.count}<K k="enter"/></button>;
 return clear?<p className="ad-big">Nothing needs you now.</p>:null;
}

type EndProps={deck:Deck;answers:Answers;delivery?:DeliveryResult[];sending:boolean;error:string;canSend:boolean;next?:Deck;other:{name:string;count:number};send:()=>void;goTo:(id:string)=>void;openNext:()=>void;leave:()=>void};
// A deck's end, or a stop: what was answered, what is still open, send, and the next deck offered, never opened by itself.
function DeckEnd({deck,answers,delivery,sending,error,canSend,next,other,send,goTo,openNext,leave}:EndProps){
 const answered=deck.cards.filter(card=>answers[card.id]),open=deck.cards.filter(card=>!answers[card.id]),full=sittingFull(deck,answers);
 return <article className="ad-card ad-end" aria-label={`${deck.name}: send`}>
  <h3 className="ad-q" tabIndex={-1}>{endTitle(answered.length,full,delivery)}</h3>
  {answered.length>0&&<ol className="ad-list">{answered.map(card=><li key={card.id}><span>{question(card)}</span><b>{answerWords(itemOf(card),answers[card.id])}</b></li>)}</ol>}
  {delivery&&<ul className="ad-list" aria-label="Delivery results">{delivery.map(r=><li key={`${r.lane}-${r.key}`}><span>{r.key}</span><b>{r.accepted?'accepted':`refused: ${r.reason}`}</b></li>)}</ul>}
  {error&&<p role="alert">{error}</p>}
  {open.length>0&&<p className="ad-dim">{plural(open.length,'card')} in this deck still open; they stay as they are. <button className="ad-link" onClick={()=>goTo(open[0].id)}>go through them</button></p>}
  <div className="ad-acts">
   {answered.length>0&&<button className="ad-go" disabled={!canSend||sending} onClick={send}>{sending?'sending…':`Send ${plural(answered.length,'answer')} to Firstmate`}<K k="y"/></button>}
   <Offer next={next} other={other} clear={!open.length&&!answered.length} open={openNext}/>
   <button className="ad-link" onClick={leave}>all decks<K k="esc"/></button>
  </div>
  {!canSend&&answered.length>0&&<p className="ad-dim">Sending is unavailable; nothing was sent.</p>}
 </article>;
}

type NavActions=Record<'back'|'next'|'thinkLater'|'saveForDeep'|'skip'|'grill'|'picks'|'stop',()=>void>;
function DeckNav({first,later,saved,step,picks,answered,on}:{first:boolean;later:boolean;saved:boolean;step:boolean;picks:number;answered:number;on:NavActions}){
 return <nav className="ad-acts" aria-label="Move through the deck">
  <button className="ad-link" disabled={first} onClick={on.back}>‹ back<K k="←"/></button>
  <button className="ad-go" onClick={on.next}>Next ›<K k="enter"/></button>
  <button className="ad-link" aria-pressed={later} onClick={on.thinkLater} title="Move this card to the end of the deck, to think about first">think later<K k="t"/></button>
  <button className="ad-link" aria-pressed={saved} onClick={on.saveForDeep} title="Book this card as the first card of your next deep session">{saved?'back to its deck':'save for next deep session'}<K k="d"/></button>
  <button className="ad-link" onClick={on.skip} title="No answer from you: the crew decides">skip: crew decides<K k="s"/></button>
  {!step&&<button className="ad-link" onClick={on.grill} title="Ask the crew to talk this through with you first">ask for a grill<K k="g"/></button>}
  {picks>0&&<button className="ad-link" onClick={on.picks} title="See every open crew pick in this pull and tick the ones you agree with">mark crew picks · {picks}<K k="k"/></button>}
  {answered>0&&<button className="ad-link" onClick={on.stop} title="End here: review and send what you answered; the rest stay open">stop and send · {answered}<K k="x"/></button>}
 </nav>;
}

type ListProps={shown:Deck[];door:Door;counts:Record<'quick'|'think'|'deep',number>;quick:number;deep:number;answers:Answers;started:Record<string,unknown>;setDoor:(d:Door)=>void;openDeck:(d:Deck)=>void};
// The decks page: one count for every lane, the two doors, and a tile per deck behind the chosen door.
function DeckList({shown,door,counts,quick,deep,answers,started,setDoor,openDeck}:ListProps){
 return <>
   <div className="ad-top"><p className="ad-sum"><b>{counts.quick+counts.think+counts.deep}</b> to answer across every lane · {counts.quick} quick · {counts.think} think · {counts.deep} deep</p></div>
   {!(counts.quick+counts.think+counts.deep)?<p className="ad-big ad-clear" role="status">Nothing needs you now.</p>:<Doors door={door} quick={quick} deep={deep} set={setDoor}/>}
   <div className="ad-grid">{shown.map((d,i)=><Tile key={d.name} deck={d} n={i+1} answered={d.cards.filter(c=>answers[c.id]).length} started={d.name in started} open={()=>openDeck(d)}/>)}</div>
 </>;
}

export function AskCards({fleet,error,onConfirm}:Props){
 const [door,setDoor]=useState<Door>('quick'),[saved,setSaved]=useState<ReadonlySet<string>>(loadSaved),[later,setLater]=useState<ReadonlySet<string>>(new Set()),[gone,setGone]=useState<ReadonlySet<string>>(new Set()),[picks,setPicks]=useState(false);
 const [answers,setAnswers]=useState<Answers>({}),[open,setOpen]=useState<string|null>(null),[at,setAt]=useState<Record<string,string|null|undefined>>({}),[delivery,setDelivery]=useState<Record<string,DeliveryResult[]|undefined>>({}),[sending,setSending]=useState(false),[sendError,setSendError]=useState('');
 const noteRef=useRef<HTMLInputElement>(null),ownRef=useRef<HTMLInputElement>(null);
 const shown=fleet?askDecks(fleet,door,saved,gone):[],{counts,quick:quickCount,deep:deepCount}=doorCounts(fleet,saved,gone);
 // an open deck stays open after its last cards are sent, to show what was sent and offer the next deck
 const deck=open===null?undefined:shown.find(d=>d.name===open)??emptyDeck(open);
 const order=deck?deckOrder(deck,later):[],kept=deck?at[deck.name]:undefined;
 // a card that left the deck (answered elsewhere, saved, or gone from the feed) gives way to the first open card
 const cur=currentId(order,kept,id=>!!answers[id]);
 const card=deck?.cards.find(c=>c.id===cur),next=shown.find(d=>d!==deck&&d.cards.some(c=>!answers[c.id]));
 const other=door==='quick'?{name:'Deep session',count:deepCount}:{name:QUICK_PULL,count:quickCount};
 const pickCards=deck?.name===QUICK_PULL?deck.cards.filter(c=>!answers[c.id]&&crewPick(c)):[];
 const goTo=(id:string|null)=>{if(deck)setAt(old=>({...old,[deck.name]:id}));setPicks(false);};
 const openDeck=(d:Deck)=>{setOpen(d.name);setSendError('');setPicks(false);setDelivery(old=>({...old,[d.name]:undefined}));setAt(old=>d.name in old?old:{...old,[d.name]:undefined});};
 const switchDoor=(d:Door)=>{setDoor(d);setOpen(null);};
 // a pick pins the card, so the fallback to the first open card does not move past it
 const save=(answer:SittingAnswer)=>{if(!card)return;setAnswers(old=>({...old,[card.id]:answer}));goTo(card.id);};
 // Next stops at the send card once the sitting is full; Back walks freely
 const move=(step:-1|1)=>goTo(step>0&&deck&&card&&answers[card.id]&&sittingFull(deck,answers)?null:stepFrom(order,cur,step));
 const thinkLater=()=>{if(!card)return;setLater(old=>toggled(old,card.id));goTo(stepFrom(order,cur,1));};
 const saveForDeep=()=>{if(!card)return;const list=toggled(saved,card.id);setSaved(list);storeSaved(list);setAnswers(old=>undoAnswer(old,card.id));goTo(stepFrom(order,cur,1));};
 const takePicks=(ids:string[])=>{setAnswers(old=>({...old,...Object.fromEntries(pickCards.filter(c=>ids.includes(c.id)).map(c=>[c.id,answerFor(itemOf(c),'choice',c.ask.pick)]))}));setPicks(false);};
 const send=async()=>{
  const batch=deck?deck.cards.map(c=>answers[c.id]).filter(Boolean):[];
  if(!deck||!onConfirm||sending||!batch.length)return;
  setSending(true);setSendError('');
  try{const results=await onConfirm(batch),done=new Set(acceptedAsks(results,batch));setDelivery(old=>({...old,[deck.name]:results}));setGone(old=>new Set([...old,...done]));setAnswers(old=>Object.fromEntries(Object.entries(old).filter(([id])=>!done.has(id))));}
  catch(e){setSendError(e instanceof Error?e.message:'Could not send answers.');}
  finally{setSending(false);}
 };
 const leave=()=>setOpen(null),openNext=()=>{if(next)openDeck(next);else if(other.count)switchDoor(door==='quick'?'deep':'quick');};
 const keys=():Record<string,(()=>void)|false>=>picks?{k:()=>setPicks(false),Escape:()=>setPicks(false)}:deck?card?{Enter:()=>move(1),ArrowRight:()=>move(1),ArrowLeft:()=>move(-1),t:thinkLater,d:saveForDeep,x:()=>goTo(null),k:pickCards.length>0&&(()=>setPicks(true)),s:()=>save(answerFor(itemOf(card),'skip')),g:card.ask.form!=='step'&&(()=>save(answerFor(itemOf(card),'grill'))),o:()=>ownRef.current?.focus(),Escape:leave}
  :{y:send,Enter:openNext,ArrowLeft:()=>move(-1),Escape:leave}
  :{Enter:!!next&&(()=>openDeck(next)),q:()=>switchDoor('quick'),p:()=>switchDoor('deep')};
 // 1-9: a choice on a card, a deck on the decks page
 const digitAction=(i:number)=>{
  if(card)return card.ask.form!=='step'&&i<(card.ask.choices?.length??0)&&(()=>save(answerFor(itemOf(card),'choice',i,noteRef.current?.value)));
  return !deck&&!!shown[i]?.cards.length&&(()=>openDeck(shown[i]));
 };
 const keyRef=useRef<(event:KeyboardEvent)=>void>(()=>{});
 keyRef.current=event=>{
  if(event.metaKey||event.ctrlKey||event.altKey||event.repeat||isEditing(event.target))return;
  if(event.key==='Enter'&&event.target instanceof HTMLElement&&event.target.closest('button,a,summary'))return; // a focused control keeps its own Enter
  const digit=/^[1-9]$/.test(event.key)&&!picks?Number(event.key)-1:-1;
  const action=digit<0?keys()[event.key]:digitAction(digit);
  if(action){event.preventDefault();action();}
 };
 useEffect(()=>{const key=(event:KeyboardEvent)=>keyRef.current(event);window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[]);
 const answeredHere=deck?deck.cards.filter(c=>answers[c.id]).length:0,pos=cur?order.indexOf(cur)+1:order.length;
 return <main className="ad-page">
  <style>{CSS}</style>
  <header className="ad-head">
   <h1>Ask decks</h1>
   <span className="ad-dim">{fleet?freshness(fleet.updatedAt):''}</span>
   <a className="ad-link" href="/">back to the board</a>
  </header>
  {error&&<p role="alert">{error}</p>}
  {!fleet?<p role="status">{error?'The fleet is unavailable.':'Reading fleet…'}</p>
  :deck?<section className="ad-focus" aria-label={deck.name}>
   <div className="ad-focushead"><h2>{deck.name}</h2>{order.length>0&&<><span className="ad-pos">{Math.min(pos,order.length)} of {order.length}</span>
    <span className="ad-pips" role="img" aria-label={`${order.filter(id=>answers[id]).length} of ${order.length} answered`}>{order.map(id=><i key={id} className={`${answers[id]?'done':''}${id===cur?' cur':''}${later.has(id)?' later':''}`}/>)}</span>
    <span className="ad-dim">{pointsOf(deck.cards.filter(c=>answers[c.id]))} of {SITTING_POINTS} points</span></>}
    <button className="ad-link" onClick={leave}>leave<K k="esc"/></button></div>
   {picks?<PickList cards={pickCards} take={takePicks} close={()=>setPicks(false)}/>
   :card?<>
    <FocusCard key={card.id} card={card} given={answers[card.id]} later={later.has(card.id)} saved={saved.has(card.id)} noteRef={noteRef} ownRef={ownRef} save={save}/>
    <DeckNav first={order.indexOf(card.id)<=0} later={later.has(card.id)} saved={saved.has(card.id)} step={card.ask.form==='step'} picks={pickCards.length} answered={answeredHere} on={{back:()=>move(-1),next:()=>move(1),thinkLater,saveForDeep,skip:()=>save(answerFor(itemOf(card),'skip')),grill:()=>save(answerFor(itemOf(card),'grill')),picks:()=>setPicks(true),stop:()=>goTo(null)}}/>
    <p className="ad-dim">A pick marks the card; Next moves on. Nothing goes to Firstmate until you send.</p>
   </>:<DeckEnd deck={deck} answers={answers} delivery={delivery[deck.name]} sending={sending} error={sendError} canSend={!!onConfirm} next={next} other={other} send={send} goTo={goTo} openNext={openNext} leave={leave}/>}
  </section>
  :<DeckList shown={shown} door={door} counts={counts} quick={quickCount} deep={deepCount} answers={answers} started={at} setDoor={switchDoor} openDeck={openDeck}/>}
 </main>;
}

const CSS=`
.ad-page{max-width:1280px;margin:0 auto;padding:24px 28px 60px;display:flex;flex-direction:column;gap:16px}
.ad-head{display:flex;align-items:baseline;gap:8px 24px;flex-wrap:wrap;border-bottom:4px solid var(--f1);padding-bottom:12px}
.ad-head h1{margin:0;font:600 30px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--peach)}
.ad-head .ad-link{margin-left:auto}
.ad-dim{margin:0;color:var(--dim);font-size:16px}
.ad-big{font:500 30px/1.2 var(--body);margin:12px 0;color:#FFF4DC}
.ad-link{background:none;border:0;padding:6px 0;color:var(--dim);font:600 14px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;cursor:pointer;text-decoration:none;white-space:nowrap}
.ad-link:hover,.ad-link[aria-pressed=true]{color:var(--peach)}
.ad-link:disabled{opacity:.4;cursor:default}
.ad-page kbd.k{margin-left:6px;font:500 12px/1 Menlo,monospace;color:var(--dim);border:1px solid #4A4252;border-radius:4px;padding:2px 4px}
.ad-top{display:flex;align-items:center;justify-content:space-between;gap:12px 24px;flex-wrap:wrap}
.ad-sum{margin:0;font:600 18px/1.2 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--dim)}
.ad-sum b{color:#FFF4DC;font-size:24px}
.ad-doors{display:flex;flex-wrap:wrap;gap:12px}
.ad-doors button{display:flex;flex-direction:column;align-items:flex-start;gap:2px;background:none;color:var(--text);border:1.5px solid #5E5560;border-radius:12px;padding:12px 18px;font:600 19px/1 var(--lab);letter-spacing:.06em;text-transform:uppercase;cursor:pointer;min-height:44px}
.ad-doors button small{font:400 13px/1.2 var(--body);letter-spacing:0;text-transform:none;color:var(--dim)}
.ad-doors button[aria-pressed=true]{background:var(--peach);border-color:var(--peach);color:#000}
.ad-doors button[aria-pressed=true] small{color:#2A2230}
.ad-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:16px}
.ad-tile{display:flex;flex-direction:column;gap:10px;padding:16px 18px;border:1px solid #4A4252;border-top:9px solid var(--peach);border-radius:14px;background:#0E0B11;min-width:0}
.ad-tile.empty{border-top-color:#4A4252}
.ad-tile.saved{border-top-color:#B9A2E8}
.ad-tile h2{margin:0;font:600 21px/1.1 var(--lab);letter-spacing:.07em;text-transform:uppercase;color:#FFF4DC;overflow-wrap:anywhere}
.ad-count{margin:0;font:600 15px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--dim)}
.ad-count b{font:500 46px/1 var(--lab);color:#FFF4DC;margin-right:8px}
.ad-bar{height:8px;border-radius:8px;background:#2A2430;overflow:hidden}
.ad-bar i{display:block;height:100%;background:var(--peach)}
.ad-go{align-self:flex-start;background:var(--peach);color:#000;border:0;border-radius:999px;padding:12px 22px;font:600 17px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;cursor:pointer;min-height:44px}
.ad-go.alt{background:none;color:var(--peach);border:1.5px solid var(--peach)}
.ad-go:disabled{opacity:.5;cursor:default}
.ad-go kbd.k{color:#2A2230;border-color:#2A2230}
.ad-none{color:var(--dim);font:600 14px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase}
.ad-focus{display:flex;flex-direction:column;gap:14px}
.ad-focushead{display:flex;align-items:center;gap:10px 18px;flex-wrap:wrap}
.ad-focushead h2{margin:0;font:600 22px/1 var(--lab);letter-spacing:.07em;text-transform:uppercase;color:var(--peach)}
.ad-pos{font:500 24px/1 var(--lab);color:#FFF4DC}
.ad-focushead .ad-link{margin-left:auto}
.ad-pips{display:inline-flex;gap:6px;flex-wrap:wrap}
.ad-pips i{width:26px;height:7px;border-radius:7px;background:#2A2430}
.ad-pips i.done{background:var(--peach)}
.ad-pips i.later{background:#6B5A86}
.ad-pips i.cur{box-shadow:0 0 0 2px #000,0 0 0 3.5px #FFF4DC}
.ad-card{display:flex;flex-direction:column;gap:12px;padding:18px 22px;border:1px solid #4A4252;border-left:9px solid var(--peach);border-radius:14px;background:#0E0B11;min-width:0;animation:ad-in .2s ease-out}
@keyframes ad-in{from{opacity:.3;transform:translateY(4px)}}
.ad-chips{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.ad-chips span:not(.ad-dim){font:600 12.5px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;padding:5px 10px;border-radius:999px;background:#3A3042;color:var(--peach)}
.ad-chips span.quick{background:#2F3A2E;color:#BFE3B4}
.ad-chips span.deep{background:#40282A;color:#F2B8B8}
.ad-chips span.later{background:#2E2840;color:#CDB8F2}
.ad-q{margin:0;font:500 32px/1.18 var(--body);color:#FFF4DC;text-wrap:balance;overflow-wrap:anywhere;outline:0}
.ad-why{margin:0;background:#1A1520;border-radius:8px;padding:10px 12px;font-size:17px;color:#D9CDBD;white-space:pre-line}
.ad-why b{color:var(--peach);font-weight:600;margin-right:4px}
.ad-must{margin:0;padding-left:1.3em;font-size:17px}
.ad-opts{display:flex;flex-direction:column;gap:10px;align-items:stretch;max-width:860px}
.ad-opt{display:flex;align-items:center;gap:14px;background:none;color:var(--text);border:1.5px solid #8F8477;border-radius:999px;padding:0 20px 0 0;font-size:19px;min-height:50px;overflow:hidden;text-align:left;cursor:pointer}
.ad-opt kbd{align-self:stretch;width:46px;flex:none;display:grid;place-items:center;background:#3A3042;color:var(--peach)}
.ad-opt span{display:flex;flex-direction:column;padding:8px 0}
.ad-opt small{color:var(--dim);font-size:.84em}
.ad-opt em{margin-left:auto;font:600 13px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;font-style:normal;color:var(--text);white-space:nowrap}
.ad-opt.rec{border-color:#E8DCCB}
.ad-opt:hover{background:#1D1921}
.ad-opt.chosen{background:#2A2230;border-color:var(--peach);box-shadow:0 0 0 1.5px var(--peach)}
.ad-opt.chosen kbd{background:var(--peach);color:#000}
.ad-note,.ad-own input{flex:1;min-width:0;min-height:42px;background:none;border:0;border-bottom:1.5px solid #4A424D;outline:0;color:var(--text);font:inherit;font-size:16.5px;padding:0 4px;max-width:860px}
.ad-note:focus,.ad-own input:focus{border-bottom-color:#FFF4DC}
.ad-own{display:flex;align-items:center;gap:10px;max-width:860px}
.ad-own button{background:none;border:1px solid #5E5560;border-radius:999px;color:var(--dim);padding:8px 14px;font:600 13px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;cursor:pointer}
.ad-given{margin:0;color:#FFF4DC;font-size:17px}
.ad-given i{color:#B8AB9B;font-style:normal}
.ad-page .stepask{display:flex;flex-direction:column;gap:10px;max-width:860px}
.ad-page .step-acts{display:flex;flex-wrap:wrap;gap:10px}
.ad-page .opt{display:flex;align-items:center;gap:12px;background:none;color:var(--text);border:1.5px solid #8F8477;border-radius:999px;padding:0 20px 0 0;font-size:19px;min-height:48px;overflow:hidden;cursor:pointer}
.ad-page .opt kbd{align-self:stretch;width:46px;display:grid;place-items:center;background:#3A3042;color:var(--peach)}
.ad-page .opt.chosen{background:#2A2230;border-color:var(--peach)}
.ad-page .ownans{display:flex;gap:10px;align-items:center}
.ad-page .ownans input{flex:1;min-height:42px;background:none;border:0;border-bottom:1.5px solid #4A424D;outline:0;color:var(--text);font:inherit}
.ad-page .ownans .link{background:none;border:0;color:var(--dim);font:600 13px/1 var(--lab);text-transform:uppercase;cursor:pointer}
.ad-acts{display:flex;flex-wrap:wrap;align-items:center;gap:10px 22px}
.ad-list{margin:0;padding-left:1.3em;display:flex;flex-direction:column;gap:6px;font-size:16.5px;color:var(--dim)}
.ad-clear{color:#BFE3B4}
.ad-picks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;max-width:860px}
.ad-picks label{display:flex;gap:12px;align-items:flex-start;padding:10px 14px;border:1.5px solid #4A4252;border-radius:12px;cursor:pointer;font-size:17px}
.ad-picks input{width:20px;height:20px;margin-top:2px;accent-color:var(--peach);flex:none}
.ad-picks span{display:flex;flex-direction:column;gap:3px}
.ad-picks b{color:#FFF4DC;font-weight:500}
.ad-picks small{color:var(--dim);font-size:14.5px}
.ad-list b{color:#FFF4DC;font-weight:500;margin-left:10px}
@media (prefers-reduced-motion:reduce){.ad-card{animation:none}}
@media (max-width:760px){
.ad-page{padding:14px 12px 40px;gap:12px}
.ad-grid{grid-template-columns:1fr}
.ad-q{font-size:24px}
.ad-card{padding:14px 14px;border-left-width:6px}
.ad-opt{font-size:17px}
.ad-page kbd.k{display:none}
.ad-acts{gap:4px 16px}
.ad-acts .ad-link{padding:14px 0}
.ad-acts .ad-go{flex-basis:100%;text-align:center;align-self:stretch}
.ad-focushead .ad-link{margin-left:0}
.ad-doors button{flex:1 1 100%}
}`;
