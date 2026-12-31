(function(){
"use strict";

/* ── 8-Semester Course Catalog ── */
var SEMESTERS={
L1T1:{label:"L-1 T-1",title:"Level 1, Term I",totalCredits:19.5,courses:[
{code:"EEE 101",name:"Electrical Circuit I",theory:true},
{code:"EEE 102",name:"Electrical Circuits I Laboratory",theory:false},
{code:"CSE 109",name:"Computer Programming",theory:true},
{code:"CSE 110",name:"Computer Programming Sessional",theory:false},
{code:"CE 106",name:"Engineering Drawing",theory:false},
{code:"PHY 121",name:"Waves and Oscillations, Optics and Thermal Physics",theory:true},
{code:"MATH 157",name:"Calculus I",theory:true},
{code:"MATH 159",name:"Calculus II",theory:true}
]},
L1T2:{label:"L-1 T-2",title:"Level 1, Term II",totalCredits:19.5,courses:[
{code:"EEE 105",name:"Electrical Circuits II",theory:true},
{code:"EEE 106",name:"Electrical Circuits II Laboratory",theory:false},
{code:"PHY 165",name:"Electricity and Magnetism, Modern Physics and Mechanics",theory:true},
{code:"PHY 102",name:"Physics Sessional",theory:false},
{code:"CHEM 101",name:"Chemistry",theory:true},
{code:"CHEM 114",name:"Inorganic Quantitative Analysis Sessional",theory:false},
{code:"MATH 257",name:"Ordinary and Partial Differential Equations",theory:true},
{code:"HUM 127/277/137",name:"Sociology / Fundamental of Economics / Professional Ethics",theory:true}
]},
L2T1:{label:"L-2 T-1",title:"Level 2, Term I",totalCredits:19.5,courses:[
{code:"EEE 201",name:"Electronic Circuits I",theory:true},
{code:"EEE 202",name:"Electronic Circuits I Laboratory",theory:false},
{code:"EEE 203",name:"Energy Conversion I",theory:true},
{code:"EEE 211",name:"Continuous Signals and Linear Systems",theory:true},
{code:"EEE 212",name:"Numerical Technique Laboratory",theory:false},
{code:"MATH 259",name:"Linear Algebra",theory:true},
{code:"HUM 135",name:"English",theory:true},
{code:"HUM 272",name:"Developing English Skills Laboratory",theory:false}
]},
L2T2:{label:"L-2 T-2",title:"Level 2, Term II",totalCredits:19.5,courses:[
{code:"EEE 205",name:"Energy Conversion II",theory:true},
{code:"EEE 206",name:"Energy Conversion II Laboratory",theory:false},
{code:"EEE 207",name:"Electronic Circuits II",theory:true},
{code:"EEE 208",name:"Electronic Circuits II Laboratory",theory:false},
{code:"EEE 209",name:"Engineering Electromagnetics",theory:true},
{code:"ME 267",name:"Mechanical Engineering Fundamentals",theory:true},
{code:"ME 268",name:"Mechanical Engineering Fundamentals Laboratory",theory:false},
{code:"MATH 357",name:"Probability and Statistics",theory:true}
]},
L3T1:{label:"L-3 T-1",title:"Level 3, Term I",totalCredits:19.5,courses:[
{code:"EEE 305",name:"Power System I",theory:true},
{code:"EEE 306",name:"Power System I Laboratory",theory:false},
{code:"EEE 307",name:"Electrical Properties of Materials",theory:true},
{code:"EEE 309",name:"Communication System I",theory:true},
{code:"EEE 310",name:"Communication System I Laboratory",theory:false},
{code:"EEE 311",name:"Digital Signal Processing I",theory:true},
{code:"EEE 312",name:"Digital Signal Processing I Laboratory",theory:false},
{code:"HUM 279",name:"Financial and Managerial Accounting",theory:true}
]},
L3T2:{label:"L-3 T-2",title:"Level 3, Term II",totalCredits:19.5,courses:[
{code:"EEE 303",name:"Digital Electronics",theory:true},
{code:"EEE 304",name:"Digital Electronics Laboratory",theory:false},
{code:"EEE 313",name:"Solid State Devices",theory:true},
{code:"EEE 315",name:"Power Electronics",theory:true},
{code:"EEE 316",name:"Power Electronics Laboratory",theory:false},
{code:"EEE 317",name:"Control System I",theory:true},
{code:"EEE 318",name:"Control System I Laboratory",theory:false},
{code:"IPE 493",name:"Industrial Management",theory:true}
]},
L4T1:{label:"L-4 T-1",title:"Level 4, Term I",totalCredits:21.0,courses:[
{code:"EEE 400",name:"Thesis",theory:false},
{code:"EEE 415",name:"Microprocessors and Embedded Systems",theory:true},
{code:"EEE 416",name:"Microprocessors and Embedded Systems Laboratory",theory:false},
{code:"EEE 439",name:"Communication Systems II",theory:true},
{code:"Elective I",name:"Elective I (EEE XXX)",theory:true},
{code:"Elective II",name:"Elective II (EEE XXX)",theory:true},
{code:"Elective II Lab",name:"Elective II Laboratory (EEE XXX)",theory:false},
{code:"Elective III",name:"Elective III (EEE XXX)",theory:true}
]},
L4T2:{label:"L-4 T-2",title:"Level 4, Term II",totalCredits:19.5,courses:[
{code:"EEE 400",name:"Thesis",theory:false},
{code:"EEE 414",name:"Electrical Service Design",theory:false},
{code:"Elective IV",name:"Elective IV (EEE XXX)",theory:true},
{code:"Elective IV Lab",name:"Elective IV Laboratory (EEE XXX)",theory:false},
{code:"Elective V",name:"Elective V (EEE XXX)",theory:true},
{code:"Elective VI",name:"Elective VI (EEE XXX)",theory:true},
{code:"Elective VI Lab",name:"Elective VI Laboratory (EEE XXX)",theory:false},
{code:"Elective VII",name:"Elective VII (EEE XXX)",theory:true}
]}
};

var SEM_ORDER=["L1T1","L1T2","L2T1","L2T2","L3T1","L3T2","L4T1","L4T2"];

var core=window.PlannerBlood;

/* ── Storage Keys & Versioning ── */
var STORAGE_VERSION=1;
var DEFAULT_SEMESTER=SEM_ORDER[0];
var activeSemester=DEFAULT_SEMESTER;

function semKeys(semId){
if(semId==="L2T2"){
return{routine:"bsd_routine_v1",events:"bsd_events_v1",marks:"bsd_marks_v1",assignments:"bsd_assignments_v1"};
}
return{
routine:"bsd_routine_v1_"+semId,
events:"bsd_events_v1_"+semId,
marks:"bsd_marks_v1_"+semId,
assignments:"bsd_assignments_v1_"+semId
};
}

/* ── Safe Storage Helpers ── */
function load(key){
try{var s=BSDStore.getItem(key);return s?JSON.parse(s):[];}catch(e){return[];}
}
/* ── State ── */
var routine=[];
var events=[];
var marks=[];
var assignments=[];
var tools=window.PlannerTools;
var viewingWeek;
var editingOccurrence;
var renderedGradeSemester;

/* ── Utility ── */
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8);}

function setStatus(msg){
var el=document.getElementById("status");
if(el)el.textContent=msg;
}

function todayStr(){
var d=new Date();
var y=d.getFullYear();
var m=String(d.getMonth()+1).padStart(2,"0");
var dd=String(d.getDate()).padStart(2,"0");
return y+"-"+m+"-"+dd;
}

function plannerSnapshot(){
return {sem:activeSemester,routine:routine,events:events,marks:marks,assignments:assignments,
courses:getActiveCourses().map(function(c){return Object.assign({},c,courseSlotConfig(c));})};
}

function storeAssistantEdits(writes, backward){
try{
BSDStore.group(function(){
writes.forEach(function(entry){
var value=backward?entry.before:entry.after;
if(value===null)BSDStore.removeItem(entry.key);
else BSDStore.setItem(entry.key,value);
});
});
}catch(error){
throw new Error("The planner could not save those changes. Check available storage and try again.");
}
}

// Saves the given lists of the active semester together, or none of them.
function saveTogether(lists){
var keys=semKeys(activeSemester);
keys.planner=tools.assistantChangesStorage;
if(window.Sessional)keys.sessional=window.Sessional.storageKey;
try{
storeAssistantEdits(Object.keys(lists).map(function(field){
return{key:keys[field],before:BSDStore.getItem(keys[field]),after:JSON.stringify(lists[field])};
}),false);
return true;
}catch(e){
// Callers stage new lists, so a refused write leaves the open records intact.
renderAssessmentTracker();
setStatus(e.message);
return false;
}
}

function refreshAssistantEdits(changes){
var keys=semKeys(activeSemester);
routine=load(keys.routine);
marks=load(keys.marks);
events=load(keys.events);
assignments=load(keys.assignments);
tools.adoptAssistantChanges(changes);
renderRoutine();
renderEvents(true);
renderMarks(true);
renderAssessmentTracker();
updateMarkTotals();
renderOverview();
}

function applyAssistantEdits(semester,actions,remote){
if(semester!==activeSemester)throw new Error("The active semester changed. Return to the original semester and resend the request.");
var planner=tools.getBackup();
var calendar=window.TermCalendar,termDates=calendar?calendar.saved():{};
var snapshot=Object.assign(plannerSnapshot(),{termDates:termDates,changes:planner.changes});
var env={tools:tools,today:todayStr(),uid:uid};
var result=remote?window.PlannerAI.prepare(snapshot,remote,env):
  window.PlannerActions.apply(snapshot,planner.changes,actions,env);
if(!result)return;
var keys=semKeys(semester);
var writes=[];
["routine","events","marks","assignments"].forEach(function(field){
var before=BSDStore.getItem(keys[field]);
var after=JSON.stringify(result.draft[field]);
if(JSON.stringify(load(keys[field]))!==after)writes.push({key:keys[field],before:before,after:after});
});
if(JSON.stringify(termDates)!==JSON.stringify(result.draft.termDates))writes.push({key:calendar.KEY,before:BSDStore.getItem(calendar.KEY),after:JSON.stringify(result.draft.termDates)});
var changesUpdated=JSON.stringify(planner.changes)!==JSON.stringify(result.draft.changes);
if(changesUpdated){
var key=tools.assistantChangesStorage;
writes.push({key:key,before:BSDStore.getItem(key),after:JSON.stringify(Object.assign({},planner,{changes:result.draft.changes}))});
}
if(result.log)writes.push(result.log);
storeAssistantEdits(writes,false);
if(writes.length)refreshAssistantEdits(result.draft.changes);
if(remote)return result.entry;
return {receipt:result.receipt,undo:writes.length?function(){
if(activeSemester!==semester)throw new Error("Switch back to the semester where the change was made.");
if(writes.some(function(entry){return BSDStore.getItem(entry.key)!==entry.after;})){
throw new Error("Those records changed again. Review them in Routine or Assessments.");
}
storeAssistantEdits(writes,true);
refreshAssistantEdits(changesUpdated?planner.changes:tools.getBackup().changes);
}:null};
}

function validateDateStr(s){
return core.ask("planner_form","date",{date:s});
}

function dateCompare(a,b){
if(a<b)return -1;if(a>b)return 1;return 0;
}

function el(tag,attrs,children){
var e=document.createElement(tag);
if(attrs)Object.keys(attrs).forEach(function(k){
if(k==="textContent")e.textContent=attrs[k];
else if(k==="className")e.className=attrs[k];
else e.setAttribute(k,attrs[k]);
});
if(children)children.forEach(function(c){if(c)e.appendChild(c);});
return e;
}

/* ── Course Helpers ── */
function getActiveCourses(){
var sem=SEMESTERS[activeSemester];
return sem?sem.courses:[];
}

function isTheoryCourse(code){
var courses=getActiveCourses();
for(var i=0;i<courses.length;i++){
if(courses[i].code===code)return courses[i].theory;
}
return true;
}

/* ── Populate Course Selects ── */
function populateCourseSelects(){
var allCourses=getActiveCourses();

// Main course selects (routine form, event form, mark form)
var mainSelects=document.querySelectorAll("select[name=course]");
mainSelects.forEach(function(sel){
while(sel.options.length>0)sel.remove(0);
allCourses.forEach(function(c){
var opt=document.createElement("option");
opt.value=c.code;
opt.textContent=c.code+" — "+c.name;
sel.appendChild(opt);
});
});
}

/* ── Populate Semester Select ── */
function populateSemesterSelect(){
var sel=document.getElementById("semester-select");
if(!sel)return;
while(sel.options.length>0)sel.remove(0);
SEM_ORDER.forEach(function(id){
var sem=SEMESTERS[id];
var opt=document.createElement("option");
opt.value=id;
opt.textContent=sem.label+" — "+sem.title;
if(id===activeSemester)opt.selected=true;
sel.appendChild(opt);
});
updateHeaderSubtitle();
if(!sel.dataset.bound){
sel.dataset.bound="1";
sel.addEventListener("change",function(){switchSemester(sel.value);});
}
}

function updateHeaderSubtitle(){
var sub=document.getElementById("header-subtitle");
if(!sub)return;
var sem=SEMESTERS[activeSemester];
if(sem){
sub.textContent="BUET EEE · "+sem.label;
}
}

/* ── Switch Semester ── */
function switchSemester(semId){
if(!SEMESTERS[semId])return;
activeSemester=semId;
try{BSDStore.setItem("bsd_active_sem_v1",semId);}catch(e){}

var keys=semKeys(semId);
routine=load(keys.routine);
events=load(keys.events);
marks=load(keys.marks);
assignments=load(keys.assignments);

populateCourseSelects();
updateHeaderSubtitle();
renderRoutine();
renderAssessmentTracker();
renderEvents(true);
renderMarks(true);
updateMarkTotals();
renderOverview();
setStatus("Switched to "+SEMESTERS[semId].label);
}

/* ── Navigation ── */
var VIEW_NAV_PARENTS={routine:"overview",practice:"academics",study:"academics",notebooks:"academics"};
function navViewFor(view){return VIEW_NAV_PARENTS[view]||view;}
function activeViewId(){
var v=document.querySelector(".view.active");
if(v&&v.id&&v.id.indexOf("view-")===0)return v.id.slice(5);
var b=document.querySelector("nav [data-view].active");
return b?b.getAttribute("data-view"):"overview";
}
function syncAcademicsSubnav(view){
var subnav=document.getElementById("academics-subnav");
if(!subnav)return;
var isAcad=view==="academics"||VIEW_NAV_PARENTS[view]==="academics";
subnav.hidden=!isAcad;
subnav.querySelectorAll("[data-academics-link]").forEach(function(btn){
btn.setAttribute("aria-pressed",btn.getAttribute("data-academics-link")===view?"true":"false");
});
}
function openView(view){
if(!view)return false;
var target=document.getElementById("view-"+view);
var navTarget=navViewFor(view);
var btns=document.querySelectorAll("[data-view]");
var match=document.querySelector('[data-view="'+navTarget+'"]');
if(!target&&!match)return false;
btns.forEach(function(b){b.classList.remove("active");b.removeAttribute("aria-current");});
if(match){match.classList.add("active");match.setAttribute("aria-current","page");}
window.scrollTo?.(0,0);
document.querySelectorAll(".view").forEach(function(v){v.classList.remove("active");});
if(target)target.classList.add("active");
syncAcademicsSubnav(view);
if(view==="overview")renderOverview();
if(view==="routine")renderRoutine();
if(view==="assessments")renderAssessHead();
document.dispatchEvent(new CustomEvent("planner:view",{detail:view}));
return true;
}
function initNav(){
var btns=document.querySelectorAll("[data-view]");
btns.forEach(function(btn){
btn.addEventListener("click",function(){
openView(btn.getAttribute("data-view"));
});
});
syncAcademicsSubnav(activeViewId());
}

/* ── Routine ── */
function addRoutineEntry(entry){
if(!saveRoutine(routine.concat(entry),[]))return false;
renderRoutine();
renderOverview();
setStatus("Extra class added.");
return true;
}

function saveRoutine(next,removed){
var planner=tools.getBackup(),lists={routine:next};
var keep=core.records(core.retain_indices,{field:"changes",items:planner.changes,sem:activeSemester,ids:removed});
if(!keep)return false;
var changes=keep.map(function(index){return planner.changes[index];});
if(changes.length!==planner.changes.length)lists.planner=Object.assign({},planner,{changes:changes});
if(!saveTogether(lists))return false;
routine=next;
if(lists.planner)tools.adoptAssistantChanges(changes);
return true;
}

function importRoutineEntriesBatch(items,replaceExisting){
if(!Array.isArray(items))return 0;
var batch=core.records(core.routine_batch,{routine:routine,replace:!!replaceExisting,ids:items.map(uid),
items:items.map(function(item){return{course:item.course,day:parseInt(item.day,10),start:item.start,end:item.end,place:item.place||""};})});
if(!batch)return null;
var next=batch.next,removed=batch.removed,added=batch.added;
if(!saveRoutine(next,removed))return null;
renderRoutine();
renderOverview();
setStatus("Added "+added+" routine entr"+(added===1?"y":"ies")+".");
return added;
}

function removeRoutineEntry(id){
var target=routine.find(function(r){return r.id===id;});
if(!target||!confirm("Permanently remove "+target.course+" from the routine?"))return;
if(!saveRoutine(routine.filter(function(r){return r.id!==id;}),[id]))return false;
renderRoutine();
renderOverview();
setStatus("Class removed.");
return true;
}

function syncOccurrenceFields(){
var form=document.getElementById("routine-occurrence-form");
var operation=form.elements.operation.value;
var base=routine.find(function(entry){return entry.id===editingOccurrence.id;});
var moving=operation==="move";
var cancelling=operation==="cancel";
document.getElementById("routine-move-fields").hidden=cancelling;
document.getElementById("routine-move-fields").disabled=cancelling;
document.getElementById("routine-move-date").hidden=!moving;
form.elements.date.disabled=!moving;
if(operation==="series"&&base){
form.elements.start.value=base.start;
form.elements.end.value=base.end;
form.elements.place.value=base.place;
}
document.getElementById("routine-dialog-error").textContent="";
}

function editRoutineOccurrence(entry, operation){
editingOccurrence=entry;
var dialog=document.getElementById("routine-occurrence");
var form=document.getElementById("routine-occurrence-form");
var base=routine.find(function(item){return item.id===entry.id;});
var date=entry.originalDate;
var oneTime=!!base.date;
var series=form.elements.operation.querySelector('[value="series"]');
series.disabled=oneTime;
series.hidden=oneTime;
form.elements.operation.value=operation;
form.elements.date.value=entry.date;
form.elements.start.value=entry.start;
form.elements.end.value=entry.end;
form.elements.place.value=entry.place||"";
document.getElementById("routine-dialog-title").textContent=entry.course+" · "+tools.dateLabel(date);
document.getElementById("routine-dialog-detail").textContent=base.start+"–"+base.end+(base.place?" · "+base.place:"");
syncOccurrenceFields();
dialog.showModal();
}

function initRoutineChanges(){
var dialog=document.getElementById("routine-occurrence");
var form=document.getElementById("routine-occurrence-form");
form.elements.operation.addEventListener("change",syncOccurrenceFields);
document.getElementById("routine-dialog-close").addEventListener("click",function(){dialog.close();});
document.getElementById("routine-remove-series").addEventListener("click",function(){
var id=editingOccurrence.id;
if(removeRoutineEntry(id))dialog.close();
});
document.getElementById("week-prev").addEventListener("click",function(){
turnToWeek(tools.shiftDate(viewingWeek||tools.weekStart(todayStr()),-7));
});
document.getElementById("week-next").addEventListener("click",function(){
turnToWeek(tools.shiftDate(viewingWeek||tools.weekStart(todayStr()),7));
});
document.getElementById("week-current").addEventListener("click",function(){
turnToWeek(undefined);
});
document.getElementById("routine-add-open").addEventListener("click",function(){openAddClass();});
document.getElementById("routine-dates-open").addEventListener("click",function(){window.TermCalendar.openClasses(activeSemester);});
document.getElementById("routine-add-close").addEventListener("click",function(){
document.getElementById("routine-add").close();
});
form.addEventListener("submit",function(event){
event.preventDefault();
var operation=form.elements.operation.value;
var base=routine.find(function(item){return item.id===editingOccurrence.id;});
if(!base)return;
var fields={date:form.elements.date.value,start:form.elements.start.value,
end:form.elements.end.value,place:form.elements.place.value.trim()};
var changes=core.ask("planner_form",operation,{fields:fields});
if(!changes||changes.problem){
document.getElementById("routine-dialog-error").textContent=changes?.problem||"Could not read this class.";
return;
}
if(operation==="series"){
if(!saveRoutine(routine.map(function(r){
return r===base?Object.assign({},r,changes):r;
}),[]))return;
}else if(!tools.saveOccurrence(activeSemester,base.id,editingOccurrence.originalDate,changes))return;
dialog.close();
document.dispatchEvent(new Event("planner:routine-changed"));
setStatus(operation==="cancel"?"Class occurrence cancelled.":"Timetable updated.");
});
document.addEventListener("planner:routine-changed",function(){
renderRoutine();
renderOverview();
});
}

// Prefills the extra class form from the slot that was pressed.
function openAddClass(date,hour){
var start=viewingWeek||tools.weekStart(todayStr());
var form=document.getElementById("routine-form");
form.elements.date.value=date||(start===tools.weekStart(todayStr())?todayStr():start);
form.elements.start.value=hour===undefined?"":String(hour).padStart(2,"0")+":00";
form.elements.end.value=hour===undefined?"":String(hour).padStart(2,"0")+":50";
document.getElementById("routine-add-error").textContent="";
document.getElementById("routine-add").showModal();
}

// The old week turns over like a page: away when going forward, back in when going back.
function turnToWeek(week){
var from=viewingWeek||tools.weekStart(todayStr());
var to=week||tools.weekStart(todayStr());
var box=document.getElementById("routine-grid");
var old=box.querySelector(".timetable-grid:not(.is-old)");
viewingWeek=week;
renderRoutine();
var table=box.querySelector(".timetable-grid");
if(!old||!table||from===to||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
old.classList.remove("is-turning-out","is-turning-in");
old.classList.add("is-old");
old.inert=true;
box.appendChild(old);
box.classList.add("is-turning");
var page=to>from?old:table;
page.classList.add(to>from?"is-turning-out":"is-turning-in");
page.addEventListener("animationend",function(){
if(!table.isConnected)return;
old.remove();
table.classList.remove("is-turning-in");
box.classList.remove("is-turning");
});
}

function routineHeadline(entries,start,next){
var today=todayStr();
return core.ask("pages_tool","weekLine",{count:entries.length,thisWeek:start===tools.weekStart(today),routine:routine.length>0,
next:next&&{on:next.on,course:next.entry.course,start:next.entry.start,day:next.entry.date===today?"":tools.dateLabel(next.entry.date)}});
}

/* ── Render Routine Grid (Weekly Timetable) ── */
function renderRoutineGrid(){
var gridContainer=document.getElementById("routine-grid");
if(!gridContainer)return;
gridContainer.textContent="";

var start=viewingWeek||tools.weekStart(todayStr());
var end=tools.shiftDate(start,6);
var days=Array.from({length:7},function(_,i){return tools.shiftDate(start,i);});
var entries=days.flatMap(function(date){return tools.occurrenceList(routine,activeSemester,date);});
document.getElementById("routine-week").textContent=tools.dateLabel(start)+" – "+tools.dateLabel(end);
document.getElementById("routine-week").append(el("small",{textContent:window.TermCalendar?.weekNote(activeSemester,start)||""}));
tools.renderChanges(plannerSnapshot(),start);
gridContainer.classList.remove("is-turning");
var clock=new Date();
document.getElementById("scan-choose-btn").classList.toggle("daily-main",!routine.length);
var next=start===tools.weekStart(todayStr())&&tools.classNow(entries,todayStr(),String(clock.getHours()).padStart(2,"0")+":"+String(clock.getMinutes()).padStart(2,"0"));
document.getElementById("routine-fact").textContent=routineHeadline(entries,start,next);
if(!routine.length)gridContainer.appendChild(el("p",{className:"empty-msg",textContent:"Add a screenshot of your routine below, or press a slot to add one class."}));

// Hours to draw and the classes that clash
var span=core.records(core.routine_span,entries);
var minHour=span.first,maxHour=span.last;
var overlaps=new Set(span.overlaps);

// Build table
var table=document.createElement("table");
table.className="timetable-grid";
table.style.setProperty("--hours",maxHour-minHour);

// Header row
var thead=document.createElement("thead");
var headerRow=document.createElement("tr");
headerRow.appendChild(el("th",{textContent:"Day"}));
for(var h=minHour;h<maxHour;h++){
var label=String(h).padStart(2,"0")+":00";
headerRow.appendChild(el("th",{textContent:label}));
}
thead.appendChild(headerRow);
table.appendChild(thead);

// Body
var tbody=document.createElement("tbody");
days.forEach(function(date){
var row=document.createElement("tr");
if(date===todayStr())row.className="is-today";
var dayAdd=el("button",{type:"button",className:"tt-day-add",textContent:tools.dateLabel(date),"aria-label":tools.dateLabel(date)+", add a class"});
dayAdd.addEventListener("click",function(){openAddClass(date);});
row.appendChild(el("td",{className:"tt-day-label"},[dayAdd]));

for(var h=minHour;h<maxHour;h++){
var block=span.blocks.find(function(b){return b.date===date&&b.hour===h;});
if(!block){
// Mouse and touch shortcut; keyboards use the day's own button.
var slot=el("button",{type:"button",className:"tt-slot",tabindex:"-1",textContent:"+","aria-label":"Add a class, "+tools.dateLabel(date)+" at "+String(h).padStart(2,"0")+":00"});
slot.addEventListener("click",openAddClass.bind(null,date,h));
row.appendChild(el("td",{className:"tt-empty"},[slot]));
continue;
}
h+=block.span-1;
var cell=document.createElement("td");
if(block.span>1)cell.colSpan=block.span;

block.rows.map(function(i){return entries[i];}).forEach(function(r){
var block=el("div",{className:"tt-block"});
if(!isTheoryCourse(r.course)){
block.classList.add("is-lab");
}else{
block.classList.add("is-theory");
}
if(r.extra)block.classList.add("is-extra");
if(overlaps.has(r.id))block.classList.add("is-overlap");
if(next&&next.entry===r)block.classList.add("is-next");

var delBtn=el("button",{type:"button",className:"tt-block-del",textContent:"×"});
delBtn.title="Cancel this occurrence";
delBtn.setAttribute("aria-label","Cancel "+r.course+" on "+tools.dateLabel(date));
delBtn.addEventListener("click",function(ev){
ev.stopPropagation();
editRoutineOccurrence(r,"cancel");
});
block.appendChild(delBtn);

var open=el("button",{type:"button",className:"tt-entry-open",textContent:r.course});
open.addEventListener("click",function(ev){ev.stopPropagation();editRoutineOccurrence(r,"move");});
block.appendChild(open);
if(r.moved)block.appendChild(el("span",{className:"tt-extra-pill",textContent:"Moved"}));
if(r.extra){
block.appendChild(el("span",{className:"tt-extra-pill",textContent:"Extra"}));
}
block.appendChild(el("span",{className:"tt-time",textContent:r.start+"–"+r.end}));
if(r.place)block.appendChild(el("span",{className:"tt-place",textContent:r.place}));
block.title="Change this class occurrence";
block.style.cursor="pointer";
block.addEventListener("click",function(){editRoutineOccurrence(r,"move");});
cell.appendChild(block);
});
row.appendChild(cell);
}

tbody.appendChild(row);
});
table.appendChild(tbody);
gridContainer.appendChild(table);
}

function renderRoutine(){
renderRoutineGrid();
}

/* ── Events / Assessments ── */
function addEvent(course,type,title,date,time,place){
if(!validateDateStr(date)){setStatus("Invalid date. Use YYYY-MM-DD.");return false;}
var next=events.concat({id:uid(),course:course,type:type,title:title,date:date,time:time||"",place:place||""});
if(!saveTogether({events:next}))return false;
events=next;
renderEvents();
renderOverview();
setStatus("Assessment added.");
return true;
}

function removeEvent(id){
if(!confirm("Remove this assessment?"))return;
if(!saveRecord("events",events.find(function(e){return e.id===id;}),null))return;
renderEvents();
renderOverview();
setStatus("Assessment removed.");
}

// A list edit also changes the row that owns this slot, if it still exists.
function saveRecord(field,old,fields){
var isDate=field==="events",list=isDate?events:marks;
if(!old)return false;
var key=old.slotKey,lists={},session=window.Sessional;
var owner=key&&assignments.find(function(a){return a.course+"::asgn::"+a.id===key;});
var work=key&&session&&session.workFor(activeSemester,old.course).find(function(w){return session.workKey(w)===key;});
var next=fields?Object.assign({},old,fields):null;
if(owner||work){
var linked=core.ask("planner_form","linked",{field:field,next:next,title:(owner||work).title,sessional:!!work});
if(!linked)return false;
var patch=linked.patch;
next=linked.next;
if(owner)lists.assignments=withAssignment(owner,patch);
if(work){
var data=session.getBackup();
lists.sessional=Object.assign({},data,{work:data.work.map(function(w){return w===work?Object.assign({},w,patch):w;})});
}
}
lists[field]=next?list.map(function(r){return r===old?next:r;}):list.filter(function(r){return r!==old;});
if(!saveTogether(lists))return false;
if(owner)Object.assign(owner,patch);
if(work)Object.assign(work,patch);
if(isDate)events=lists.events;
else marks=lists.marks;
return true;
}

/* One form edits an assessment or a mark. */
var editingRecord;
function openRecordEdit(kind,id,title,values){
var form=document.getElementById("record-edit-form");
editingRecord={kind:kind,id:id};
["event","mark"].forEach(function(k){
var fields=document.getElementById("record-edit-"+k);
fields.hidden=fields.disabled=k!==kind;
});
// An older time that is not HH:MM stays visible as text instead of being blanked.
form.elements.time.type=!values.time||/^([01]\d|2[0-3]):[0-5]\d$/.test(values.time)?"time":"text";
Object.keys(values).forEach(function(k){form.elements[k].value=values[k];});
document.getElementById("record-edit-title").textContent=title;
document.getElementById("record-edit-error").textContent="";
document.getElementById("record-edit").showModal();
}

function editEvent(id){
var ev=events.find(function(e){return e.id===id;});
if(ev)openRecordEdit("event",id,"Edit "+ev.course+" assessment",{title:ev.title,date:ev.date,time:ev.time||"",place:ev.place||""});
}

function editMark(id){
var mk=marks.find(function(m){return m.id===id;});
if(mk)openRecordEdit("mark",id,"Edit "+mk.course+" "+mk.title,{earned:mk.earned,total:mk.total});
}

// Returns the problem to show, or "" when saved.
function updateEvent(id,fields){
var ev=events.find(function(e){return e.id===id;});
if(!ev)return "This assessment is no longer in the planner.";
if(!validateDateStr(fields.date))return "Invalid date.";
if(!saveRecord("events",ev,fields))return "Could not save this date. Check storage or reload the page.";
renderEvents();
renderOverview();
setStatus("Assessment updated.");
return "";
}

function updateMark(id,earned,total){
var mk=marks.find(function(m){return m.id===id;});
if(!mk)return "This mark is no longer in the planner.";
var eN=parseFloat(earned),tN=parseFloat(total);
var problem=core.records(core.mark_problem,{earned:eN,total:tN});
if(problem)return problem;
if(!saveRecord("marks",mk,{earned:eN,total:tN}))return "Could not save this mark. Check storage or reload the page.";
renderMarks();
renderOverview();
updateMarkTotals();
setStatus("Mark updated.");
return "";
}

function initRecordEdit(){
var dialog=document.getElementById("record-edit");
document.getElementById("record-edit-close").addEventListener("click",function(){dialog.close();});
document.getElementById("record-edit-form").addEventListener("submit",function(event){
event.preventDefault();
var f=event.target.elements;
var problem=editingRecord.kind==="event"
?updateEvent(editingRecord.id,{title:f.title.value.trim(),date:f.date.value,time:f.time.value,place:f.place.value.trim()})
:updateMark(editingRecord.id,f.earned.value,f.total.value);
if(problem)document.getElementById("record-edit-error").textContent=problem;
else dialog.close();
});
}

function renderEvents(skipTracker){
var container=document.getElementById("event-list");
if(!container)return;
container.textContent="";
if(events.length===0){
container.appendChild(el("p",{className:"empty-msg",textContent:"No assessments yet."}));
if(!skipTracker)renderAssessmentTracker();
return;
}
var today=todayStr();
var sorted=events.slice().sort(function(a,b){return dateCompare(a.date,b.date);});
sorted.forEach(function(ev){
var info=el("div",{className:"info"});
var badgeClass="badge-"+ev.type;
var typeLabel={ct:"CT",lab:"Lab",assignment:"Assignment",exam:"Exam",other:"Other"}[ev.type]||ev.type;
info.appendChild(el("span",{className:"badge "+badgeClass,textContent:typeLabel}));
info.appendChild(document.createTextNode(ev.course+" — "+ev.title));
info.appendChild(document.createElement("br"));
var dateSpan=el("span");
dateSpan.textContent=ev.date+(ev.time?" "+ev.time:"")+(ev.place?" @ "+ev.place:"");
if(ev.date>today)dateSpan.classList.add("upcoming");
else if(ev.date<today)dateSpan.classList.add("overdue");
info.appendChild(dateSpan);
var actions=el("div",{className:"actions"});
var editBtn=el("button",{textContent:"Edit"});
editBtn.addEventListener("click",function(){editEvent(ev.id);});
var delBtn=el("button",{className:"del",textContent:"Remove"});
delBtn.addEventListener("click",function(){removeEvent(ev.id);});
actions.appendChild(editBtn);
actions.appendChild(delBtn);
container.appendChild(el("div",{className:"list-item","data-event":ev.id},[info,actions]));
});
if(!skipTracker)renderAssessmentTracker();
}

/* ── Marks ── */
function addMark(course,title,earned,total,date){
var earnedNum=parseFloat(earned);
var totalNum=parseFloat(total);
var problem=core.records(core.mark_problem,{earned:earnedNum,total:totalNum});
if(problem){setStatus(problem);return false;}
if(!validateDateStr(date)){setStatus("Invalid date. Use YYYY-MM-DD.");return false;}
var next=marks.concat({id:uid(),course:course,title:title,earned:earnedNum,total:totalNum,date:date});
if(!saveTogether({marks:next}))return false;
marks=next;
renderMarks();
renderOverview();
updateMarkTotals();
setStatus("Mark added.");
return true;
}

function removeMark(id){
if(!confirm("Remove this mark?"))return;
if(!saveRecord("marks",marks.find(function(m){return m.id===id;}),null))return;
renderMarks();
renderOverview();
updateMarkTotals();
setStatus("Mark removed.");
}

function renderMarks(skipTracker){
var container=document.getElementById("mark-list");
if(!container)return;
container.textContent="";
if(marks.length===0){
container.appendChild(el("p",{className:"empty-msg",textContent:"No marks recorded yet."}));
if(!skipTracker)renderAssessmentTracker();
return;
}
var sorted=marks.slice().sort(function(a,b){return dateCompare(b.date,a.date);});
sorted.forEach(function(mk){
var info=el("div",{className:"info"});
info.appendChild(el("strong",{textContent:mk.course+" — "+mk.title}));
info.appendChild(document.createElement("br"));
var pct=(mk.total>0)?((mk.earned/mk.total)*100).toFixed(1):"N/A";
info.appendChild(document.createTextNode(mk.date+" | "+mk.earned+"/"+mk.total+" ("+pct+"%)"));
var actions=el("div",{className:"actions"});
var editBtn=el("button",{textContent:"Edit"});
editBtn.addEventListener("click",function(){editMark(mk.id);});
var delBtn=el("button",{className:"del",textContent:"Remove"});
delBtn.addEventListener("click",function(){removeMark(mk.id);});
actions.appendChild(editBtn);
actions.appendChild(delBtn);
container.appendChild(el("div",{className:"list-item"},[info,actions]));
});
if(!skipTracker)renderAssessmentTracker();
}

/* ── Pre-Populated Course Assessment Tracker (CT 1-4, Lab Test 1-2, Assignments) ── */
var slotConfigs=new Map(); // the same few courses are asked about on every redraw
function courseSlotConfig(course){
var key=JSON.stringify([course.code,course.name,!!course.theory]);
if(!slotConfigs.has(key))slotConfigs.set(key,core.records(core.slot_config,{code:course.code,name:course.name,theory:!!course.theory}));
return Object.assign({},slotConfigs.get(key));
}

function getCourseRollupText(courseCode){
var total=core.records(core.mark_totals,marks.filter(function(m){return m.course===courseCode;}))[0];
return total?total.pill:"No marks yet";
}

// Puts one test, assignment or lab slot's row into a list. Null when the numbers are invalid.
function withSlot(list,args){
var edit=core.records(core.slot_change,{rows:list,args:Object.assign({id:uid(),today:todayStr()},args)});
if(!edit||edit.error){setStatus(edit?edit.error:"Could not read the saved records.");return null;}
if(edit.at===null)return edit.row?list.concat(edit.row):list.slice();
return edit.row?list.map(function(r,i){return i===edit.at?edit.row:r;}):list.filter(function(r,i){return i!==edit.at;});
}
function withSlotEvent(slotKey,courseCode,type,title,dateStr,timeStr,placeStr){
return withSlot(events,{list:"events",key:slotKey,course:courseCode,type:type,title:title,date:dateStr||"",time:timeStr,place:placeStr});
}

function syncSlotEvent(slotKey,courseCode,type,title,dateStr,timeStr,placeStr){
var next=withSlotEvent(slotKey,courseCode,type,title,dateStr,timeStr,placeStr);
if(!next||!saveTogether({events:next}))return false;
events=next;
renderEvents(true);
renderOverview();
return true;
}

// The marks list with this slot's mark set, or cleared when the score is blank. Null when the numbers are invalid.
function withSlotMark(slotKey,courseCode,title,earnedStr,totalStr,dateStr){
return withSlot(marks,{list:"marks",key:slotKey,course:courseCode,title:title,date:dateStr||"",
earned:String(earnedStr??"").trim(),total:String(totalStr??"").trim()});
}

function syncSlotMark(slotKey,courseCode,title,earnedStr,totalStr,dateStr){
var next=withSlotMark(slotKey,courseCode,title,earnedStr,totalStr,dateStr);
if(!next)return false;
if(!saveTogether({marks:next}))return false;
marks=next;
renderMarks(true);
updateMarkTotals();
renderOverview();
return true;
}

function withAssignment(target,fields){
return assignments.map(function(a){return a===target?Object.assign({},a,fields):a;});
}

// The score is kept on the assignment and in the marks list, so both change or neither does.
function assignmentPlan(target,args){
return core.records(core.assignment_change,{target:target,args:args,assignments:assignments});
}

function saveAssignmentMark(asgnId,earnedStr,totalStr){
var target=assignments.find(function(a){return a.id===asgnId;});
if(!target)return false;
var plan=assignmentPlan(target,{op:"score",earned:earnedStr,total:totalStr});
if(!plan)return false;
var nextMarks=withSlot(marks,plan.slot);
if(!nextMarks)return false;
var score=plan.patch;
if(!saveTogether({marks:nextMarks,assignments:withAssignment(target,score)}))return false;
Object.assign(target,score); // the open row keeps using this record
marks=nextMarks;
renderMarks(true);
updateMarkTotals();
renderOverview();
return true;
}

function saveAssignmentMeta(asgnId,titleText,dueDate){
var target=assignments.find(function(a){return a.id===asgnId;});
if(!target)return false;
var plan=assignmentPlan(target,{op:"meta",title:titleText,date:dueDate});
if(!plan)return false;
var meta=plan.patch;
var nextEvents=withSlot(events,plan.slot);
if(!nextEvents||!saveTogether({assignments:withAssignment(target,meta),events:nextEvents}))return false;
Object.assign(target,meta);
events=nextEvents;
renderEvents(true);
renderOverview();
return true;
}

function addCourseAssignment(courseCode,titleText,dueDate){
var plan=assignmentPlan({id:uid(),course:courseCode},{op:"add",title:titleText,date:dueDate});
if(!plan)return null;
var item=plan.patch;
var next={assignments:assignments.concat(item)};
if(plan.slot){
next.events=withSlot(events,plan.slot);
if(!next.events)return null;
}
if(!saveTogether(next))return null;
assignments=next.assignments;
if(next.events){
events=next.events;
renderEvents(true);
renderOverview();
}
renderAssessmentTracker();
setStatus("Added "+item.title+" for "+courseCode+".");
return item;
}

function removeCourseAssignment(asgnId){
var target=assignments.find(function(a){return a.id===asgnId;});
if(!target)return;
var next=core.records(core.assignment_change,{target:target,args:{op:"remove"},events:events,marks:marks});
if(!next)return;
next.assignments=assignments.filter(function(a){return a.id!==asgnId;});
if(!saveTogether(next))return;
assignments=next.assignments;events=next.events;marks=next.marks;
renderEvents(true);
renderMarks(true);
updateMarkTotals();
renderOverview();
renderAssessmentTracker();
setStatus("Assignment removed.");
}

/* What is due, then one row per course. Runs after every change, so it never rebuilds the inputs. */
var queueAll=false;
function openAssessment(ev){
var target;
if(ev.slotKey){
var card=Array.from(document.querySelectorAll(".course-assess-card")).find(function(c){return c.dataset.course===ev.course;});
if(!card)return;
card.open=true;
target=Array.from(card.querySelectorAll("[data-slot]")).find(function(r){return r.dataset.slot===ev.slotKey;});
}else{
document.getElementById("manual-assessments-wrap").open=true;
target=Array.from(document.querySelectorAll("#event-list [data-event]")).find(function(r){return r.dataset.event===ev.id;});
}
if(!target)return;
var past=ev.date<todayStr()&&ev.type!=="assignment";
(target.querySelector(past?".assess-marks-pair input":"input, button")||target).focus({preventScroll:true});
target.scrollIntoView({block:"center"});
}
function renderAssessHead(){
var fact=document.getElementById("assess-headline");
if(!fact)return;
var today=todayStr(),queue=tools.assessmentQueue(plannerSnapshot(),today);
var head=core.records(core.assessment_head,{today:today,queue:queue});
var lead=head.lead&&queue[head.lead.list][head.lead.at];
var when=document.getElementById("assess-when");
var list=document.getElementById("assess-queue");
var more=document.getElementById("assess-more");
when.textContent="";
list.textContent="";
fact.textContent=head.fact;
if(lead){
when.appendChild(el("span",{textContent:[tools.dateLabel(lead.date),lead.time,lead.place].filter(Boolean).join(", ")}));
var go=el("button",{type:"button",className:"marks-action",textContent:"Open "+lead.course});
go.addEventListener("click",function(){openAssessment(lead);});
when.appendChild(go);
}else{
when.appendChild(el("span",{textContent:"When a test is announced, open its course below and type the date."}));
}
var rows=head.rows;
rows.slice(0,queueAll?rows.length:5).forEach(function(row){
var ev=queue[row.list][row.at];
var btn=el("button",{type:"button",className:row.list==="late"?"is-late":""},[
el("span",{className:"queue-when",textContent:row.when}),
el("strong",{textContent:ev.course+" "+ev.title}),
el("span",{className:"queue-info",textContent:[tools.dateLabel(ev.date),ev.time,ev.place].filter(Boolean).join(", ")})]);
btn.addEventListener("click",function(){openAssessment(ev);});
list.appendChild(el("li",null,[btn]));
});
list.hidden=!rows.length;
more.hidden=rows.length<=5;
more.textContent=queueAll?"Show fewer":"Show all "+rows.length;
more.setAttribute("aria-expanded",String(queueAll));

document.querySelectorAll(".course-assess-card").forEach(function(card){
var code=card.dataset.course;
card.querySelector(".assess-rollup-pill").textContent=getCourseRollupText(code);
card.querySelectorAll("[data-pip]").forEach(function(pip){
var mk=marks.find(function(m){return m.slotKey===pip.dataset.pip;});
pip.classList.toggle("is-marked",!!mk);
pip.style.setProperty("--v",mk?mk.earned/mk.total:0);
});
var sum=window.Sessional&&window.Sessional.attendanceSummary(activeSemester,code);
var att=card.querySelector(".course-att");
att.textContent=sum&&sum.pct!==null?Math.round(sum.pct)+"% attended":"";
att.dataset.level=sum?sum.level:"none";
});
}

function renderAssessmentTracker(){
var grid=document.getElementById("course-tracker-grid");
if(!grid)return;
// Keep open rows open and the keyboard where it was across a rebuild.
var opened=Array.from(grid.querySelectorAll(".course-assess-card[open]"),function(c){return c.dataset.course;});
var FOCUSABLE="summary,button,input,select";
var from=grid.contains(document.activeElement)&&document.activeElement.closest(".course-assess-card");
var back=from?{course:from.dataset.course,at:Array.from(from.querySelectorAll(FOCUSABLE)).indexOf(document.activeElement)}:null;
grid.textContent="";
var courses=getActiveCourses();

courses.forEach(function(course){
var cfg=courseSlotConfig(course);
var card=el("details",{className:"card course-assess-card"});
card.setAttribute("data-course",course.code);
card.open=opened.indexOf(course.code)>=0;
// The Dashboard and search focus the row itself to show a course.
card.addEventListener("focus",function(){card.open=true;});

// Header
var head=el("summary",{className:"course-assess-head"});
var titleWrap=el("div");
titleWrap.appendChild(el("div",{className:"course-assess-title",textContent:course.code}));
titleWrap.appendChild(el("div",{className:"course-assess-sub",textContent:course.name}));

var badges=el("div",{className:"course-assess-badges"});
// One bar per test, filled to its score.
var pips=el("span",{className:"course-pips"+(cfg.labCount?" is-lab":""),title:cfg.ctCount?cfg.ctCount+" class tests":cfg.labCount?cfg.labCount+" lab tests":""});
for(var p=1;p<=cfg.ctCount+cfg.labCount;p++)pips.appendChild(el("i",{"data-pip":course.code+(cfg.ctCount?"::ct::":"::lab::")+p}));
badges.appendChild(pips);
badges.appendChild(el("span",{className:"course-att"}));
var rollupPill=el("span",{className:"assess-rollup-pill",textContent:getCourseRollupText(course.code)});
badges.appendChild(rollupPill);
head.appendChild(titleWrap);
head.appendChild(badges);
card.appendChild(head);
var body=el("div",{className:"course-assess-body"});
var tests=el("div",{className:"assess-tests"});
body.appendChild(tests);
card.appendChild(body);

// Helper to build pre-populated CT / Lab Test rows
function buildSlotRow(slotType,indexNum,labelText){
var sk=course.code+"::"+slotType+"::"+indexNum;
var ev=events.find(function(e){return e.slotKey===sk;})||{};
var mk=marks.find(function(m){return m.slotKey===sk;})||{};

var row=el("div",{className:"assess-slot-row","data-slot":sk});
row.appendChild(el("span",{className:"assess-slot-label",textContent:labelText}));

var inpDate=document.createElement("input");
inpDate.type="date";
inpDate.value=ev.date||"";
inpDate.title=labelText+" date";

var inpTime=document.createElement("input");
inpTime.type="time";
inpTime.value=ev.time||"";
inpTime.title=labelText+" time";

var inpPlace=document.createElement("input");
inpPlace.type="text";
inpPlace.placeholder="Room";
inpPlace.setAttribute("aria-label",labelText+" room");
inpPlace.value=ev.place||"";

var marksPair=el("div",{className:"assess-marks-pair"});
var inpEarned=document.createElement("input");
inpEarned.type="number";
inpEarned.step="any";
inpEarned.min="0";
inpEarned.placeholder="Score";
inpEarned.setAttribute("aria-label",labelText+" score");
inpEarned.value=(mk.earned!==undefined)?String(mk.earned):"";

var inpTotal=document.createElement("input");
inpTotal.type="number";
inpTotal.step="any";
inpTotal.min="0.01";
inpTotal.placeholder="20";
inpTotal.setAttribute("aria-label",labelText+" out of");
inpTotal.value=(mk.total!==undefined)?String(mk.total):"";

marksPair.appendChild(inpEarned);
marksPair.appendChild(el("span",{textContent:"/"}));
marksPair.appendChild(inpTotal);

function onScheduleChange(){
if(!syncSlotEvent(sk,course.code,slotType,labelText,inpDate.value,inpTime.value,inpPlace.value))return;
if(inpDate.value&&inpEarned.value!==""){
syncSlotMark(sk,course.code,labelText,inpEarned.value,inpTotal.value,inpDate.value);
}
}
function onMarkChange(){
if(inpEarned.value!==""&&inpTotal.value===""){inpTotal.value="20";}
if(syncSlotMark(sk,course.code,labelText,inpEarned.value,inpTotal.value,inpDate.value)){
rollupPill.textContent=getCourseRollupText(course.code);
setStatus(inpEarned.value!==""?(course.code+" "+labelText+" mark saved."):(course.code+" "+labelText+" mark cleared."));
}
}

inpDate.addEventListener("change",onScheduleChange);
inpTime.addEventListener("change",onScheduleChange);
inpPlace.addEventListener("change",onScheduleChange);
inpEarned.addEventListener("change",onMarkChange);
inpTotal.addEventListener("change",onMarkChange);

row.appendChild(inpDate);
row.appendChild(inpTime);
row.appendChild(inpPlace);
row.appendChild(marksPair);
return row;
}

for(var i=1;i<=cfg.ctCount;i++){
tests.appendChild(buildSlotRow("ct",i,"CT "+i));
}
for(var j=1;j<=cfg.labCount;j++){
tests.appendChild(buildSlotRow("lab",j,"Lab Test "+j));
}
if(cfg.ctCount===0&&cfg.labCount===0){
tests.appendChild(el("div",{className:"scan-hint",textContent:cfg.isHum?"No lab tests required for Humanities sessional. Track assignments below.":"No CTs or lab tests configured; track assignments below."}));
}

if(cfg.ctCount){
var plan=el("button",{type:"button",className:"assess-plan",textContent:"Best CTs and target"});
plan.addEventListener("click",function(){
var select=document.getElementById("grade-course"),panel=document.getElementById("grade-panel");
select.value=course.code;
select.dispatchEvent(new Event("change"));
panel.open=true;
panel.scrollIntoView({block:"start"});
select.focus({preventScroll:true});
});
tests.appendChild(plan);
}

// Assignments section (available on every course)
var asgnWrap=el("div",{className:"assess-asgn-wrap"});
asgnWrap.appendChild(el("div",{className:"assess-asgn-heading",textContent:"Assignments"}));

var courseAsgns=assignments.filter(function(a){return a.course===course.code;});
courseAsgns.forEach(function(a){
var sk=course.code+"::asgn::"+a.id;
var aRow=el("div",{className:"assess-asgn-row"+(a.done?" is-done":""),"data-slot":sk});

var chkDone=document.createElement("input");
chkDone.type="checkbox";
chkDone.checked=!!a.done;
chkDone.title="Mark completed";

var inpTitle=document.createElement("input");
inpTitle.type="text";
inpTitle.value=a.title;
inpTitle.setAttribute("aria-label","Assignment title");

var inpDue=document.createElement("input");
inpDue.type="date";
inpDue.value=a.date||"";
inpDue.title=a.title+" due date";

var mPair=el("div",{className:"assess-marks-pair"});
var inpAE=document.createElement("input");
inpAE.type="number";inpAE.step="any";inpAE.min="0";inpAE.placeholder="Score";
inpAE.setAttribute("aria-label",a.title+" score");
inpAE.value=a.earned!==""&&a.earned!==undefined?String(a.earned):"";
var inpAT=document.createElement("input");
inpAT.type="number";inpAT.step="any";inpAT.min="0.01";inpAT.placeholder="10";
inpAT.setAttribute("aria-label",a.title+" out of");
inpAT.value=a.total!==""&&a.total!==undefined?String(a.total):"";
mPair.appendChild(inpAE);
mPair.appendChild(el("span",{textContent:"/"}));
mPair.appendChild(inpAT);

var delBtn=el("button",{type:"button",className:"assess-asgn-del",textContent:"×"});
delBtn.title="Remove assignment";

chkDone.addEventListener("change",function(){
if(!saveTogether({assignments:withAssignment(a,{done:chkDone.checked})})){
chkDone.checked=!!a.done;
return;
}
a.done=chkDone.checked;
aRow.classList.toggle("is-done",a.done);
renderOverview();
});
function saveAsgnMeta(){
saveAssignmentMeta(a.id,inpTitle.value,inpDue.value);
}
function saveAsgnMark(){
if(saveAssignmentMark(a.id,inpAE.value,inpAT.value)){
inpAT.value=a.total;
rollupPill.textContent=getCourseRollupText(course.code);
}
}
inpTitle.addEventListener("change",saveAsgnMeta);
inpDue.addEventListener("change",saveAsgnMeta);
inpAE.addEventListener("change",saveAsgnMark);
inpAT.addEventListener("change",saveAsgnMark);
delBtn.addEventListener("click",function(){removeCourseAssignment(a.id);});

aRow.appendChild(chkDone);
aRow.appendChild(inpTitle);
aRow.appendChild(inpDue);
aRow.appendChild(mPair);
aRow.appendChild(delBtn);
asgnWrap.appendChild(aRow);
});

var addRow=el("div",{className:"assess-asgn-add"});
var newTitle=document.createElement("input");
newTitle.type="text";
newTitle.placeholder="Assignment "+(courseAsgns.length+1)+" title (optional)";
var newDue=document.createElement("input");
newDue.type="date";
newDue.title="Assignment due date";
var addBtn=el("button",{type:"button",textContent:"+ Assignment"});
addBtn.addEventListener("click",function(){
addCourseAssignment(course.code,newTitle.value,newDue.value);
});
newTitle.addEventListener("keydown",function(ev){
if(ev.key==="Enter"){ev.preventDefault();addCourseAssignment(course.code,newTitle.value,newDue.value);}
});
addRow.appendChild(newTitle);
addRow.appendChild(newDue);
addRow.appendChild(addBtn);
asgnWrap.appendChild(addRow);

body.appendChild(asgnWrap);
if(window.Sessional)window.Sessional.renderCourse(body,sessionalHooks(course,cfg,rollupPill));
grid.appendChild(card);
if(back&&back.course===course.code){
var spots=card.querySelectorAll(FOCUSABLE);
(spots[Math.min(back.at,spots.length-1)]||head).focus({preventScroll:true});
}
});
renderAssessHead();
}

// Sessional (lab work + attendance) section hooks; lab work dates/marks become slot events/marks.
function sessionalHooks(course,cfg,rollupPill){
var isThesis=/\bThesis\b/i.test(course.name);
return{
sem:activeSemester,
course:course,
sessional:!isThesis&&cfg.ctCount===0,
today:todayStr(),
syncEvent:syncSlotEvent,
syncMark:function(slotKey,courseCode,title,earnedStr,totalStr,dateStr){
var ok=syncSlotMark(slotKey,courseCode,title,earnedStr,totalStr,dateStr);
if(ok&&rollupPill)rollupPill.textContent=getCourseRollupText(course.code);
return ok;
},
refresh:renderAssessmentTracker,
setStatus:setStatus
};
}

function updateMarkTotals(){
var container=document.getElementById("mark-totals");
if(!container)return;
container.textContent="";
core.records(core.mark_totals,marks).forEach(function(t){
container.appendChild(el("div",{textContent:t.course+": "+t.sum.replace("/"," / ")+" ("+t.percent+"%)"}));
});
}

/* ── Overview ── */
function renderOverview(){
document.dispatchEvent(new CustomEvent("planner:assistant-data",{detail:{snapshot:plannerSnapshot,apply:applyAssistantEdits}}));
if(!document.getElementById("ov-counts"))return;
var snapshot=plannerSnapshot();
tools.renderToday(snapshot);
tools.renderGrades(snapshot);
if(renderedGradeSemester!==activeSemester){
tools.fillGradeInputs(snapshot);
renderedGradeSemester=activeSemester;
}
tools.checkReminders(snapshot);
renderAssessHead();

// CT rollup
var ctUl=document.getElementById("ov-ct-rollup");
if(!ctUl)return;
ctUl.textContent="";
window.PlannerDashboard?.showBox("marks",marks.length);
core.records(core.mark_totals,marks).forEach(function(t){
ctUl.appendChild(el("li",{textContent:t.course+": "+t.count+" marks, "+t.sum+" ("+t.percent+"%)"}));
});
if(window.TUITIONS&&window.TUITIONS.renderOverview){window.TUITIONS.renderOverview();}
}

/* ── Export / Import ── */
function saveOpenWork(){
var unsaved=[];
document.dispatchEvent(new CustomEvent("planner:save-work",{detail:{unsaved:unsaved}}));
return unsaved.join(", ");
}

function workWarning(message){
setStatus(message);
// BSDStore repeats its error after this handler. Keep the names of the missing items visible.
var error=storageFailure;
setTimeout(function(){
var status=document.getElementById("status");
if(status&&status.textContent===error)setStatus(message);
},0);
}

function exportData(){
var unsaved=saveOpenWork();
var semesters={};
SEM_ORDER.forEach(function(id){
var keys=semKeys(id);
semesters[id]={
routine:load(keys.routine),
events:load(keys.events),
marks:load(keys.marks),
assignments:load(keys.assignments)
};
});

var data={
version:STORAGE_VERSION,
exported:new Date().toISOString(),
activeSemester:activeSemester,
routine:routine,
events:events,
marks:marks,
planner:tools.getBackup(),
sessional:window.Sessional?window.Sessional.getBackup():undefined,
cgpa:window.CGPA?window.CGPA.getBackup():undefined,
study:window.Study?window.Study.getBackup():undefined,
learn:window.LearnStore?window.LearnStore.getBackup():undefined,
examPrep:window.ExamPrep?window.ExamPrep.getBackup():undefined,
notebooks:window.Notebooks?window.Notebooks.getBackup():undefined,
projects:keptRecord("bsd_projects_v1").stored(),
careerResearch:keptRecord("bsd_career_research_v1").stored(),
revisionCards:window.RevisionCards?window.RevisionCards.getBackup():undefined,
ctArchive:window.CtArchive?window.CtArchive.getBackup():undefined,
laboratory:window.Laboratory?window.Laboratory.getBackup():undefined,
termCalendar:window.TermCalendar?window.TermCalendar.getBackup():undefined,
"planner:circuit-lab":window.CircuitLab?window.CircuitLab.getBackup():undefined,
"planner:numlab":window.ProgrammingLabs?.numeric.getBackup(),
"planner:cpp-lab":window.ProgrammingLabs?.cpp.getBackup(),
semesters:semesters,
tuitions:(window.TUITIONS&&window.TUITIONS.getAll)?window.TUITIONS.getAll():load("bsd_tuitions_v1")
};
var json=JSON.stringify(data,null,2);
var blob=new Blob([json],{type:"application/json"});
var url=URL.createObjectURL(blob);
var a=document.createElement("a");
a.href=url;
a.download="bsd-export-"+todayStr()+".json";
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);
try{localStorage.setItem("planner:exported-at",String(Date.now()));}catch(e){} // for the backup reminder (keep-data.js)
if(unsaved)workWarning("Data exported. Missing from this file: "+unsaved+".");
else setStatus("Data exported.");
}

// A failed import must not leave old and new data mixed. On the website the import is synchronous, so a
// storage error it causes is reported before it ends. On Windows it counts only once the file is saved.
var storageFailure="";
document.addEventListener("planner:storage-error",function(e){storageFailure=e.detail;});
function importUndone(reason,reload,lost){
alert("The import failed, so your planner was put back as it was."+(lost?" A change made to the imported data while it was saving could not be kept.":"")+(reload?"":" Close and reopen the app to continue.")+"\n\n"+(storageFailure||reason));
if(reload)location.reload();
}
function undoImport(before,reason){
BSDStore.replaceSnapshot(before,new Set()).then(function(){importUndone(reason,true);},
function(err){setStatus("The import failed and your planner could not be put back: "+err.message);});
}

// The Projects and Career and Research pages are gone; backups still carry what was saved in them, unchanged.
function keptRecord(key){
function stored(){
try{var value=JSON.parse(BSDStore.getItem(key));return isPlainObject(value)?value:undefined;}catch(e){return undefined;}
}
return{stored:stored,getBackup:function(){return stored()||{};},
restoreBackup:function(raw){BSDStore.setItem(key,JSON.stringify(raw));}};
}

// Backup sections that belong to other scripts. A field missing from the file keeps its current value.
var BACKUP_SECTIONS=[
["planner",function(){return tools;}],
["sessional",function(){return window.Sessional;}],
["cgpa",function(){return window.CGPA;}],
["study",function(){return window.Study;}],
// Study tutor: lessons, knowledge map, flashcards (FSRS), tutor settings and prompts.
// Provider API keys are never in a backup: they live outside planner data (learn-keys.bin / IndexedDB).
["learn",function(){return window.LearnStore;}],
["examPrep",function(){return window.ExamPrep;}],
["notebooks",function(){return window.Notebooks;}],
["projects",function(){return keptRecord("bsd_projects_v1");}],
["careerResearch",function(){return keptRecord("bsd_career_research_v1");}],
["revisionCards",function(){return window.RevisionCards;}],
["ctArchive",function(){return window.CtArchive;}],
["laboratory",function(){return window.Laboratory;}],
["termCalendar",function(){return window.TermCalendar;}]
];
function isPlainObject(x){return !!x&&typeof x==="object"&&!Array.isArray(x);}
// Throws when a section is damaged; restoring it would drop the records already here.
function shapeOf(value){return Array.isArray(value)?"list":isPlainObject(value)?"record":value===undefined?"":"other";}
// What the other pages' sections look like; the check needs no more of them than that.
function sectionShapes(data){
return BACKUP_SECTIONS.filter(function(entry){return data[entry[0]]!==undefined&&entry[1]();}).map(function(entry){
var given=data[entry[0]],current=entry[1]().getBackup();
return{name:entry[0],given:shapeOf(given),fields:Object.keys(current).map(function(field){
return{name:field,current:shapeOf(current[field]),given:isPlainObject(given)?shapeOf(given[field]):""};
})};
});
}
function restoreSections(data){
BACKUP_SECTIONS.forEach(function(entry){
var name=entry[0],owner=entry[1]();
if(data[name]===undefined||!owner)return;
if(owner.restoreBackup(Object.assign({},owner.getBackup(),data[name]))===false)throw new Error("The "+name+" section could not be restored.");
});
}

function importData(file){
var reader=new FileReader();
reader.onload=function(e){
var before=null,holding=false;
try{
var data=JSON.parse(e.target.result);
// Checks the file and fixes assignments that disagree with their linked marks and dates.
// A list may be left out (what is stored stays), but one that is present must be valid.
var plan=isPlainObject(data)?data:{},stored={};
(isPlainObject(plan.semesters)?SEM_ORDER.filter(function(id){return plan.semesters[id]!==undefined;}):["L2T2"]).forEach(function(id){
var keys=semKeys(id);
stored[id]={};
Object.keys(keys).forEach(function(field){stored[id][field]=load(keys[field]);});
});
var checked=core.records(core.check_backup,{seed:uid(),stored:stored,data:isPlainObject(data)?{
version:data.version,semesters:data.semesters,routine:data.routine,events:data.events,marks:data.marks,assignments:data.assignments,
sections:sectionShapes(data),tuitions:data.tuitions}:null});
if(!checked||checked.error){setStatus(checked?checked.error:"Could not read this file.");return;}
Object.keys(checked.semesters).forEach(function(id){
var record=data.semesters!==undefined?data.semesters[id]:data;
Object.keys(semKeys(id)).forEach(function(field){if(checked.semesters[id][field])record[field]=checked.semesters[id][field];});
});

if(data["planner:circuit-lab"]!==undefined&&window.CircuitLab){window.CircuitLab.validateBackup(data["planner:circuit-lab"]);}
if(data["planner:numlab"]!==undefined&&window.ProgrammingLabs){window.ProgrammingLabs.numeric.validateBackup(data["planner:numlab"]);}
if(data["planner:cpp-lab"]!==undefined&&window.ProgrammingLabs){window.ProgrammingLabs.cpp.validateBackup(data["planner:cpp-lab"]);}
var note=checked.note;
if(!confirm("This will replace your current data with what is in the file. Anything the file leaves out stays as it is."+checked.ask+" Continue?"))return;
// Typed work not yet stored must be in the copy a failed import goes back to.
var unsaved=saveOpenWork();
if(unsaved){workWarning("Save or close "+unsaved+" before you import.");return;}
storageFailure="";
if(BSDStore.status().fileMode){BSDStore.begin();holding=true;}
else{
var current=BSDStore.snapshot();
if(BSDStore.status().problem)throw new Error("Reload this page before importing.");
before=current;
}

// Lists the file leaves out are not touched.
function saveFields(id,record){
var keys=semKeys(id);
Object.keys(keys).forEach(function(field){if(record[field]!==undefined)BSDStore.setItem(keys[field],JSON.stringify(record[field]));});
}
if(data.semesters!==undefined){
// Import all semesters
Object.keys(data.semesters).forEach(function(id){saveFields(id,data.semesters[id]);});
// Import active semester if specified
if(SEM_ORDER.indexOf(data.activeSemester)!==-1)activeSemester=data.activeSemester;
}else{
// Legacy import into L2T2
activeSemester="L2T2";
saveFields("L2T2",data);
}
BSDStore.setItem("bsd_active_sem_v1",activeSemester);
// Load active semester data into state
var keys=semKeys(activeSemester);
routine=load(keys.routine);
events=load(keys.events);
marks=load(keys.marks);
assignments=load(keys.assignments);

restoreSections(data);
if(data.planner!==undefined)renderedGradeSemester=undefined;
if(data["planner:circuit-lab"]!==undefined&&window.CircuitLab){window.CircuitLab.restoreBackup(data["planner:circuit-lab"],true);}
if(data["planner:numlab"]!==undefined&&window.ProgrammingLabs){window.ProgrammingLabs.numeric.restoreBackup(data["planner:numlab"],true);}
if(data["planner:cpp-lab"]!==undefined&&window.ProgrammingLabs){window.ProgrammingLabs.cpp.restoreBackup(data["planner:cpp-lab"],true);}
if(Array.isArray(data.tuitions)){
if(window.TUITIONS&&window.TUITIONS.setAll){window.TUITIONS.setAll(data.tuitions);}
else{BSDStore.setItem("bsd_tuitions_v1",JSON.stringify(data.tuitions));}
}
if(storageFailure)throw new Error(storageFailure);
if(holding){
holding=false;
setStatus("Saving the imported data...");
document.body.inert=true; // no edits until it is known which planner stays
BSDStore.commit().finally(function(){document.body.inert=false;})
.then(function(){importDone(note);},function(err){importUndone(err.message,err.reload,err.lost);})
.catch(function(err){setStatus("Import error: "+err.message);});
}else{
before=null; // everything is stored; a drawing error below must not undo it
importDone(note);
}
}catch(err){
if(holding)importUndone(err.message,BSDStore.rollback());
else if(before)undoImport(before,err.message);
else setStatus("Import error: "+err.message);
}
};
reader.onerror=function(){setStatus("File read error.");};
reader.readAsText(file);
}

// Runs only once every imported record is stored.
function importDone(note){
if(window.CGPA)window.CGPA.render();
if(window.Study)window.Study.render();
populateSemesterSelect();
populateCourseSelects();
updateHeaderSubtitle();
renderRoutine();
renderAssessmentTracker();
renderEvents(true);
renderMarks(true);
updateMarkTotals();
renderOverview();
// Once everything is restored, so every view (Study, lessons, knowledge map) redraws from it.
document.dispatchEvent(new Event("planner:backup-restored",{bubbles:true}));
setStatus("Data imported successfully."+note);
}

/* ── Form Handlers ── */
function initForms(){
var routineForm=document.getElementById("routine-form");
if(routineForm){
routineForm.addEventListener("submit",function(e){
e.preventDefault();
var f=e.target;
var date=f.elements.date.value;
if(!tools.validDate(date))return;
var entry=core.ask("planner_form","extra",{id:uid(),fields:{course:f.elements.course.value,date:date,
start:f.elements.start.value,end:f.elements.end.value,place:f.elements.place.value}});
if(!entry||entry.problem){
document.getElementById("routine-add-error").textContent=entry?.problem||"Could not read this class.";
return;
}
var previousWeek=viewingWeek;
viewingWeek=tools.weekStart(date);
if(addRoutineEntry(entry)){
f.reset();
document.getElementById("routine-add").close();
}else{
viewingWeek=previousWeek;
}
});
}

var queueMore=document.getElementById("assess-more");
if(queueMore)queueMore.addEventListener("click",function(){queueAll=!queueAll;renderAssessHead();});

var eventForm=document.getElementById("event-form");
if(eventForm){
eventForm.addEventListener("submit",function(e){
e.preventDefault();
var f=e.target;
if(addEvent(f.elements.course.value,f.elements.type.value,f.elements.title.value,f.elements.date.value,f.elements.time.value,f.elements.place.value))f.reset();
});
}

var markForm=document.getElementById("mark-form");
if(markForm){
markForm.addEventListener("submit",function(e){
e.preventDefault();
var f=e.target;
if(addMark(f.elements.course.value,f.elements.title.value,f.elements.earned.value,f.elements.total.value,f.elements.date.value))f.reset();
updateMarkTotals();
});
}

var exportBtn=document.getElementById("export-btn");
if(exportBtn)exportBtn.addEventListener("click",exportData);

var importFile=document.getElementById("import-file");
var importBtn=document.getElementById("import-btn");
if(importBtn&&importFile){
importBtn.addEventListener("click",function(){importFile.click();});
importFile.addEventListener("change",function(){
if(importFile.files.length>0){
importData(importFile.files[0]);
importFile.value="";
}
});
}
}

/* ── Init ── */
function init(){
// Retire the cached feed from the planner store and any stale browser mirror.
["bsd_section_v1","bsd_announcements_v1","bsd_member_v1"].forEach(function(key){
try{BSDStore.removeItem(key);localStorage.removeItem(key);}catch(e){}
});
try{sessionStorage.removeItem("ann_cr_code");}catch(e){}

// Load active semester from storage
try{
var saved=BSDStore.getItem("bsd_active_sem_v1");
if(saved&&SEMESTERS[saved])activeSemester=saved;
}catch(e){}

// Load data for active semester
var keys=semKeys(activeSemester);
routine=load(keys.routine);
events=load(keys.events);
marks=load(keys.marks);
assignments=load(keys.assignments);

populateSemesterSelect();
populateCourseSelects();
initNav();
initForms();
initRoutineChanges();
initRecordEdit();
tools.init(plannerSnapshot);
renderRoutine();
renderAssessmentTracker();
renderEvents(true);
renderMarks(true);
updateMarkTotals();
renderOverview();
setStatus(BSDStore.notice()||"Ready");
}

if(document.readyState==="loading"){
document.addEventListener("DOMContentLoaded",init);
}else{
init();
}

/* ── Routine Scan Hook ── */
window.__BSD_ROUTINE_HOOK__={
getActiveCourses:getActiveCourses,
getActiveSemester:function(){return activeSemester;},
switchSemester:switchSemester,
getSemesterLabel:function(id){return SEMESTERS[id]?SEMESTERS[id].label:id;},
importBatch:importRoutineEntriesBatch,
setStatus:setStatus
};

/* ── Test Seams (expose for testing) ── */
// Read-only catalog for other scripts (cgpa.js).
window.BUET_CATALOG={SEMESTERS:SEMESTERS,SEM_ORDER:SEM_ORDER,semKeys:semKeys,active:function(){return activeSemester;}};
window.PlannerNav=Object.freeze({
open:openView,
// Opens the page and moves focus to its heading.
go:function(view){
openView(view);
var heading=document.querySelector("#view-"+view+" h2");
if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
},
parentOf:function(view){return navViewFor(view);},
active:activeViewId
});
window.__BSD_TEST__={
removeCourseAssignment:removeCourseAssignment,
addCourseAssignment:addCourseAssignment,
saveAssignmentMeta:saveAssignmentMeta,
saveAssignmentMark:saveAssignmentMark,
exportData:exportData,
importData:importData,
getState:function(){return{routine:routine,events:events,marks:marks,assignments:assignments};},
courseSlotConfig:courseSlotConfig,
sessionalHooks:sessionalHooks,
SEMESTERS:SEMESTERS
};

})();
