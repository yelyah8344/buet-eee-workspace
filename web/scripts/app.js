(function(){
"use strict";

/* ── 8-Semester Course Catalog ── */
var SEMESTERS=window.PlannerBlood.ask("screen_tool", "fixed", { name: "semesters" });

var SEM_ORDER=["L1T1","L1T2","L2T1","L2T2","L3T1","L3T2","L4T1","L4T2"];

var core=window.PlannerBlood;
var view=window.PlannerView;
function appAsk(part,data){return view.ask("app",Object.assign({part:part},data));}
function appMsg(key,data){return appAsk("message",Object.assign({key:key},data));}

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
throw new Error(appMsg("assistantSaveError"));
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
if(semester!==activeSemester)throw new Error(appMsg("semesterChanged"));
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
if(activeSemester!==semester)throw new Error(appMsg("undoSemester"));
if(writes.some(function(entry){return BSDStore.getItem(entry.key)!==entry.after;})){
throw new Error(appMsg("undoChanged"));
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
var options=appAsk("courseOptions",{courses:getActiveCourses()});
var mainSelects=document.querySelectorAll("select[name=course]");
mainSelects.forEach(function(sel){
view.replace(sel,options,function(){});
});
}

/* ── Populate Semester Select ── */
function populateSemesterSelect(){
var sel=document.getElementById("semester-select");
if(!sel)return;
var data=appAsk("semesterOptions",{
active:activeSemester,
semesters:SEM_ORDER.map(function(id){return{id:id,label:SEMESTERS[id].label,title:SEMESTERS[id].title};})
});
view.replace(sel,data.options,function(){});
sel.value=data.value;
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
if(sem)sub.textContent=appMsg("header",{name:sem.label});
}

/* ── Switch Semester ── */
function switchSemester(semId){
if(!SEMESTERS[semId])return;
activeSemester=semId;
setTimeout(checkRoutineSwitch,300);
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
setStatus(appMsg("switched",{name:SEMESTERS[semId].label}));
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
if(view==="routine")selectRoutineTab("week");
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
if(entry.extra){
if(!saveRoutine(routine.concat(entry),[]))return false;
}else{
var batch=core.records(core.routine_batch,{routine:routine,replace:false,ids:[uid()],items:[entry]});
if(!batch||!batch.added){
document.getElementById("routine-add-error").textContent=appMsg(batch?"duplicateClass":"routineReadError");
return false;
}
if(!saveRoutine(batch.next,batch.removed))return false;
}
renderRoutine();
renderOverview();
setStatus(appMsg("classAdded"));
return true;
}

function saveRoutine(next,removed,revisedChanges){
var planner=tools.getBackup(),lists={routine:next};
var changes=revisedChanges||tools.discardOccurrences(activeSemester,removed,planner.changes);
if(!changes)return false;
if(revisedChanges||changes.length!==planner.changes.length)lists.planner=Object.assign({},planner,{changes:changes});
if(!saveTogether(lists))return false;
routine=next;
if(lists.planner)tools.adoptAssistantChanges(changes);
return true;
}

function importRoutineEntriesBatch(items,replaceExisting){
if(!Array.isArray(items))return 0;
var batch=core.records(core.routine_batch,{routine:routine,replace:!!replaceExisting,ids:items.map(uid),
items:items.map(function(item){return{course:item.course,day:parseInt(item.day,10),start:item.start,end:item.end,place:item.place||"",teacher:item.teacher||"",weeks:item.weeks||0};})});
if(!batch)return null;
var next=batch.next,removed=batch.removed,added=batch.added;
if(!saveRoutine(next,removed))return null;
renderRoutine();
renderOverview();
setStatus(appMsg("importedRoutine",{count:added}));
return added;
}

function showClassPanel(entry,button){
var panel=document.getElementById("routine-panel");
var base=routine.find(function(item){return item.id===entry.id;});
if(!base)return;
var state=appAsk("occurrenceDialog",{entry:entry,base:base,routine:routine});
document.getElementById("routine-panel-title").textContent=state.title;
document.getElementById("routine-panel-detail").textContent=state.detail;
view.draw(document.getElementById("routine-actions"),state.actions,function(action){
panel.hidePopover();
var op=action[0];
if(op==="move"||op==="series")return editRoutineOccurrence(entry,op);
if(op==="delete"){
if(!confirm(appMsg("confirmRemoveRoutine",{course:entry.course})))return;
if(!saveRoutine(routine.filter(function(row){return !state.ids.includes(row.id);}),state.ids))return;
setStatus(appMsg("routineRemoved"));
}else{
var fields=op==="restore"?null:core.ask("planner_form","cancel",{});
if(!tools.saveOccurrence(activeSemester,base.id,entry.originalDate,fields))return;
setStatus(appMsg(op==="cancel"?"occurrenceCancelled":"timetableUpdated"));
}
document.dispatchEvent(new Event("planner:routine-changed"));
});
var rect=button.getBoundingClientRect();
panel.showPopover({source:button});
panel.style.left=Math.max(8,Math.min(rect.left,innerWidth-panel.offsetWidth-8))+"px";
panel.style.top=Math.max(8,rect.bottom+panel.offsetHeight+12<=innerHeight?rect.bottom+4:rect.top-panel.offsetHeight-4)+"px";
button.classList.add("is-open");
panel.onbeforetoggle=function(event){
if(event.newState==="closed"){
button.classList.remove("is-open");
if(panel.contains(document.activeElement))button.focus({preventScroll:true});
}
};
panel.querySelector("button").focus({preventScroll:true});
}

function editRoutineOccurrence(entry, operation){
editingOccurrence=entry;
var dialog=document.getElementById("routine-occurrence");
var form=document.getElementById("routine-occurrence-form");
var base=routine.find(function(item){return item.id===entry.id;});
var state=appAsk("occurrenceDialog",{base:base,entry:entry,operation:operation});
form.elements.operation.value=operation;
document.getElementById("routine-move-date").hidden=state.hideDate;
form.elements.date.disabled=state.hideDate;
form.elements.date.value=entry.date;
var source=state.hideDate?base:entry;
["start","end","place","teacher"].forEach(function(key){form.elements[key].value=source[key]||"";});
document.getElementById("routine-dialog-title").textContent=state.title;
document.getElementById("routine-dialog-detail").textContent=state.detail;
document.getElementById("routine-dialog-error").textContent="";
dialog.showModal();
}

function initRoutineChanges(){
var dialog=document.getElementById("routine-occurrence");
var form=document.getElementById("routine-occurrence-form");
document.getElementById("routine-dialog-close").addEventListener("click",function(){dialog.close();});
var tabs=document.querySelectorAll("[data-routine-tab]");
tabs.forEach(function(tab){
tab.addEventListener("click",function(){selectRoutineTab(tab.dataset.routineTab);});
tab.addEventListener("keydown",function(event){
var index={Home:0,End:1,ArrowLeft:tab===tabs[0]?1:0,ArrowRight:tab===tabs[0]?1:0}[event.key];
if(index===undefined)return;
event.preventDefault();
tabs[index].focus();
tabs[index].click();
});
});
/* Dashboard week: keep the day names in place while the hours scroll sideways. */
document.addEventListener("scroll",function(e){if(e.target.classList&&e.target.classList.contains("week-board-scene"))e.target.style.setProperty("--sx",e.target.scrollLeft+"px");},true);

/* Grid (default) or List view; the choice is kept on this device. */
function setRoutineView(mode){
document.getElementById("routine-week-pane").classList.toggle("routine-list",mode==="list");
document.querySelectorAll("[data-routine-view]").forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.routineView===mode));});
try{localStorage.setItem("planner:routine-view",mode);}catch(e){}
}
document.querySelectorAll("[data-routine-view]").forEach(function(b){b.addEventListener("click",function(){setRoutineView(b.dataset.routineView);});});
setRoutineView((function(){try{return localStorage.getItem("planner:routine-view");}catch(e){return null;}})()==="list"?"list":"grid");
var picture=document.getElementById("routine-picture");
picture.addEventListener("click",function(){
var card=document.getElementById("routine-scan-card");
card.hidden=!card.hidden;
picture.setAttribute("aria-expanded",String(!card.hidden));
if(!card.hidden)document.getElementById("scan-choose-btn").focus();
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
document.getElementById("routine-form").addEventListener("change",function(event){
if(event.target.name==="frequency")syncFrequency(this);
});
document.getElementById("routine-add-close").addEventListener("click",function(){
document.getElementById("routine-add").close();
});
form.addEventListener("submit",function(event){
event.preventDefault();
var operation=form.elements.operation.value;
var base=routine.find(function(item){return item.id===editingOccurrence.id;});
if(!base)return;
var fields={date:form.elements.date.value,start:form.elements.start.value,
end:form.elements.end.value,place:form.elements.place.value.trim(),teacher:form.elements.teacher.value.trim()};
var changes=core.ask("planner_form",operation,{fields:fields});
if(!changes||changes.problem){
document.getElementById("routine-dialog-error").textContent=changes?.problem||appMsg("routineReadError");
return;
}
if(operation==="series"){
var revised=core.ask("planner_form","future",{fields:changes,sem:activeSemester,base:base,
cut:editingOccurrence.originalDate,id:uid(),routine:routine,changes:tools.getBackup().changes});
if(!revised){document.getElementById("routine-dialog-error").textContent=appMsg("futureError");return;}
if(!saveRoutine(revised.routine,[],revised.changes))return;
}else if(!tools.saveOccurrence(activeSemester,base.id,editingOccurrence.originalDate,changes))return;
dialog.close();
document.dispatchEvent(new Event("planner:routine-changed"));
setStatus(appMsg("timetableUpdated"));
});
document.addEventListener("planner:routine-changed",function(){
renderRoutine();
renderOverview();
});
}

function syncFrequency(form){
var once=form.elements.frequency.value==="extra";
form.elements.day.disabled=form.elements.day.parentElement.hidden=once;
form.elements.date.disabled=form.elements.date.parentElement.hidden=!once;
}

function openAddClass(date,hour){
var start=viewingWeek||tools.weekStart(todayStr());
var form=document.getElementById("routine-form");
var state=appAsk("addClassDialog",{date:date||"",start:start,thisWeek:tools.weekStart(todayStr()),today:todayStr(),hour:hour===undefined?null:hour});
form.elements.frequency.value="weekly";
form.elements.day.value=state.day;
syncFrequency(form);
form.elements.date.value=state.date;
form.elements.start.value=state.start;
form.elements.end.value=state.end;
document.getElementById("routine-add-error").textContent=state.error;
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

var today=todayStr();
var start=viewingWeek||tools.weekStart(today);
var end=tools.shiftDate(start,6);
var days=Array.from({length:7},function(_,i){return tools.shiftDate(start,i);});
var entries=days.flatMap(function(date){return tools.occurrenceList(routine,activeSemester,date);});
var clock=new Date();
var next=start===tools.weekStart(today)&&tools.classNow(entries,today,String(clock.getHours()).padStart(2,"0")+":"+String(clock.getMinutes()).padStart(2,"0"));
var span=core.records(core.routine_span,entries);
var drawn=appAsk("routineGrid",{
start:start,end:end,today:today,days:days,entries:entries,span:span,
hasRoutine:routine.length>0,
courses:getActiveCourses(),
weekNote:window.TermCalendar?.weekNote(activeSemester,start)||"",
nextIndex:next?entries.indexOf(next.entry):null
});
view.draw(document.getElementById("routine-week"),drawn.week,function(){});
tools.renderChanges(plannerSnapshot(),start);
gridContainer.classList.remove("is-turning");
window.RoutinePicker?.sync(activeSemester,drawn.dailyMain);
document.getElementById("routine-fact").textContent=routineHeadline(entries,start,next);
document.getElementById("routine-scan-card").hidden=!drawn.dailyMain;
document.getElementById("routine-picture").hidden=drawn.dailyMain;
document.getElementById("routine-picture").setAttribute("aria-expanded",String(drawn.dailyMain));
view.replace(gridContainer,drawn.grid,function(action,event){
if(action[0]==="add")openAddClass(action[1],action[2]===""?undefined:Number(action[2]));
else if(action[0]==="edit")showClassPanel(entries[Number(action[1])],event.target.closest("button"));
});
}

function selectRoutineTab(name){
document.querySelectorAll("[data-routine-tab]").forEach(function(tab){
var active=tab.dataset.routineTab===name;
tab.setAttribute("aria-selected",String(active));
tab.tabIndex=active?0:-1;
document.getElementById(tab.getAttribute("aria-controls")).hidden=!active;
});
renderRoutine();
}

function renderRoutine(){
if(document.getElementById("routine-dates-tab")?.getAttribute("aria-selected")==="true"){
document.getElementById("routine-fact").textContent=window.TermCalendar.render(activeSemester,SEMESTERS[activeSemester].label,todayStr());
}else renderRoutineGrid();
}

/* ── Events / Assessments ── */
function addEvent(course,type,title,date,time,place){
if(!validateDateStr(date)){setStatus(appMsg("invalidDate"));return false;}
var next=events.concat({id:uid(),course:course,type:type,title:title,date:date,time:time||"",place:place||""});
if(!saveTogether({events:next}))return false;
events=next;
renderEvents();
renderOverview();
setStatus(appMsg("eventAdded"));
return true;
}

function removeEvent(id){
if(!confirm(appMsg("confirmRemoveEvent")))return;
if(!saveRecord("events",events.find(function(e){return e.id===id;}),null))return;
renderEvents();
renderOverview();
setStatus(appMsg("eventRemoved"));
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
var state=appAsk("recordEdit",{kind:kind,title:title,time:values.time||""});
var evFields=document.getElementById("record-edit-event");
var mkFields=document.getElementById("record-edit-mark");
evFields.hidden=evFields.disabled=state.hideEvent;
mkFields.hidden=mkFields.disabled=state.hideMark;
// An older time that is not HH:MM stays visible as text instead of being blanked.
form.elements.time.type=state.timeType;
Object.keys(values).forEach(function(k){form.elements[k].value=values[k];});
document.getElementById("record-edit-title").textContent=state.title;
document.getElementById("record-edit-error").textContent=state.error;
document.getElementById("record-edit").showModal();
}

function editEvent(id){
var ev=events.find(function(e){return e.id===id;});
if(ev)openRecordEdit("event",id,appMsg("editEventTitle",{course:ev.course}),{title:ev.title,date:ev.date,time:ev.time||"",place:ev.place||""});
}

function editMark(id){
var mk=marks.find(function(m){return m.id===id;});
if(mk)openRecordEdit("mark",id,appMsg("editMarkTitle",{course:mk.course,name:mk.title}),{earned:mk.earned,total:mk.total});
}

// Returns the problem to show, or "" when saved.
function updateEvent(id,fields){
var ev=events.find(function(e){return e.id===id;});
if(!ev)return appMsg("eventMissing");
if(!validateDateStr(fields.date))return appMsg("invalidDateShort");
if(!saveRecord("events",ev,fields))return appMsg("eventSaveError");
renderEvents();
renderOverview();
setStatus(appMsg("eventUpdated"));
return "";
}

function updateMark(id,earned,total){
var mk=marks.find(function(m){return m.id===id;});
if(!mk)return appMsg("markMissing");
var eN=parseFloat(earned),tN=parseFloat(total);
var problem=core.records(core.mark_problem,{earned:eN,total:tN});
if(problem)return problem;
if(!saveRecord("marks",mk,{earned:eN,total:tN}))return appMsg("markSaveError");
renderMarks();
renderOverview();
updateMarkTotals();
setStatus(appMsg("markUpdated"));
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
var nodes=appAsk("events",{events:events,today:todayStr()});
view.draw(container,nodes,function(action){
if(action[0]==="edit")editEvent(action[1]);
else if(action[0]==="remove")removeEvent(action[1]);
});
if(!skipTracker)renderAssessmentTracker();
}

/* ── Marks ── */
function addMark(course,title,earned,total,date){
var earnedNum=parseFloat(earned);
var totalNum=parseFloat(total);
var problem=core.records(core.mark_problem,{earned:earnedNum,total:totalNum});
if(problem){setStatus(problem);return false;}
if(!validateDateStr(date)){setStatus(appMsg("invalidDate"));return false;}
var next=marks.concat({id:uid(),course:course,title:title,earned:earnedNum,total:totalNum,date:date});
if(!saveTogether({marks:next}))return false;
marks=next;
renderMarks();
renderOverview();
updateMarkTotals();
setStatus(appMsg("markAdded"));
return true;
}

function removeMark(id){
if(!confirm(appMsg("confirmRemoveMark")))return;
if(!saveRecord("marks",marks.find(function(m){return m.id===id;}),null))return;
renderMarks();
renderOverview();
updateMarkTotals();
setStatus(appMsg("markRemoved"));
}

function renderMarks(skipTracker){
var container=document.getElementById("mark-list");
if(!container)return;
var nodes=appAsk("marks",{marks:marks});
view.draw(container,nodes,function(action){
if(action[0]==="edit")editMark(action[1]);
else if(action[0]==="remove")removeMark(action[1]);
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
if(!edit||edit.error){setStatus(edit?edit.error:appMsg("slotReadError"));return null;}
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
setStatus(appMsg("asgnAdded",{name:item.title,course:courseCode}));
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
setStatus(appMsg("asgnRemoved"));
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
var rows=head.rows.map(function(row){return{list:row.list,when:row.when,ev:queue[row.list][row.at]};});
var cardNodes=Array.from(document.querySelectorAll(".course-assess-card"));
var cardInputs=cardNodes.map(function(card){
var code=card.dataset.course;
var sum=window.Sessional&&window.Sessional.attendanceSummary(activeSemester,code);
return{code:code,pill:getCourseRollupText(code),pct:sum&&sum.pct!==null?sum.pct:null,level:sum?sum.level:"none",
pipKeys:Array.from(card.querySelectorAll("[data-pip]"),function(pip){return pip.dataset.pip;})};
});
var drawn=appAsk("assessHead",{head:head,lead:lead||null,rows:rows,queueAll:queueAll,marks:marks,cards:cardInputs});
fact.textContent=drawn.fact;
view.draw(document.getElementById("assess-when"),drawn.when,function(){if(lead)openAssessment(lead);});
var list=document.getElementById("assess-queue");
view.draw(list,drawn.queue,function(action){
if(action[0]==="row")openAssessment(rows[Number(action[1])].ev);
});
list.hidden=drawn.hideQueue;
var more=document.getElementById("assess-more");
more.hidden=drawn.hideMore;
more.textContent=drawn.moreText;
more.setAttribute("aria-expanded",drawn.moreExpanded);
cardNodes.forEach(function(card,i){
var info=drawn.cards[i];
card.querySelector(".assess-rollup-pill").textContent=info.pill;
card.querySelectorAll("[data-pip]").forEach(function(pip,j){
pip.classList.toggle("is-marked",info.pips[j].marked);
pip.style.setProperty("--v",info.pips[j].v);
});
var att=card.querySelector(".course-att");
att.textContent=info.att;
att.dataset.level=info.level;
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
var courses=getActiveCourses().map(function(course){
var cfg=courseSlotConfig(course);
return{code:course.code,name:course.name,cfg:cfg,pill:getCourseRollupText(course.code),open:opened.indexOf(course.code)>=0,raw:course};
});
var cards=appAsk("assessTracker",{courses:courses,events:events,marks:marks,assignments:assignments});
view.replace(grid,cards,function(action,ev){
var op=action[0],code=action[1];
var target=ev.target;
var card=target.closest(".course-assess-card");
var rollupPill=card&&card.querySelector(".assess-rollup-pill");
if(op==="plan"){
var select=document.getElementById("grade-course"),panel=document.getElementById("grade-panel");
select.value=code;
select.dispatchEvent(new Event("change"));
panel.open=true;
panel.scrollIntoView({block:"start"});
select.focus({preventScroll:true});
return;
}
if(op==="slotEvent"||op==="slotMark"){
var row=target.closest(".assess-slot-row");
var inputs=row.querySelectorAll("input");
var inpDate=inputs[0],inpTime=inputs[1],inpPlace=inputs[2],inpEarned=inputs[3],inpTotal=inputs[4];
if(op==="slotEvent"){
if(!syncSlotEvent(action[2],code,action[3],action[4],inpDate.value,inpTime.value,inpPlace.value))return;
if(inpDate.value&&inpEarned.value!=="")syncSlotMark(action[2],code,action[4],inpEarned.value,inpTotal.value,inpDate.value);
}else{
if(inpEarned.value!==""&&inpTotal.value==="")inpTotal.value="20";
if(syncSlotMark(action[2],code,action[3],inpEarned.value,inpTotal.value,inpDate.value)){
if(rollupPill)rollupPill.textContent=getCourseRollupText(code);
setStatus(appMsg(inpEarned.value!==""?"slotMarkSaved":"slotMarkCleared",{course:code,name:action[3]}));
}
}
return;
}
if(op==="asgnAdd"||(op==="asgnKey"&&ev.key==="Enter")){
if(op==="asgnKey")ev.preventDefault();
var addRow=target.closest(".assess-asgn-add");
var addInputs=addRow.querySelectorAll("input");
addCourseAssignment(code,addInputs[0].value,addInputs[1].value);
return;
}
var a=assignments.find(function(item){return item.id===action[2];});
if(!a)return;
if(op==="asgnDel"){removeCourseAssignment(a.id);return;}
var aRow=target.closest(".assess-asgn-row");
var aInputs=aRow.querySelectorAll("input");
if(op==="asgnDone"){
if(!saveTogether({assignments:withAssignment(a,{done:aInputs[0].checked})})){aInputs[0].checked=!!a.done;return;}
a.done=aInputs[0].checked;
aRow.classList.toggle("is-done",a.done);
renderOverview();
}else if(op==="asgnMeta"){
saveAssignmentMeta(a.id,aInputs[1].value,aInputs[2].value);
}else if(op==="asgnMark"){
if(saveAssignmentMark(a.id,aInputs[3].value,aInputs[4].value)){
aInputs[4].value=a.total;
if(rollupPill)rollupPill.textContent=getCourseRollupText(code);
}
}
});
courses.forEach(function(info,i){
var card=grid.children[i];
if(!card)return;
// The Dashboard and search focus the row itself to show a course.
card.addEventListener("focus",function(){card.open=true;});
var body=card.querySelector(".course-assess-body");
var rollupPill=card.querySelector(".assess-rollup-pill");
if(window.Sessional&&body)window.Sessional.renderCourse(body,sessionalHooks(info.raw,info.cfg,rollupPill));
if(back&&back.course===info.code){
var spots=card.querySelectorAll(FOCUSABLE);
(spots[Math.min(back.at,spots.length-1)]||card.querySelector("summary")).focus({preventScroll:true});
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
var nodes=appAsk("markTotals",{totals:core.records(core.mark_totals,marks)});
view.draw(container,nodes,function(){});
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
window.PlannerDashboard?.showBox("marks",marks.length);
var nodes=appAsk("overviewRollup",{totals:core.records(core.mark_totals,marks)});
view.draw(ctUl,nodes,function(){});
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
if(unsaved)workWarning(appMsg("exportedMissing",{name:unsaved}));
else setStatus(appMsg("exported"));
}

// A failed import must not leave old and new data mixed. On the website the import is synchronous, so a
// storage error it causes is reported before it ends. On Windows it counts only once the file is saved.
var storageFailure="";
document.addEventListener("planner:storage-error",function(e){storageFailure=e.detail;});
function importUndone(reason,reload,lost){
alert(appMsg("importFailed",{lost:!!lost,reload:!!reload,name:storageFailure||reason}));
if(reload)location.reload();
}
function undoImport(before,reason){
BSDStore.replaceSnapshot(before,new Set()).then(function(){importUndone(reason,true);},
function(err){setStatus(appMsg("importUndoError",{name:err.message}));});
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
if(owner.restoreBackup(Object.assign({},owner.getBackup(),data[name]))===false)throw new Error(appMsg("importSectionError",{name:name}));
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
if(!checked||checked.error){setStatus(checked?checked.error:appMsg("importReadError"));return;}
Object.keys(checked.semesters).forEach(function(id){
var record=data.semesters!==undefined?data.semesters[id]:data;
Object.keys(semKeys(id)).forEach(function(field){if(checked.semesters[id][field])record[field]=checked.semesters[id][field];});
});

if(data["planner:circuit-lab"]!==undefined&&window.CircuitLab){window.CircuitLab.validateBackup(data["planner:circuit-lab"]);}
if(data["planner:numlab"]!==undefined&&window.ProgrammingLabs){window.ProgrammingLabs.numeric.validateBackup(data["planner:numlab"]);}
if(data["planner:cpp-lab"]!==undefined&&window.ProgrammingLabs){window.ProgrammingLabs.cpp.validateBackup(data["planner:cpp-lab"]);}
var note=checked.note;
if(!confirm(appMsg("importConfirm",{name:checked.ask})))return;
// Typed work not yet stored must be in the copy a failed import goes back to.
var unsaved=saveOpenWork();
if(unsaved){workWarning(appMsg("importUnsaved",{name:unsaved}));return;}
storageFailure="";
if(BSDStore.status().fileMode){BSDStore.begin();holding=true;}
else{
var current=BSDStore.snapshot();
if(BSDStore.status().problem)throw new Error(appMsg("importReload"));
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
setStatus(appMsg("importSaving"));
document.body.inert=true; // no edits until it is known which planner stays
BSDStore.commit().finally(function(){document.body.inert=false;})
.then(function(){importDone(note);},function(err){importUndone(err.message,err.reload,err.lost);})
.catch(function(err){setStatus(appMsg("importError",{name:err.message}));});
}else{
before=null; // everything is stored; a drawing error below must not undo it
importDone(note);
}
}catch(err){
if(holding)importUndone(err.message,BSDStore.rollback());
else if(before)undoImport(before,err.message);
else setStatus(appMsg("importError",{name:err.message}));
}
};
reader.onerror=function(){setStatus(appMsg("importReadFileError"));};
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
setStatus(appMsg("importSuccess",{name:note}));
}

/* ── Form Handlers ── */
function initForms(){
var routineForm=document.getElementById("routine-form");
if(routineForm){
routineForm.addEventListener("submit",function(e){
e.preventDefault();
var f=e.target;
var date=f.elements.date.value;
var frequency=f.elements.frequency.value;
if(frequency==="extra"&&!tools.validDate(date))return;
var entry=core.ask("planner_form",frequency,{id:frequency==="extra"?uid():undefined,fields:{course:f.elements.course.value,date:date,day:Number(f.elements.day.value),
start:f.elements.start.value,end:f.elements.end.value,place:f.elements.place.value.trim(),teacher:f.elements.teacher.value.trim()}});
if(!entry||entry.problem){
document.getElementById("routine-add-error").textContent=entry?.problem||appMsg("routineReadError");
return;
}
var previousWeek=viewingWeek;
if(entry.extra)viewingWeek=tools.weekStart(date);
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

/* ── Routine switch to the built-in subsections (device-only once-per-term record) ── */
var ROUTINE_SWITCH_KEY="bsd_routine_switch_v1_";
var SWAP_KEY="bsd_routine_swap_v1_";
function swapAnswered(semId){try{return !!BSDStore.getItem(SWAP_KEY+semId);}catch(e){return false;}}
function askEeeSwap(semId,section,options,rows){
var box=document.createElement("div");
box.id="routine-switch-notice";
box.className="routine-switch-notice";
box.setAttribute("role","dialog");
box.setAttribute("aria-label","EEE 208 was swapped between "+section+"1 and "+section+"2");
var title=document.createElement("p");
title.textContent="EEE 208 was swapped between "+section+"1 and "+section+"2. Which one are you in?";
box.appendChild(title);
options.forEach(function(candidate){
var b=document.createElement("button");
b.type="button";
b.className="planner-button";
b.textContent="Section "+candidate.section+", subsection "+candidate.group;
b.onclick=function(){
box.remove();
if(applyRoutineSwitch(semId,candidate,rows)){try{BSDStore.setItem(SWAP_KEY+semId,JSON.stringify({label:candidate.label}));}catch(e){}}
};
box.appendChild(b);
});
var old=document.getElementById("routine-switch-notice");
if(old)old.remove();
document.body.appendChild(box);
}
function routineSwitchState(semId){
try{var s=BSDStore.getItem(ROUTINE_SWITCH_KEY+semId);return s?JSON.parse(s):null;}catch(e){return null;}
}
function saveRoutineSwitchState(semId,state){
try{BSDStore.setItem(ROUTINE_SWITCH_KEY+semId,JSON.stringify(state));}catch(e){}
}
function routineNotice(text,buttons){
var old=document.getElementById("routine-switch-notice");
if(old)old.remove();
var box=document.createElement("div");
box.id="routine-switch-notice";
box.className="routine-switch-notice";
box.setAttribute("role","status");
var line=document.createElement("p");
line.textContent=text;
box.appendChild(line);
buttons.forEach(function(item){
var b=document.createElement("button");
b.type="button";
b.className="planner-button";
b.textContent=item.label;
b.onclick=function(){box.remove();item.run();};
box.appendChild(b);
});
document.body.appendChild(box);
}
function applyRoutineSwitch(semId,candidate,rows){
var res=window.RoutineSwitch.apply(rows,candidate,semId);
var kept=res.next.map(function(row){return row.id;});
var removed=rows.filter(function(row){return !row.date&&kept.indexOf(row.id)<0;}).map(function(row){return row.id;});
if(!saveRoutine(res.next,removed))return false;
saveRoutineSwitchState(semId,{status:"switched",backup:res.backup,label:candidate.label});
renderRoutine();
routineNotice("Your routine was updated to Section "+candidate.section+", subsection "+candidate.group+".",[
{label:"Undo",run:function(){undoRoutineSwitch(semId);}},
{label:"OK",run:function(){}}
]);
return true;
}
function undoRoutineSwitch(semId){
var state=routineSwitchState(semId);
if(!state||state.status!=="switched")return;
var current=load(semKeys(semId).routine);
var oldWeekly=window.RoutineSwitch.undo(state.backup).filter(function(row){return !row.date;});
var dated=current.filter(function(row){return row.date;});
var keptIds=oldWeekly.map(function(row){return row.id;});
var removed=current.filter(function(row){return !row.date&&keptIds.indexOf(row.id)<0;}).map(function(row){return row.id;});
if(!saveRoutine(oldWeekly.concat(dated),removed))return;
saveRoutineSwitchState(semId,{status:"undone"});
try{BSDStore.removeItem(SWAP_KEY+semId);}catch(e){}
renderRoutine();
setStatus("Routine switch undone.");
}
function askRoutineSubsection(semId,options,rows){
var box=document.createElement("div");
box.id="routine-switch-notice";
box.className="routine-switch-notice";
box.setAttribute("role","dialog");
box.setAttribute("aria-label","Which subsection are you in?");
var title=document.createElement("p");
title.textContent="Which subsection are you in?";
box.appendChild(title);
options.forEach(function(candidate){
var b=document.createElement("button");
b.type="button";
b.className="planner-button";
b.textContent="Section "+candidate.section+", subsection "+candidate.group;
b.onclick=function(){box.remove();applyRoutineSwitch(semId,candidate,rows);};
box.appendChild(b);
});
var keep=document.createElement("button");
keep.type="button";
keep.className="planner-button";
keep.textContent="Keep my routine";
keep.onclick=function(){box.remove();saveRoutineSwitchState(semId,{status:"kept"});};
box.appendChild(keep);
var old=document.getElementById("routine-switch-notice");
if(old)old.remove();
document.body.appendChild(box);
}
function checkRoutineSwitch(){
if(!window.RoutineSwitch)return;
var semId=activeSemester;
var rows=load(semKeys(semId).routine);
fetch("assets/jul-2026.json").then(function(r){return r.json();}).then(function(data){
if(semId!==activeSemester)return;
var swap=window.RoutineSwitch.decideSwap(rows,data,semId);
if(swap){if(!swapAnswered(semId))askEeeSwap(semId,swap.section,swap.options,rows);return;}
if(routineSwitchState(semId))return;
var d=window.RoutineSwitch.decide(rows,data,semId);
if(d.action==="switch")applyRoutineSwitch(semId,d.candidate,rows);
else if(d.action==="ask")askRoutineSubsection(semId,d.options,rows);
}).catch(function(e){console.error("Routine switch failed",e);});
}
window.addEventListener("load",function(){setTimeout(checkRoutineSwitch,300);});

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
setStatus(BSDStore.notice()||appMsg("ready"));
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
showClassPanel:showClassPanel,
termDates:function(){
window.PlannerNav.go("routine");
document.getElementById("routine-dates-tab").click();
},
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
