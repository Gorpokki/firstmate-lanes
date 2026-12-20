import React,{useEffect,useRef,useState} from 'react';
import {ageWords,freshness,paceWords,returnedWords,type Fleet} from './stations';
import {acceptedAsks,answerFor,handSetSittingSize,minutesSince,undoAnswer,type DeliveryResult,type SittingAnswer,type SittingItem} from './sitting';
import {askDecks,carries,currentId,DEFER_CAP,keepRoom,ROOM,startRoom,type Room,deckOrder,ENERGY,energyCounts,judge,landing,loadDeferred,loadQuickLimits,loadWeights,moveTarget,mustWork,mustWorkNow,openCards,overdueCount,pointsOf,QUICK_ANSWER,quickDone,quickMinutes,SAVED_DECK,sittingAnswers,sittingEnergy,sittingFull,stepFrom,storeDeferred,storeWeights,waitingCard,weightCounts,type AskCard,type Deck,type EnergyReading,type Picks,type QuickLimits,type Deferrals,type Energy,type Weight,type Weights} from './ask-cards';
import {answerWords,StepActions} from './AskStation';
import {AskDiagram} from './AskDiagram';
import {AskExtras} from './display-text';
import {ChoicePicture} from './CardMedia';

// /ask-cards: the user checks in with their energy and the page deals decks to match (ADR 0011). A deck opens one
// card at a time. A pick marks the card and does not move on; Next moves on. Think later moves a card to the end of
// its deck; Save for the next deep session books it into the next High check-in, a limited number of times. A deck's
// answers go to Firstmate together, through the answer intake: at its end, when its sitting is full, or on a stop.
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
const ENERGIES=Object.keys(ENERGY) as Energy[];
const WEIGHTS:Weight[]=['quick','think','deep'];
// The size set by hand wins over the points: the one-lane size for a deck from one lane, the mixed size otherwise; the quick answer deck always takes the mixed size, since it draws from every lane.
const handSize=(deck:Deck)=>{const size=handSetSittingSize();return size&&(deck.name===QUICK_ANSWER||new Set(deck.cards.map(c=>c.lane.id)).size>1?size.mixed:size.lane);};

const ROOMS=Object.keys(ROOM) as Room[];
// The room the page opened in, guessed from the device; one tap picks the other.
function RoomRow({room,quick,pick}:{room:Room;quick:QuickLimits;pick:(r:Room)=>void}){
 return <div className="ad-rooms" role="group" aria-label="Room">
  <span className="lab">Room</span>
  {ROOMS.map(r=><button key={r} className="ad-room" aria-pressed={r===room} onClick={()=>pick(r)}>{ROOM[r].label}</button>)}
  <small className="ad-dim">{ROOM[room].words(quick)}</small>
 </div>;
}
// The pace line, or why it is missing.
function PaceLines({fleet}:{fleet:Fleet|null}){
 return <>{fleet?.pace&&<p className="ad-pace ad-dim" role="status">{paceWords(fleet.pace)}</p>}
  {fleet?.paceError&&<p role="alert">{fleet.paceError}</p>}</>;
}
// Opening the page: how much energy now. Each row says what it deals and how many cards.
function CheckIn({counts,pick}:{counts:Record<Energy,number>;pick:(e:Energy)=>void}){
 return <section className="ad-checkin" aria-label="Energy check-in">
  <h2>How much energy do you have now?</h2>
  {ENERGIES.map((e,i)=><button key={e} className={`ad-energy ${e}`} onClick={()=>pick(e)}><b>{ENERGY[e].label}</b><small>{ENERGY[e].words}</small><span>{plural(counts[e],'card')}</span><K k={String(i+1)}/></button>)}
 </section>;
}

function Tile({deck,n,answered,mine,started,blocked,open}:{deck:Deck;n:number;answered:number;mine:Weights;started:boolean;blocked:boolean;open:()=>void}){
 const total=deck.cards.length;
 return <section className={`ad-tile${total?'':' empty'}${deck.name===SAVED_DECK?' saved':''}`} aria-label={deck.name}>
  <h2>{deck.name}</h2>
  <p className="ad-count"><b>{total}</b> to answer</p>
  <div className="ad-bar" role="img" aria-label={`${answered} of ${total} answered`}><i style={{width:`${total?answered/total*100:0}%`}}/></div>
  <p className="ad-dim">{[total&&plural(pointsOf(deck.cards,mine),'point'),deck.name===SAVED_DECK&&'saved by you, comes first',answered&&`${answered} answered, not sent`,deck.readOnly&&`${deck.readOnly} read only`].filter(Boolean).join(' · ')}</p>
  {deck.returned>0&&<p className="ad-dim">{returnedWords(deck.returned,deck.held)}</p>}
  {blocked&&<p className="ad-dim">Locked until the saved card is worked through</p>}
  {total?<button className="ad-go" disabled={blocked} onClick={open}>{started?'Continue':'Start'} · {total}<K k={String(n)}/></button>:<span className="ad-none">Nothing to answer here</span>}
 </section>;
}

type CardProps={card:AskCard;given?:SittingAnswer;later:boolean;deferred:number;forced:boolean;mine:Weights;noteRef:React.RefObject<HTMLInputElement|null>;ownRef:React.RefObject<HTMLInputElement|null>;save:(a:SittingAnswer)=>void;weigh:(weight:Weight)=>void};
type ChoiceProps={card:AskCard;i:number;chosen:boolean;rec:boolean;pick:()=>void;hover:(i:number|null)=>void};
function ChoiceButton({card,i,chosen,rec,pick,hover}:ChoiceProps){
 const choice=card.ask.choices![i];
 return <button className={`ad-opt${chosen?' chosen':''}${rec?' rec':''}`} aria-pressed={chosen} onClick={pick} onMouseEnter={()=>hover(i)} onMouseLeave={()=>hover(null)} onFocus={()=>hover(i)} onBlur={()=>hover(null)}>
  <kbd>{i+1}</kbd><ChoicePicture items={card.ask.media} choice={i}/><span>{choice.label}{choice.effect&&<small>{choice.effect}</small>}{rec&&card.ask.pick_reason&&<small className="ad-why-pick">{card.ask.pick_reason}</small>}</span>{rec&&<em>★ crew pick</em>}
 </button>;
}
type ChoicesProps={card:AskCard;given?:SittingAnswer;noteRef:React.RefObject<HTMLInputElement|null>;save:(a:SittingAnswer)=>void};
function PickReason({ask,crew}:{ask:AskCard['ask'];crew:boolean}){
 return !crew&&ask.no_pick_reason?<p className="ad-dim">No crew pick: {ask.no_pick_reason}</p>:null;
}
function PickNote({card,given,noteRef,save}:ChoicesProps){
 const item=itemOf(card),chosen=given?.kind==='choice'?given:undefined;
 return <input ref={noteRef} className="ad-note" maxLength={300} defaultValue={chosen?.note??''} placeholder="Note for the crew, sent with your pick (optional)" aria-label="Note for the crew, sent with your pick" autoComplete="off" onBlur={event=>{if(chosen)save(answerFor(item,'choice',chosen.choice,event.currentTarget.value));}}/>;
}
export function Choices({card,given,noteRef,save}:ChoicesProps){
 const {ask}=card,item=itemOf(card),crew=crewPick(card),chosen=given?.kind==='choice'?given.choice:undefined;
 const [hover,setHover]=useState<number|null>(null);
 return <>
  {ask.diagram&&<AskDiagram diagram={ask.diagram} choice={hover??chosen}/>}
  <div className="ad-opts" role="group" aria-label="Choices">{(ask.choices||[]).map((choice,i)=><ChoiceButton key={`${i}-${choice.label}`} card={card} i={i} chosen={chosen===i} rec={crew&&ask.pick===i} pick={()=>save(answerFor(item,'choice',i,noteRef.current?.value))} hover={setHover}/>)}</div>
  <PickReason ask={ask} crew={crew}/>
  {!!ask.choices?.length&&<PickNote card={card} given={given} noteRef={noteRef} save={save}/>}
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

function Chips({card,later,deferred}:{card:AskCard;later:boolean;deferred:number}){
 const {ask,lane}=card;
 return <div className="ad-chips"><span>{ask.form==='step'?'to-do':ask.form}</span>{later&&<span className="later">think later</span>}{deferred>0&&<span className="later">deferred {deferred} of {DEFER_CAP}</span>}<span className="ad-dim">{lane.name} · waiting {ageWords(minutesSince(ask.asked))}</span></div>;
}
// The card's weight, why, and an explicit pick of Quick, Think or Deep. The reason names the stand-in rule until a light agent judges it.
function WeightLine({card,mine,weigh}:{card:AskCard;mine:Weights;weigh:(weight:Weight)=>void}){
 const {weight,reason,mine:byYou}=judge(card,mine);
 return <p className="ad-weight"><span className={`ad-w ${weight}`}>{weight}</span><span className="ad-dim">{reason}{byYou?'':' (stand-in rule until a light agent judges weight)'}</span><span className="ad-weighs" role="group" aria-label="Change weight">{WEIGHTS.map(w=><button key={w} className="ad-link" aria-pressed={weight===w} onClick={()=>weigh(w)}>{w}</button>)}</span></p>;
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
// A card put off as often as allowed: it cannot be put off again, and says how to close it.
const WorkThrough=({deferred,step}:{deferred:number;step:boolean})=><p className="ad-force" role="note"><b>Work this through now.</b> {deferred>=DEFER_CAP?`You put it off ${plural(deferred,'time')}`:'It has waited a long time since it was asked'}, so it cannot be put off again. {step?"Mark it Done, or pick what blocks it: Can't do it, or Skip.":'Pick a choice, or pick what blocks it: ask for a grill to talk it through, let the crew decide, or write what blocks it as your own answer.'}</p>;

const Given=({item,given}:{item:SittingItem;given:SittingAnswer})=><p className="ad-given" role="status">Your answer: {given.kind==='own'&&<i>your words: </i>}{answerWords(item,given)}</p>;

// One card: the question, why it matters, its drawing, and its answer controls. Nothing here moves to the next card.
function FocusCard({card,given,later,deferred,forced,mine,noteRef,ownRef,save,weigh}:CardProps){
 const {ask,lane}=card,item=itemOf(card),headRef=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{headRef.current?.focus({preventScroll:true});},[card.id]);
 return <article className={`ad-card${forced?' forced':''}`} aria-label={question(card)}>
  <Chips card={card} later={later} deferred={deferred}/>
  <h3 ref={headRef} tabIndex={-1} className="ad-q">{question(card)}</h3>
  <WeightLine card={card} mine={mine} weigh={weigh}/>
  {forced&&<WorkThrough deferred={deferred} step={ask.form==='step'}/>}
  <Why ask={ask}/>
  <AskExtras ask={ask} lane={lane}/>
  {ask.form==='step'?<Step card={card} given={given} save={save}/>:<Choices card={card} given={given} noteRef={noteRef} save={save}/>}
  {ask.form!=='step'&&<OwnAnswer given={given} ownRef={ownRef} keep={text=>save(answerFor(item,'own',undefined,text))}/>}
  {given&&<Given item={item} given={given}/>}
 </article>;
}

const stopLabel=(answered:number)=>answered>0?`stop and send · ${answered}`:'stop for now';

// Before a card that must be worked through: a break first, so it gets a clear head.
function BreakFirst({card,answered,ready,stop}:{card:AskCard;answered:number;ready:()=>void;stop:()=>void}){
 return <article className="ad-card ad-break" aria-label="Take a break first">
  <h3 className="ad-q" tabIndex={-1}>Take a break before the next card</h3>
  <p className="ad-dim">Next is "{question(card)}", from {card.lane.name}, waiting {ageWords(minutesSince(card.ask.asked))}. It has been put off before and cannot be put off again. Step away, then come back with a clear head.</p>
  <div className="ad-acts"><button className="ad-go" onClick={ready}>I am back with a clear head<K k="enter"/></button><button className="ad-link" onClick={stop}>{stopLabel(answered)}<K k="x"/></button></div>
 </article>;
}

const endTitle=(answered:number,full:boolean,delivery?:DeliveryResult[])=>delivery?`${plural(delivery.filter(r=>r.accepted).length,'answer')} sent`:!answered?'End of this deck':`${full?'This sitting is full: ':''}${plural(answered,'answer')} ready to send`;
// The next deck, else a new check-in while cards are left, else the all-clear. Offered, never opened by itself.
function Offer({next,left,clear,open}:{next?:Deck;left:number;clear:boolean;open:()=>void}){
 if(next)return <button className="ad-go alt" onClick={open}>Next deck: {next.name} · {next.cards.length}<K k="enter"/></button>;
 if(left)return <button className="ad-go alt" onClick={open}>Check in again · {left} left<K k="enter"/></button>;
 return clear?<p className="ad-big">Nothing needs you now.</p>:null;
}

type EndProps={deck:Deck;answers:Answers;full:boolean;delivery?:DeliveryResult[];sending:boolean;error:string;canSend:boolean;next?:Deck;left:number;halted:boolean;send:()=>void;goTo:(id:string)=>void;openNext:()=>void;leave:()=>void};
// A deck's end, or a stop: what was answered, what is still open, send, and the next deck offered, never opened by itself.
// After a stop past a work-through card the check-in is over: only the send and the check-in again remain.
function DeckEnd({deck,answers,full,delivery,sending,error,canSend,next,left,halted,send,goTo,openNext,leave}:EndProps){
 const answered=deck.cards.filter(card=>answers[card.id]),open=deck.cards.filter(card=>!answers[card.id]);
 return <article className="ad-card ad-end" aria-label={`${deck.name}: send`}>
  <h3 className="ad-q" tabIndex={-1}>{endTitle(answered.length,full,delivery)}</h3>
  {answered.length>0&&<ol className="ad-list">{answered.map(card=><li key={card.id}><span>{question(card)}</span><b>{answerWords(itemOf(card),answers[card.id])}</b></li>)}</ol>}
  {delivery&&<ul className="ad-list" aria-label="Delivery results">{delivery.map(r=><li key={`${r.lane}-${r.key}`}><span>{r.key}</span><b>{r.accepted?'accepted':`refused: ${r.reason}`}</b></li>)}</ul>}
  {error&&<p role="alert">{error}</p>}
  {open.length>0&&<p className="ad-dim">{plural(open.length,'card')} in this deck still open; they stay as they are.{!halted&&<> <button className="ad-link" onClick={()=>goTo(open[0].id)}>go through them</button></>}</p>}
  <div className="ad-acts">
   {answered.length>0&&<button className="ad-go" disabled={!canSend||sending} onClick={send}>{sending?'sending…':`Send ${plural(answered.length,'answer')} to Firstmate`}<K k="y"/></button>}
   <Offer next={next} left={left} clear={!open.length&&!answered.length} open={openNext}/>
   {!halted&&<button className="ad-link" onClick={leave}>all decks<K k="esc"/></button>}
  </div>
  {!canSend&&answered.length>0&&<p className="ad-dim">Sending is unavailable; nothing was sent.</p>}
 </article>;
}

type NavActions=Record<'back'|'next'|'thinkLater'|'defer'|'skip'|'grill'|'stop',()=>void>;
type NavProps={first:boolean;later:boolean;canDefer:boolean;step:boolean;held:boolean;answered:number;on:NavActions};
function DeckNav({first,later,canDefer,step,held,answered,on}:NavProps){
 return <nav className="ad-acts" aria-label="Move through the deck">
  <button className="ad-link" disabled={first} onClick={on.back}>‹ back<K k="←"/></button>
  <button className="ad-go" disabled={held} onClick={on.next}>Next ›<K k="enter"/></button>
  {canDefer&&<button className="ad-link" aria-pressed={later} onClick={on.thinkLater} title="Move this card to the end of the deck, to think about first">think later<K k="t"/></button>}
  {canDefer&&<button className="ad-link" onClick={on.defer} title="Book this card as the first card of your next deep session (a High check-in)">save for next deep session<K k="d"/></button>}
  {!step&&<button className="ad-link" onClick={on.skip} title="No answer from you: the crew decides">skip: crew decides<K k="s"/></button>}
  {!step&&<button className="ad-link" onClick={on.grill} title="Ask the crew to talk this through with you first">ask for a grill<K k="g"/></button>}
  {(answered>0||held)&&<button className="ad-link" onClick={on.stop} title="End here: review and send what you answered; the rest stay open for the next sitting">{stopLabel(answered)}<K k="x"/></button>}
 </nav>;
}

type ListProps={shown:Deck[];energy:Energy;counts:Record<'quick'|'think'|'deep',number>;answers:Answers;mine:Weights;started:Record<string,unknown>;locked?:string;checkIn:()=>void;openDeck:(d:Deck)=>void};
// The decks for the energy the user checked in with, one tile per deck. While a work-through card waits, only its deck opens.
export function DeckList({shown,energy,counts,answers,mine,started,locked,checkIn,openDeck}:ListProps){
 return <>
  <p className="ad-energynow">Energy: <b>{ENERGY[energy].label}</b> · {ENERGY[energy].words} <button className="ad-link" onClick={checkIn}>change<K k="e"/></button></p>
  {!shown.length&&<p className="ad-big" role="status">Nothing for this energy. {counts.quick+counts.think+counts.deep} cards wait for another check-in.</p>}
  <div className="ad-grid">{shown.map((d,i)=><Tile key={d.name} deck={d} n={i+1} answered={d.cards.filter(c=>answers[c.id]).length} mine={mine} started={d.name in started} blocked={!openable(locked,d.name)} open={()=>openDeck(d)}/>)}</div>
 </>;
}

// An open deck's head: its name, where the user is, which cards are answered, and how full the sitting is.
type HeadProps={deck:Deck;order:string[];cur:string|null;answers:Answers;later:ReadonlySet<string>;mine:Weights;points:number;quick:QuickLimits;sitting:ReadonlySet<string>;leave?:()=>void};
function DeckHead({deck,order,cur,answers,later,mine,points,quick,sitting,leave}:HeadProps){
 const answered=deck.cards.filter(c=>answers[c.id]),current=deck.name===QUICK_ANSWER?sittingAnswers(deck.cards,answers,sitting):answered,size=handSize(deck),pos=cur?order.indexOf(cur)+1:order.length;
 const pip=(id:string)=>[answers[id]&&'done',id===cur&&'cur',later.has(id)&&'later'].filter(Boolean).join(' ');
 return <div className="ad-focushead"><h2>{deck.name}</h2>{order.length>0&&<><span className="ad-pos">{Math.min(pos,order.length)} of {order.length}</span>
  <span className="ad-pips" role="img" aria-label={`${answered.length} of ${order.length} answered`}>{order.map(id=><i key={id} className={pip(id)}/>)}</span>
  <span className="ad-dim">{deck.name===QUICK_ANSWER?`${current.length} of ${quick.items} cards · ${quickMinutes(current,quick)} of ${quick.minutes} min`:size?`${answered.length} of ${size} cards`:`${pointsOf(answered,mine)} of ${points} points`}</span></>}
  {leave&&<button className="ad-link" onClick={leave}>leave<K k="esc"/></button>}</div>;
}

// With no deck open: one count for every lane, then the all-clear, the check-in, or the decks for the chosen energy.
function Home({counts,energy,left,overdue,pick,children}:{counts:Record<'quick'|'think'|'deep',number>;energy:Energy|null;left:Record<Energy,number>;overdue:number;pick:(e:Energy)=>void;children:React.ReactNode}){
 const total=counts.quick+counts.think+counts.deep;
 return <>
  <p className="ad-sum"><b>{total}</b> to answer across every lane · {counts.quick} quick · {counts.think} think · {counts.deep} deep</p>
  {overdue>0&&<p className="ad-overdue" role="status"><b>{overdue} overdue</b>, need a High sitting</p>}
  {!total?<p className="ad-big ad-clear" role="status">Nothing needs you now.</p>:energy?children:<CheckIn counts={left} pick={pick}/>}
 </>;
}

type KeyCtx={needsBreak:boolean;card?:AskCard;deck?:Deck;energy:Energy|null;next?:Deck;shown:Deck[];total:number;forced:boolean;noteRef:React.RefObject<HTMLInputElement|null>;ownRef:React.RefObject<HTMLInputElement|null>;move:(step:-1|1)=>void;stop:()=>void;thinkLater:()=>void;defer:()=>void;save:(a:SittingAnswer)=>void;rest:()=>void;leave:()=>void;send:()=>void;openNext:()=>void;openDeck:(d:Deck)=>void;checkIn:(e:Energy|null)=>void};
type Action=(()=>void)|false;
const cardKeys=(c:AskCard,k:KeyCtx):Record<string,Action>=>({Enter:()=>k.move(1),ArrowRight:()=>k.move(1),ArrowLeft:()=>k.move(-1),t:!k.forced&&k.thinkLater,d:!k.forced&&k.defer,x:k.stop,s:()=>k.save(answerFor(itemOf(c),'skip')),g:c.ask.form!=='step'&&(()=>k.save(answerFor(itemOf(c),'grill'))),o:()=>k.ownRef.current?.focus(),Escape:k.leave});
function keysFor(k:KeyCtx):Record<string,Action>{
 if(k.needsBreak)return {Enter:k.rest,x:k.stop};
 if(k.card)return cardKeys(k.card,k);
 if(k.deck)return {y:k.send,Enter:k.openNext,ArrowLeft:()=>k.move(-1),Escape:k.leave};
 const {next}=k;
 return k.energy?{Enter:!!next&&(()=>k.openDeck(next)),e:()=>k.checkIn(null)}:{};
}
// 1-9: a choice on a card, a deck on the decks page, an energy level at the check-in
function digitAction(i:number,k:KeyCtx):Action{
 const {card}=k;
 if(k.needsBreak)return false;
 if(card)return card.ask.form!=='step'&&i<(card.ask.choices?.length??0)&&(()=>k.save(answerFor(itemOf(card),'choice',i,k.noteRef.current?.value)));
 if(!k.energy)return !!ENERGIES[i]&&k.total>0&&(()=>k.checkIn(ENERGIES[i]));
 return !k.deck&&!!k.shown[i]?.cards.length&&(()=>k.openDeck(k.shown[i]));
}
function onKey(event:KeyboardEvent,k:KeyCtx){
 if(event.metaKey||event.ctrlKey||event.altKey||event.repeat||isEditing(event.target))return;
 if(event.key==='Enter'&&event.target instanceof HTMLElement&&event.target.closest('button,a,summary'))return; // a focused control keeps its own Enter
 const action=/^[1-9]$/.test(event.key)?digitAction(Number(event.key)-1,k):keysFor(k)[event.key];
 if(action){event.preventDefault();action();}
}
function useDeckKeys(ctx:KeyCtx){
 const keyRef=useRef<(event:KeyboardEvent)=>void>(()=>{});
 keyRef.current=event=>onKey(event,ctx);
 useEffect(()=>{const key=(event:KeyboardEvent)=>keyRef.current(event);window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[]);
}

// Whether the focus card is a work-through card, is held (not passed until answered), and still owes its break.
function cardState(card:AskCard|undefined,deferred:Deferrals,answers:Answers,rested:ReadonlySet<string>){
 const forced=!!card&&mustWork(card,deferred),held=!!card&&mustWorkNow(card,deferred,!!answers[card.id]);
 return {forced,held,needsBreak:held&&!rested.has(card!.id)};
}
// The think-later marks to show: a work-through card is dealt first and shows none.
function laterShown(deck:Deck|undefined,later:ReadonlySet<string>,deferred:Deferrals){
 return new Set((deck?.cards??[]).filter(c=>later.has(c.id)&&!mustWork(c,deferred)).map(c=>c.id));
}

type DealIn={fleet:Fleet|null;energy:Energy|null;open:string|null;later:ReadonlySet<string>;at:Record<string,string|null|undefined>;answers:Answers;deferred:Deferrals;rested:ReadonlySet<string>;mine:Weights;pickState:Picks};
// A deck can be opened unless another deck is locked: while a work-through card waits, only its saved deck opens.
export const openable=(locked:string|undefined,name:string)=>locked===undefined||locked===name;
// Whether the open deck's sitting is full, with the points the room allows.
const sittingDone=(deck:Deck|undefined,answers:Answers,mine:Weights,room:Room|undefined,quick?:QuickLimits,sitting?:ReadonlySet<string>)=>!!deck&&sittingFull(deck,answers,mine,handSize(deck),ROOM[room??'sitting'].points,quick,sitting);
// The decks for this energy, the open deck, and where its focus card stands.
export function deal({fleet,energy,open,later,at,answers,deferred,rested,mine,pickState}:DealIn){
 const shown=fleet&&energy?askDecks(fleet,energy,pickState):[];
 // an open deck stays open after its last cards are sent, to show what was sent and offer the next deck
 const deck=open===null?undefined:shown.find(d=>d.name===open)??emptyDeck(open);
 const order=deck?deckOrder(deck,later,deferred):[];
 // a card that left the deck (answered elsewhere, deferred, reweighed, or gone from the feed) gives way to the first open card
 const cur=currentId(order,deck&&at[deck.name],id=>!!answers[id]);
 const card=deck?.cards.find(c=>c.id===cur);
 const waiting=deck?waitingCard(deck.cards,deferred,answers):undefined,halted=!!waiting&&!card;
 // while a work-through card waits in the saved deck, that deck is the only one to open
 const lock=shown.find(d=>d.name===SAVED_DECK&&!!waitingCard(d.cards,deferred,answers));
 const next=halted?undefined:(lock?[lock]:shown).find(d=>d!==deck&&d.cards.some(c=>!answers[c.id]));
 const {forced,held,needsBreak}=cardState(card,deferred,answers,rested);
 const full=sittingDone(deck,answers,mine,pickState.room,pickState.quick,pickState.sitting);
 const shownLater=laterShown(deck,later,deferred);
 return {shown,deck,order,cur,card,next,forced,held,needsBreak,full,waiting,halted,shownLater,locked:lock?.name};
}

// The counts for the page header and the check-in: open cards by weight, cards per energy level, and overdue cards.
function tallies(fleet:Fleet|null,gone:ReadonlySet<string>,mine:Weights,deferred:Deferrals,pickState:Picks){
 const open=fleet?openCards(fleet,gone):[],counts=weightCounts(open,mine);
 return {counts,total:counts.quick+counts.think+counts.deep,left:fleet?energyCounts(fleet,pickState):{low:0,ok:0,high:0},overdue:overdueCount(open,deferred)};
}

// The energy the sitting is dealt for: none while the reader is choosing, else the latest check-in weighed against later corrections and observed picks.
const readEnergy=(choosing:boolean,reads:EnergyReading[],observed:Weight[])=>{const [first,...fixes]=reads;return choosing||!first?null:sittingEnergy(first,fixes,observed);};
// The quick answer limits, with a sitting size set by hand replacing the item cap.
const liveQuick=(quick:QuickLimits)=>{const mixed=handSetSittingSize()?.mixed;return mixed?{...quick,items:mixed}:quick;};
// The picks that still stand as observed behavior: one entry per card, dropped when the card is put off.
const withCarried=(old:Record<string,Weight>,id:string,weight:Weight|undefined)=>{const next=Object.fromEntries(Object.entries(old).filter(([key])=>key!==id));return weight===undefined?next:{...next,[id]:weight};};
// Whether this answer ends a quick sitting.
const quickStopped=(deck:Deck|undefined,answers:Answers,quick:QuickLimits,sitting:ReadonlySet<string>)=>!!deck&&deck.name===QUICK_ANSWER&&quickDone(deck,answers,handSize(deck),quick,sitting);

export function AskCards({fleet,error,onConfirm}:Props){
 const [room,setRoom]=useState<Room>(startRoom),[reads,setReads]=useState<EnergyReading[]>([]),[choosing,setChoosing]=useState(true),[observed,setObserved]=useState<Weight[]>([]),[carried,setCarried]=useState<Record<string,Weight>>({}),[sitting,setSitting]=useState<ReadonlySet<string>>(new Set()),[mine,setMine]=useState<Weights>(loadWeights),[deferred,setDeferred]=useState<Deferrals>(loadDeferred),[later,setLater]=useState<ReadonlySet<string>>(new Set()),[gone,setGone]=useState<ReadonlySet<string>>(new Set()),[rested,setRested]=useState<ReadonlySet<string>>(new Set()),[putOff,setPutOff]=useState<ReadonlySet<string>>(new Set()),[pinned,setPinned]=useState<ReadonlySet<string>>(new Set()),[dealt,setDealt]=useState<Weights>({});
 const [answers,setAnswers]=useState<Answers>({}),[stopped,setStopped]=useState(false),[open,setOpen]=useState<string|null>(null),[at,setAt]=useState<Record<string,string|null|undefined>>({}),[delivery,setDelivery]=useState<Record<string,DeliveryResult[]|undefined>>({}),[sending,setSending]=useState(false),[sendError,setSendError]=useState('');
 const noteRef=useRef<HTMLInputElement>(null),ownRef=useRef<HTMLInputElement>(null);
 const energy=readEnergy(choosing,reads,observed);
 const [quick]=useState(loadQuickLimits),quickLimits=liveQuick(quick),pickState={room,mine,dealt,deferred,gone,putOff,pinned,quick:quickLimits,answers,sitting,stopped};
 const pickRoom=(r:Room)=>{setRoom(r);keepRoom(r);};
 const {counts,total,left,overdue}=tallies(fleet,gone,mine,deferred,pickState);
 const {shown,deck,order,cur,card,next,forced,held,needsBreak,full,waiting,halted,shownLater,locked}=deal({fleet,energy,open,later,at,answers,deferred,rested,mine,pickState});
 const goTo=(id:string|null)=>{if(deck)setAt(old=>({...old,[deck.name]:id}));};
 const stop=()=>goTo(null);
 const openDeck=(d:Deck)=>{if(!openable(locked,d.name))return;setOpen(d.name);setSendError('');setDelivery(old=>({...old,[d.name]:undefined}));setAt(old=>d.name in old?old:{...old,[d.name]:undefined});};
 const readObserved=()=>setObserved(Object.values(carried));
 const checkIn=(e:Energy|null)=>{if(e)setReads(old=>[...old,{energy:e,at:Date.now()}]);setStopped(false);setSitting(new Set());readObserved();setChoosing(!e);setOpen(null);setAt({});setDealt(mine);setPutOff(new Set());setPinned(new Set());};
 // a pick pins the card, so the fallback to the first open card does not move past it
 const carry=(id:string,weight:Weight|undefined)=>setCarried(old=>withCarried(old,id,weight));
 const save=(answer:SittingAnswer)=>{if(!card)return;const next={...answers,[card.id]:answer},nextSitting=new Set(sitting).add(card.id);setAnswers(next);setSitting(nextSitting);carry(card.id,carries(answer)?judge(card,mine).weight:undefined);if(quickStopped(deck,next,quickLimits,nextSitting))setStopped(true);goTo(card.id);};
 // Next stops at the send card once the sitting is full; Back walks freely
 const move=(step:-1|1)=>{if(halted||(step>0&&held))return;goTo(moveTarget(order,cur,step,{answers,full,waiting}));};
 const thinkLater=()=>{if(!card)return;setLater(old=>toggled(old,card.id));goTo(landing(stepFrom(order,cur,1),waiting));};
 const defer=()=>{if(!card||forced)return;const list={...deferred,[card.id]:(deferred[card.id]??0)+1};setDeferred(list);storeDeferred(list);setPutOff(old=>new Set(old).add(card.id));setAnswers(old=>undoAnswer(old,card.id));carry(card.id,undefined);goTo(landing(stepFrom(order,cur,1),waiting));};
 const weigh=(weight:Weight)=>{if(!card)return;const list={...mine,[card.id]:weight};setMine(list);storeWeights(list);setPinned(old=>new Set(old).add(card.id));goTo(card.id);};
 const send=async()=>{
  const batch=deck?deck.cards.map(c=>answers[c.id]).filter(Boolean):[];
  if(!deck||!onConfirm||sending||!batch.length)return;
  if(deck.name===QUICK_ANSWER)setStopped(true);
  setSending(true);setSendError('');
  try{const results=await onConfirm(batch),done=new Set(acceptedAsks(results,batch));setDelivery(old=>({...old,[deck.name]:results}));setGone(old=>new Set([...old,...done]));setAnswers(old=>Object.fromEntries(Object.entries(old).filter(([id])=>!done.has(id))));}
  catch(e){setSendError(e instanceof Error?e.message:'Could not send answers.');}
  finally{setSending(false);}
 };
 const leave=()=>{if(held)return;if(!waiting){setOpen(null);readObserved();}else if(halted)checkIn(null);else stop();},openNext=()=>{if(next)openDeck(next);else checkIn(null);};
 const rest=()=>{if(card)setRested(old=>new Set(old).add(card.id));};
 useDeckKeys({needsBreak,card,deck,energy,next,shown,total,forced,noteRef,ownRef,move,stop,thinkLater,defer,save,rest,leave,send,openNext,openDeck,checkIn});
 const answeredHere=deck?deck.cards.filter(c=>answers[c.id]).length:0;
 return <main className="ad-page">
  <style>{CSS}</style>
  <header className="ad-head">
   <h1>Ask decks</h1>
   <span className="ad-dim">{fleet?freshness(fleet.updatedAt):''}</span>
   <a className="ad-link" href="/">back to the board</a>
  </header>
  <PaceLines fleet={fleet}/>
  {error&&<p role="alert">{error}</p>}
  {!fleet?<p role="status">{error?'The fleet is unavailable.':'Reading fleet…'}</p>
  :deck?<section className="ad-focus" aria-label={deck.name}>
   <DeckHead deck={deck} order={order} cur={cur} answers={answers} later={shownLater} mine={mine} points={ROOM[room].points} quick={quickLimits} sitting={sitting} leave={held||halted?undefined:leave}/>
   {needsBreak?<BreakFirst card={card!} answered={answeredHere} ready={rest} stop={stop}/>
   :card?<>
    <FocusCard key={card.id} card={card} given={answers[card.id]} later={shownLater.has(card.id)} deferred={deferred[card.id]??0} forced={forced} mine={mine} noteRef={noteRef} ownRef={ownRef} save={save} weigh={weigh}/>
    <DeckNav first={order.indexOf(card.id)<=0} later={shownLater.has(card.id)} canDefer={!forced} step={card.ask.form==='step'} held={held} answered={answeredHere} on={{back:()=>move(-1),next:()=>move(1),thinkLater,defer,skip:()=>save(answerFor(itemOf(card),'skip')),grill:()=>save(answerFor(itemOf(card),'grill')),stop}}/>
    <p className="ad-dim">A pick marks the card; Next moves on. Nothing goes to Firstmate until you send.</p>
   </>:<DeckEnd deck={deck} answers={answers} full={full} delivery={delivery[deck.name]} sending={sending} error={sendError} canSend={!!onConfirm} next={next} left={total} halted={halted} send={send} goTo={goTo} openNext={openNext} leave={leave}/>}
  </section>
  :<><RoomRow room={room} quick={quickLimits} pick={pickRoom}/><Home counts={counts} energy={energy} left={left} overdue={overdue} pick={checkIn}>{energy&&<DeckList shown={shown} energy={energy} counts={counts} answers={answers} mine={mine} started={at} locked={locked} checkIn={()=>checkIn(null)} openDeck={openDeck}/>}</Home></>}
 </main>;
}

const CSS=`
.ad-page{max-width:1280px;margin:0 auto;padding:24px 28px 60px;display:flex;flex-direction:column;gap:16px;overflow-wrap:anywhere}
.ad-head{display:flex;align-items:baseline;gap:8px 24px;flex-wrap:wrap;border-bottom:4px solid var(--f1);padding-bottom:12px}
.ad-head h1{margin:0;font:600 30px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--peach)}
.ad-head .ad-link{margin-left:auto}
.ad-dim{margin:0;color:var(--dim);font-size:16px}
.ad-big{font:500 30px/1.2 var(--body);margin:12px 0;color:#FFF4DC}
.ad-link{background:none;border:0;padding:6px 0;color:var(--dim);font:600 14px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;cursor:pointer;text-decoration:none;white-space:nowrap}
.ad-link:hover,.ad-link[aria-pressed=true]{color:var(--peach)}
.ad-link:disabled{opacity:.4;cursor:default}
.ad-page kbd.k{margin-left:6px;font:500 12px/1 Menlo,monospace;color:var(--dim);border:1px solid #4A4252;border-radius:4px;padding:2px 4px}
.ad-sum{margin:0;font:600 18px/1.2 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--dim)}
.ad-sum b{color:#FFF4DC;font-size:24px}
.ad-checkin{display:flex;flex-direction:column;gap:12px;max-width:860px}
.ad-checkin h2{margin:6px 0 0;font:600 20px/1.1 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--dim)}
.ad-energy{display:grid;grid-template-columns:1fr auto auto;grid-template-rows:auto auto;column-gap:16px;align-items:center;text-align:left;background:#0E0B11;color:var(--text);border:1.5px solid #4A4252;border-left:9px solid #6FA0F0;border-radius:14px;padding:14px 18px;cursor:pointer;min-height:64px}
.ad-energy.ok{border-left-color:var(--peach)}
.ad-energy.high{border-left-color:#B9A2E8}
.ad-energy:hover,.ad-energy:focus-visible{border-color:#FFF4DC}
.ad-energy b{font:500 26px/1.1 var(--body);color:#FFF4DC}
.ad-energy small{grid-row:2;color:var(--dim);font-size:16px}
.ad-energy span{grid-column:2;grid-row:1/3;font:600 16px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;color:var(--peach)}
.ad-energy kbd.k{grid-column:3;grid-row:1/3}
.ad-rooms{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.ad-rooms .lab{color:var(--dim);font:600 15px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;margin-right:6px}
.ad-room{background:none;color:#FFF4DC;border:1.5px solid #7E7468;border-radius:999px;padding:10px 20px;min-height:44px;font:600 16px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;cursor:pointer}
.ad-room[aria-pressed=true]{background:var(--peach);border-color:var(--peach);color:#1A1410}
.ad-room:focus-visible{outline:2px solid #FFF4DC;outline-offset:2px}
.ad-pace{margin-top:-8px}
.ad-energynow{margin:0;display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;font-size:17px;color:var(--dim)}
.ad-energynow b{color:#FFF4DC;font:600 20px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase}
.ad-weight{margin:0;display:flex;align-items:center;gap:6px 12px;flex-wrap:wrap}
.ad-weighs{display:inline-flex;gap:10px}
.ad-overdue{margin:0;font-size:17px;color:#F2B8B8}
.ad-w{font:600 13px/1 var(--lab);letter-spacing:.08em;text-transform:uppercase;padding:6px 11px;border-radius:999px;background:#6FA0F0;color:#000}
.ad-w.think{background:var(--peach)}
.ad-w.deep{background:#B9A2E8}
.ad-force{margin:0;border:1.5px solid #B9A2E8;border-radius:10px;padding:10px 12px;font-size:17px;color:#E6DCF7}
.ad-force b{color:#FFF4DC}
.ad-card.forced{border-left-color:#B9A2E8}
.ad-card.ad-break{border-left-color:#B9A2E8}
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
.ad-opt small.ad-why-pick{color:#E8DCCB}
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
.ad-energy b{font-size:22px}
}`;
