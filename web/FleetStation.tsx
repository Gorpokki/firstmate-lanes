import React,{useEffect,useMemo,useRef,useState} from 'react';
import {LastWord} from './display-text';
import {MODES} from './ascii3d';
import {clickShown,deriveFleet,goneQuiet,OLD_DONE_DAYS,shipPill,shippingIndex,shippingLanes,shownStates,yardLanes,YARD_SHOWN,type FleetDisplay} from './fleet-model';
import {Holo,fieldKey,setShipView,useShipView} from './Holo';
import {assignedShip,type ShipMesh} from './mesh-catalog';
import {Shipyard,type YardCamera} from './Shipyard';
import {YARD_HELP,YARD_KEY} from './shipyard-model';
import {laneLabel,laneLabels} from './lane-labels';
import {keepsKey,laneWords,stateColors,type Fleet,type Lane} from './stations';

type Props={fleet:Fleet;meshes:ShipMesh[];lane:Lane|undefined;motion:boolean;flash:string[];onSelect:(id:string)=>void;onOpen:(id:string)=>void;display:FleetDisplay;setDisplay:(view:FleetDisplay)=>void;shippingID:string;selectShip:(id:string)=>void};
// The ship state pill: its word carries the state; the tint only repeats it.
const ShipPill=({lane}:{lane:Lane})=>{const pill=shipPill(lane);return pill?<span className="ship-state" style={{'--c':pill.color} as React.CSSProperties}>{pill.label}{lane.bead&&<small> · {lane.bead}</small>}</span>:null;};
const Key=({k}:{k:string})=><kbd className="k" aria-hidden="true">{k}</kbd>;
const keepsFleetKey=(e:KeyboardEvent)=>e.defaultPrevented||e.repeat||e.shiftKey||fieldKey(e)||keepsKey(e.target instanceof HTMLElement?e.target:null,e.key);

type TileProps={label:string;lane:Lane;selected:string;motion:boolean;flash:string[];onSelect:(id:string)=>void;onOpen:(id:string)=>void};
// A lane's tile: soft in its state's colour, bright when it needs you, grey when it holds; a working tile pulses while Motion is on.
const Tile=({label,lane,selected,motion,flash,onSelect,onOpen}:TileProps)=><button type="button" aria-pressed={lane.id===selected}
 className={`tile${lane.state==='holding'?' grey':lane.state==='needs you'?'':' soft'}${lane.id===selected?' sel':''}${motion&&flash.includes(lane.id)?' flash':''}${lane.state==='working'?motion?' work':' work stop':''}`}
 style={lane.state==='holding'?undefined:{'--c':stateColors[lane.state]} as React.CSSProperties}
 onClick={()=>onSelect(lane.id)} onDoubleClick={()=>onOpen(lane.id)} title={`${label}: ${lane.state}${goneQuiet(lane)?' · gone quiet':''}`}>
 <span>{label}{goneQuiet(lane)?' · gone quiet':''}</span>{lane.asks.length>0&&<b>{lane.asks.length}</b>}
</button>;
// The shipyard's tools: the camera angle (t), zoom and fit, and the ship view (v) it shares with the side panel.
function YardTools({top,setTop,camera}:{top:boolean;setTop:(on:boolean)=>void;camera:React.RefObject<YardCamera|null>}){
 const view=useShipView();
 return <>
  <span className="seg2" role="group" aria-label="Yard camera"><button type="button" className={top?'':'on'} aria-pressed={!top} onClick={()=>setTop(false)}>Angle</button><button type="button" className={top?'on':''} aria-pressed={top} onClick={()=>setTop(true)}>Top</button></span><Key k="t"/>
  <span className="seg2 cam" role="group" aria-label="Yard zoom"><button type="button" aria-label="Farther" onClick={()=>camera.current?.zoom('out')}>−</button><button type="button" aria-label="Nearer" onClick={()=>camera.current?.zoom('in')}>+</button><button type="button" onClick={()=>camera.current?.fit()}>fit all</button></span>
  <span className="seg2" role="group" aria-label="Ship view">{MODES.map(([m,label])=><button key={m} type="button" className={view.mode===m?'on':''} aria-pressed={view.mode===m} onClick={()=>setShipView({mode:m})}>{label}</button>)}</span><Key k="v"/>
 </>;
}
type Share={state:string;label:string;count:number};
// The yardbar: each state's share of the lanes; a click shows or hides its ships.
const Yardbar=({shares,showing,total,onClick}:{shares:Share[];showing:string[];total:number;onClick:(state:string)=>void})=><div className="yardbar" role="group" aria-label="The share of each lane state; a click shows or hides its ships">
 {shares.map(({state,label,count})=><button key={state} type="button" className={showing.includes(state)?'on':''} aria-pressed={showing.includes(state)} style={{flexGrow:count,'--c':stateColors[state]} as React.CSSProperties} onClick={()=>onClick(state)} title={`${count} of ${total} lanes: ${label}. Click: ${showing.includes(state)?'hide':'show'} their ships`}><b>{count}</b> {label}</button>)}
 <span>{YARD_HELP}</span>
</div>;
// The older done lanes' row, folded at first, the same shape as the holding row: a click opens it.
const OlderRow=({open,flip,count}:{open:boolean;flip:()=>void;count:number})=><div className="hold older">
 <button type="button" className="link" aria-expanded={open} onClick={flip}>{count} older done {count===1?'lane':'lanes'} {open?'▾':'▸'}</button>
 <span>done more than {OLD_DONE_DAYS} days ago</span>
</div>;
// The holding row, collapsed at first (h): its count, parked and gone quiet, and a dot for each holding lane.
const HoldRow=({open,flip,held,parked,quiet,labels}:{labels:Map<string,string>;open:boolean;flip:()=>void;held:Lane[];parked:number;quiet:number})=><div className="hold">
 <button type="button" className="link" aria-expanded={open} onClick={flip}>Holding · {held.length} {open?'▾':'▸'}<Key k="h"/></button>
 <span>{parked} parked, {quiet} gone quiet{!open&&quiet>0&&`: ${held.filter(goneQuiet).map(lane=>laneLabel(labels,lane)).join(', ')}`}</span>
 {!open&&<span className="dots" aria-hidden="true">{held.map(lane=><i key={lane.id}/>)}</span>}
</div>;
// The side panel: the selected lane's ship turning in the holo, its state, its words and the crew's last word.
function Panel({sel,label,meshes,onOpen}:{sel:Lane;label:string;meshes:ShipMesh[];onOpen:(id:string)=>void}){
 const ship=assignedShip(sel.id,meshes);
 return <aside className="panel" aria-label="Selected lane">
  <Holo key={sel.id} mesh={ship?.mesh} state={sel.state} sourceState={sel.sourceState} name={ship?.name||'No admitted ship'}/>
  <h2>{label}</h2>
  <div className="state"><i style={{background:stateColors[sel.state]}}/><b>{sel.state}</b> <ShipPill lane={sel}/></div>
  <p className="sw">{laneWords(sel)}</p>
  {sel.now&&<><span className="nowlab">Crew's last word</span><LastWord text={sel.now}/></>}
  <div><button type="button" className="link" onClick={()=>onOpen(sel.id)}>open the lane ▸<Key k="enter"/></button></div>
 </aside>;
}

function ShippingCarousel({fleet,meshes,motion,shippingID,selectShip,onOpen}:Pick<Props,'fleet'|'meshes'|'motion'|'shippingID'|'selectShip'|'onOpen'>){
 const lanes=useMemo(()=>shippingLanes(fleet),[fleet]),labels=useMemo(()=>laneLabels(fleet.stationLanes),[fleet]);
 const index=shippingIndex(lanes,shippingID),lane=lanes[index],id=lane?.id??'';
 const many=lanes.length>1,ship=lane&&assignedShip(id,meshes);
 useEffect(()=>{selectShip(id);},[id,selectShip]);
 const move=(by:number)=>selectShip(lanes[shippingIndex(lanes,id,by)]!.id);
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{
   if(!lane||keepsFleetKey(e))return;
   if(e.key==='Enter')onOpen(id);
   else if(many&&e.key==='ArrowLeft')move(-1);
   else if(many&&e.key==='ArrowRight')move(1);
   else return;
   e.preventDefault();
  };
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
 },[lanes,id,many,onOpen,selectShip]);
 return <section className="ship-carousel" aria-label="Shipping now" aria-roledescription="carousel">
  {fleet.beadsError&&<p className="beads-error" role="alert">{fleet.beadsError}</p>}
  {lane?<><div className="shipping-heading" aria-live="polite" aria-atomic="true">
   <h2>{laneLabel(labels,lane)}</h2>
   <span><ShipPill lane={lane}/> {lane.home==='main'?'Main home':lane.home}</span>
   <b>{index+1} of {lanes.length}</b>
  </div>
  <Holo key={id} mesh={ship?.mesh} state={lane.state} name={ship?.name||'No admitted ship'} paused={!motion} preview/>
  <div className="shipping-nav" role="group" aria-label="Shipping controls">
   <button type="button" className="btn" aria-label="Previous ship" disabled={!many} onClick={()=>move(-1)}><span aria-hidden="true">←</span> Previous</button>
   <button type="button" className="btn open-ship" onClick={()=>onOpen(id)}>Open lane</button>
   <button type="button" className="btn" aria-label="Next ship" disabled={!many} onClick={()=>move(1)}>Next <span aria-hidden="true">→</span></button>
  </div></>:<p role="status">No lanes are shipping now.</p>}
 </section>;
}

const DISPLAYS:[FleetDisplay,string][]=[['grid','Heat grid'],['yard','Shipyard'],['shipping','Shipping now']];

// Fleet keeps the heat grid and shipyard beside the live shipping carousel.
export function FleetStation({fleet,meshes,lane,motion,flash,onSelect,onOpen,display,setDisplay,shippingID,selectShip}:Props){
 const selected=lane?.id??'',yard=display==='yard',shipping=display==='shipping';
 const [top,setTop]=useState(true),[hold,setHold]=useState(false),[older,setOlder]=useState(false),[shown,setShown]=useState(YARD_SHOWN);
 const view=useShipView(),camera=useRef<YardCamera>(null);
 const board=useMemo(()=>shipping?null:deriveFleet(fleet),[shipping,fleet]);
 const present=board?.shares.map(share=>share.state)??[],showing=shownStates(shown,present);
 const labels=useMemo(()=>laneLabels(fleet.stationLanes),[fleet]),tileProps={selected,motion,flash,onSelect,onOpen};
 const tile=(lane:Lane)=><Tile key={`${lane.id}|${lane.secondMate}`} lane={lane} label={laneLabel(labels,lane)} {...tileProps}/>;
 useEffect(()=>{
  const keys:Record<string,()=>void>={b:()=>setDisplay(display==='grid'?'yard':'grid'),r:()=>setDisplay('shipping')};
  if(yard)keys.t=()=>setTop(on=>!on);
  if(display==='grid')keys.h=()=>setHold(on=>!on);
  const key=(e:KeyboardEvent)=>{const run=keys[e.key];if(!run||keepsFleetKey(e))return;e.preventDefault();run();};
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
 },[display,setDisplay,yard]);
 return <section className={`fleet-station${yard?' shipyard':''}`} aria-label="Fleet">
  <div className="vtitle">
   <span className="lab">Fleet · {fleet.stationLanes.length} {fleet.stationLanes.length===1?'lane':'lanes'}</span>
   <span className="seg2 fleet-displays" role="group" aria-label="Fleet display">{DISPLAYS.map(([id,label])=><button key={id} type="button" className={display===id?'on':''} aria-pressed={display===id} onClick={()=>setDisplay(id)}>{label}</button>)}</span><Key k={shipping?'r':'b · r'}/>
   {yard&&<YardTools top={top} setTop={setTop} camera={camera}/>}
   <span className="sp"/>{!shipping&&<span>{yard?<>{YARD_KEY[0]}<br/>{YARD_KEY[1]}</>:'a number: open asks'}</span>}
  </div>
  {board?<>
  {yard&&<Yardbar shares={board.shares} showing={showing} total={board.rows.length} onClick={state=>setShown(old=>clickShown(old,state,present))}/>}
  <div className="fleet">
   <div className="left">
    {yard?<Shipyard ref={camera} lanes={yardLanes(board,showing,older).map(l=>({...l,name:laneLabel(labels,l)}))} meshes={meshes} selected={selected} top={top} mode={view.mode} motion={motion} onPick={onSelect}/>
     :board.groups.map(group=><React.Fragment key={group.state}><div className="grp"><span className="lab">{group.label} · {group.lanes.length}</span></div><div className="tiles">{group.lanes.map(tile)}</div>
      {group.old.length>0&&<><OlderRow open={older} flip={()=>setOlder(on=>!on)} count={group.old.length}/>{older&&<div className="tiles held">{group.old.map(tile)}</div>}</>}</React.Fragment>)}
    {yard&&showing.includes('done')&&board.old.length>0&&<OlderRow open={older} flip={()=>setOlder(on=>!on)} count={board.old.length}/>}
    {!yard&&<HoldRow labels={labels} open={hold} flip={()=>setHold(on=>!on)} held={board.hold} parked={board.parked} quiet={board.quiet}/>}
    {!yard&&hold&&<div className="tiles held">{board.hold.map(tile)}</div>}
   </div>
   {lane&&<Panel sel={lane} label={laneLabel(labels,lane)} meshes={meshes} onOpen={onOpen}/>}
  </div>
  </>:<ShippingCarousel {...{fleet,meshes,motion,shippingID,selectShip,onOpen}}/>}
 </section>;
}
