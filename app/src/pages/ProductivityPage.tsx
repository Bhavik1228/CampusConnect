import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { CalendarDays, CheckCircle2, CircleDollarSign, Clock3, Goal, Plus, Target, UsersRound } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, ErrorState, LoadingState, SuccessMessage } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';

type Tab = 'academic'|'goals'|'personal'|'deadlines'|'tasks'|'budget';
type GoalRow = { id:string; goal_scope:'school'|'personal'; category:string; title:string; description:string; department_id:string|null; owner_profile_id:string|null; target_date:string|null; status:string; progress:number };
type DeadlineRow = { id:string; title:string; description:string; deadline_type:string; due_at:string; responsibility_profile_id:string|null; status:string; reminder_days:number };
type TaskRow = { id:string; title:string; description:string; department_id:string|null; assigned_to:string|null; status:string; priority:string; due_at:string|null; created_by:string; created_at:string };
type CommentRow = { id:string; task_id:string; comment_text:string; created_by:string; created_at:string };
type PlanRow = { id:string; item_type:string; title:string; description:string; academic_year_id:string|null; term_id:string|null; starts_on:string|null; ends_on:string|null; status:string; progress:number; responsible_profile_id:string|null; calendar_date_id:string|null; exam_id:string|null; lesson_plan_id:string|null };
type BudgetLine = { id:string; academic_year_id:string|null; department_id:string|null; category:string; title:string; planned_amount:number; currency_code:string; status:string };
type BudgetActual = { id:string; budget_line_id:string; actual_amount:number; actual_on:string; accounting_reference:string; notes:string; verified_by:string|null };
type Year = { id:string; name:string; is_current:boolean };
type Term = { id:string; name:string; academic_year_id:string };
type Department = { id:string; name:string };
type Member = { profile_id:string; role:string; profile:{full_name:string|null,email:string|null}|null };
type CalendarDate = { id:string; title:string; event_date:string };
type Exam = { id:string; title:string; exam_at:string };
type LessonPlan = { id:string; title:string };

const tabItems:{id:Tab;label:string;icon:typeof Target}[]=[
  {id:'academic',label:'Academic planner',icon:CalendarDays},{id:'goals',label:'School goals',icon:Goal},{id:'personal',label:'Personal goals',icon:Target},{id:'deadlines',label:'Deadline tracker',icon:Clock3},{id:'tasks',label:'Staff task board',icon:UsersRound},{id:'budget',label:'Budget planner',icon:CircleDollarSign}
];
const goalCategories=['institutional','department','academic','operational','financial','professional_development','staff_development','personal_task','other'];

export function ProductivityPage(){
  const {activeMembership,user}=useAuth(); const schoolId=activeMembership?.school_id; const role=activeMembership?.role;
  const location=useLocation(); const queryTab=new URLSearchParams(location.search).get('tab') as Tab|null;
  const [tab,setTab]=useState<Tab>(queryTab&&tabItems.some(x=>x.id===queryTab)?queryTab:'academic');
  const [plans,setPlans]=useState<PlanRow[]>([]); const [goals,setGoals]=useState<GoalRow[]>([]);
  const [deadlines,setDeadlines]=useState<DeadlineRow[]>([]); const [tasks,setTasks]=useState<TaskRow[]>([]);
  const [comments,setComments]=useState<CommentRow[]>([]); const [budget,setBudget]=useState<BudgetLine[]>([]);
  const [actuals,setActuals]=useState<BudgetActual[]>([]); const [years,setYears]=useState<Year[]>([]);
  const [terms,setTerms]=useState<Term[]>([]); const [departments,setDepartments]=useState<Department[]>([]);
  const [members,setMembers]=useState<Member[]>([]);
  const [calendarDates,setCalendarDates]=useState<CalendarDate[]>([]);
  const [exams,setExams]=useState<Exam[]>([]);
  const [lessonPlans,setLessonPlans]=useState<LessonPlan[]>([]);
  const [loading,setLoading]=useState(true); const [saving,setSaving]=useState(false);
  const [error,setError]=useState(''); const [success,setSuccess]=useState('');
  const [selectedTaskId,setSelectedTaskId]=useState(''); const [comment,setComment]=useState('');
  const [planTitle,setPlanTitle]=useState(''); const [planType,setPlanType]=useState('annual_plan');
  const [planYear,setPlanYear]=useState(''); const [planTerm,setPlanTerm]=useState('');
  const [planStart,setPlanStart]=useState(''); const [planEnd,setPlanEnd]=useState('');
  const [planCalendar,setPlanCalendar]=useState(''); const [planExam,setPlanExam]=useState('');
  const [planLesson,setPlanLesson]=useState('');
  const [goalTitle,setGoalTitle]=useState(''); const [goalCategory,setGoalCategory]=useState('institutional');
  const [goalDepartment,setGoalDepartment]=useState('');
  const [goalTarget,setGoalTarget]=useState(''); const [goalProgress,setGoalProgress]=useState(0);
  const [deadlineTitle,setDeadlineTitle]=useState(''); const [deadlineAt,setDeadlineAt]=useState('');
  const [deadlineResponsibility,setDeadlineResponsibility]=useState(''); const [deadlineType,setDeadlineType]=useState('manual');
  const [taskTitle,setTaskTitle]=useState(''); const [taskDepartment,setTaskDepartment]=useState('');
  const [taskAssignee,setTaskAssignee]=useState(''); const [taskDue,setTaskDue]=useState('');
  const [budgetTitle,setBudgetTitle]=useState(''); const [budgetCategory,setBudgetCategory]=useState('Operations');
  const [budgetAmount,setBudgetAmount]=useState(''); const [budgetYear,setBudgetYear]=useState('');
  const [budgetDepartment,setBudgetDepartment]=useState(''); const [actualLine,setActualLine]=useState('');
  const [actualAmount,setActualAmount]=useState(''); const [actualReference,setActualReference]=useState('');
  const [actualOn,setActualOn]=useState('');
  const canManageAcademic=role==='school_admin'||role==='academic_coordinator';
  const canFinance=role==='school_admin'||role==='finance_manager'||role==='accountant'||role==='bursar';
  const load=useCallback(async()=>{
    if(!schoolId)return; setLoading(true);setError('');
    try{
      const c=requireSupabase();
      const [p,g,d,t,co,b,a,y,tm,de,m,cd,e,l]=await Promise.all([
        c.from('productivity_academic_plan_items').select('*').eq('school_id',schoolId).order('starts_on',{ascending:true}),
        c.from('productivity_goals').select('*').eq('school_id',schoolId).order('updated_at',{ascending:false}),
        c.from('productivity_deadlines').select('*').eq('school_id',schoolId).order('due_at'),
        c.from('productivity_staff_tasks').select('*').eq('school_id',schoolId).order('updated_at',{ascending:false}),
        c.from('productivity_staff_task_comments').select('*').eq('school_id',schoolId).order('created_at'),
        c.from('productivity_budget_lines').select('*').eq('school_id',schoolId).order('created_at',{ascending:false}),
        c.from('productivity_budget_actuals').select('*').eq('school_id',schoolId).order('actual_on',{ascending:false}),
        c.from('academic_years').select('id,name,is_current').eq('school_id',schoolId).order('start_date',{ascending:false}),
        c.from('terms').select('id,name,academic_year_id').eq('school_id',schoolId).order('start_date'),
        c.from('school_departments').select('id,name').eq('school_id',schoolId).order('name'),
        c.from('school_memberships').select('profile_id,role,profile:profiles(full_name,email)').eq('school_id',schoolId).order('created_at'),
        c.from('academic_calendar_dates').select('id,title,event_date').eq('school_id',schoolId).order('event_date'),
        c.from('exams').select('id,title,exam_at').eq('school_id',schoolId).order('exam_at'),
        c.from('curriculum_lesson_plans').select('id,title').eq('school_id',schoolId).order('updated_at',{ascending:false})
      ]);
      for(const r of [p,g,d,t,co,b,a,y,tm,de,m,cd,e,l])if(r.error)throw r.error;
      setPlans((p.data??[])as PlanRow[]);setGoals((g.data??[])as GoalRow[]);
      setDeadlines((d.data??[])as DeadlineRow[]);setTasks((t.data??[])as TaskRow[]);
      setComments((co.data??[])as CommentRow[]);setBudget((b.data??[])as BudgetLine[]);
      setActuals((a.data??[])as BudgetActual[]);setYears((y.data??[])as Year[]);
      setTerms((tm.data??[])as Term[]);setDepartments((de.data??[])as Department[]);
      setMembers((m.data??[])as unknown as Member[]);
      setCalendarDates((cd.data??[])as CalendarDate[]);setExams((e.data??[])as Exam[]);
      setLessonPlans((l.data??[])as LessonPlan[]);
      const current=(y.data as Year[]|null)?.find(x=>x.is_current)?.id??(y.data as Year[]|null)?.[0]?.id??'';
      setPlanYear(x=>x||current);setBudgetYear(x=>x||current);
      if(schoolId)await c.rpc('refresh_productivity_deadline_reminders',{target_school:schoolId});
    }catch(e){setError(e instanceof Error?e.message:'Could not load productivity data.');}finally{setLoading(false);}
  },[schoolId]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{if(queryTab&&tabItems.some(x=>x.id===queryTab))setTab(queryTab);},[queryTab]);
  useEffect(()=>{setGoalCategory(tab==='personal'?'professional_development':'institutional');},[tab]);
  const visibleGoals=useMemo(()=>goals.filter(x=>tab==='goals'?x.goal_scope==='school':x.goal_scope==='personal'&&x.owner_profile_id===user?.id),[goals,tab,user?.id]);
  const selectedTask=tasks.find(x=>x.id===selectedTaskId)??tasks[0];
  const taskComments=comments.filter(x=>x.task_id===selectedTask?.id);
  async function save(event:FormEvent,table:string,payload:Record<string,unknown>,message:string){
    event.preventDefault();if(!schoolId)return;setSaving(true);setError('');setSuccess('');
    try{const {error:e}=await requireSupabase().from(table).insert({school_id:schoolId,...payload});if(e)throw e;setSuccess(message);await load();}
    catch(e){setError(e instanceof Error?e.message:'Could not save.');}finally{setSaving(false);}
  }
  async function createPlan(e:FormEvent){await save(e,'productivity_academic_plan_items',{item_type:planType,title:planTitle.trim(),academic_year_id:planYear||null,term_id:planTerm||null,starts_on:planStart||null,ends_on:planEnd||null,calendar_date_id:planCalendar||null,exam_id:planExam||null,lesson_plan_id:planLesson||null,created_by:user?.id,updated_by:user?.id},'Academic plan item created.');setPlanTitle('');}
  async function createGoal(e:FormEvent){const scope=tab==='goals'?'school':'personal';await save(e,'productivity_goals',{goal_scope:scope,category:goalCategory,title:goalTitle.trim(),department_id:goalDepartment||null,owner_profile_id:scope==='personal'?user?.id:null,target_date:goalTarget||null,progress:goalProgress,created_by:user?.id,updated_by:user?.id},'Goal created.');setGoalTitle('');}
  async function createDeadline(e:FormEvent){await save(e,'productivity_deadlines',{title:deadlineTitle.trim(),deadline_type:deadlineType,due_at:new Date(deadlineAt).toISOString(),responsibility_profile_id:deadlineResponsibility||null,created_by:user?.id,updated_by:user?.id},'Deadline created.');setDeadlineTitle('');}
  async function createTask(e:FormEvent){await save(e,'productivity_staff_tasks',{title:taskTitle.trim(),department_id:taskDepartment||null,assigned_to:taskAssignee||null,due_at:taskDue?new Date(taskDue).toISOString():null,created_by:user?.id,updated_by:user?.id},'Task created.');setTaskTitle('');}
  async function createBudget(e:FormEvent){await save(e,'productivity_budget_lines',{academic_year_id:budgetYear||null,department_id:budgetDepartment||null,category:budgetCategory,title:budgetTitle.trim(),planned_amount:Number(budgetAmount),created_by:user?.id,updated_by:user?.id},'Budget line created.');setBudgetTitle('');}
  async function createActual(e:FormEvent){await save(e,'productivity_budget_actuals',{budget_line_id:actualLine,actual_amount:Number(actualAmount),actual_on:actualOn,accounting_reference:actualReference.trim(),entered_by:user?.id,verified_by:canFinance?user?.id:null},'Actual expenditure recorded.');setActualReference('');}
  async function addComment(e:FormEvent){e.preventDefault();if(!selectedTask||!user)return;setSaving(true);setError('');
    try{const {error:e2}=await requireSupabase().from('productivity_staff_task_comments').insert({school_id:schoolId,task_id:selectedTask.id,comment_text:comment.trim(),created_by:user.id});if(e2)throw e2;setComment('');await load();}catch(e2){setError(e2 instanceof Error?e2.message:'Could not add comment.');}finally{setSaving(false);}
  }
  async function updateTaskStatus(id:string,status:string){setSaving(true);setError('');
    try{const {error:e}=await requireSupabase().from('productivity_staff_tasks').update({status,updated_by:user?.id,updated_at:new Date().toISOString()}).eq('school_id',schoolId).eq('id',id);if(e)throw e;await load();}catch(e){setError(e instanceof Error?e.message:'Could not update task.');}finally{setSaving(false);}
  }
  if(loading)return <LoadingState label="Loading productivity workspace…" />;
  return <div className="page-stack"><div className="page-heading"><div><span className="eyebrow">2027 productivity</span><h1>Productivity workspace</h1><p>Planning, goals, responsibilities, tasks and budget controls in one school-isolated workspace.</p></div></div>
    {error&&<ErrorState message={error}/>} {success&&<SuccessMessage message={success}/>}
    <section className="content-card"><div className="academic-tabs">{tabItems.map(x=>{const Icon=x.icon;return <button key={x.id} type="button" className={tab===x.id?'active':''} onClick={()=>setTab(x.id)}><Icon size={15}/>{x.label}</button>;})}</div></section>
    {tab==='academic'&&<section className="content-card"><h2>Academic planner</h2><p>Annual plans, term plans, milestones, examinations and lesson-plan links use existing academic years, terms, calendar dates, examinations and curriculum lesson plans.</p>
      {canManageAcademic&&<form className="accounting-form" onSubmit={createPlan}><label className="field"><span>Plan item</span><input required value={planTitle} onChange={e=>setPlanTitle(e.target.value)} placeholder="Annual academic priority"/></label><label className="field"><span>Type</span><select value={planType} onChange={e=>setPlanType(e.target.value)}><option value="annual_plan">Annual plan</option><option value="term_plan">Term plan</option><option value="important_date">Important date</option><option value="milestone">Milestone</option><option value="examination">Examination plan</option><option value="lesson">Lesson plan link</option></select></label><label className="field"><span>Academic year</span><select value={planYear} onChange={e=>setPlanYear(e.target.value)}><option value="">Choose year</option>{years.map(y=><option key={y.id} value={y.id}>{y.name}</option>)}</select></label><label className="field"><span>Term</span><select value={planTerm} onChange={e=>setPlanTerm(e.target.value)}><option value="">No term</option>{terms.filter(x=>!planYear||x.academic_year_id===planYear).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label><label className="field"><span>Starts</span><input type="date" value={planStart} onChange={e=>setPlanStart(e.target.value)}/></label><label className="field"><span>Ends</span><input type="date" value={planEnd} onChange={e=>setPlanEnd(e.target.value)}/></label>{planType==='important_date'&&<label className="field"><span>Calendar date</span><select value={planCalendar} onChange={e=>setPlanCalendar(e.target.value)}><option value="">No linked date</option>{calendarDates.map(x=><option key={x.id} value={x.id}>{x.title} · {x.event_date}</option>)}</select></label>}{planType==='examination'&&<label className="field"><span>Examination</span><select value={planExam} onChange={e=>setPlanExam(e.target.value)}><option value="">No linked examination</option>{exams.map(x=><option key={x.id} value={x.id}>{x.title} · {new Date(x.exam_at).toLocaleDateString()}</option>)}</select></label>}{planType==='lesson'&&<label className="field"><span>Lesson plan</span><select value={planLesson} onChange={e=>setPlanLesson(e.target.value)}><option value="">No linked lesson plan</option>{lessonPlans.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>}<button className="button button-primary" disabled={saving||!planTitle.trim()}><Plus size={15}/>Add plan item</button></form>}
      {plans.length?<div className="academic-overview-grid">{plans.map(x=><article className="content-card" key={x.id}><span className="eyebrow">{x.item_type.replace('_',' ')}</span><h3>{x.title}</h3><p>{x.starts_on??'No date'} · {x.status} · {x.progress}%</p>{x.calendar_date_id&&<p>Linked calendar date</p>} {x.exam_id&&<p>Linked examination</p>} {x.lesson_plan_id&&<p>Linked lesson plan</p>}</article>)}</div>:<EmptyState title="No academic plan items" detail="Create annual and term plans, milestones, examination plans and lesson links."/>}
    </section>}
    {(tab==='goals'||tab==='personal')&&<section className="content-card"><h2>{tab==='goals'?'School goals':'Personal goals'}</h2>
      <form className="accounting-form" onSubmit={createGoal}><label className="field"><span>Goal title</span><input required value={goalTitle} onChange={e=>setGoalTitle(e.target.value)}/></label><label className="field"><span>Category</span><select value={goalCategory} onChange={e=>setGoalCategory(e.target.value)}>{goalCategories.map(x=><option key={x} value={x}>{x.replace('_',' ')}</option>)}</select></label><label className="field"><span>Department</span><select value={goalDepartment} onChange={e=>setGoalDepartment(e.target.value)}><option value="">No department</option>{departments.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label className="field"><span>Target date</span><input type="date" value={goalTarget} onChange={e=>setGoalTarget(e.target.value)}/></label><label className="field"><span>Progress</span><input type="number" min={0} max={100} value={goalProgress} onChange={e=>setGoalProgress(Number(e.target.value))}/></label><button className="button button-primary" disabled={saving||!goalTitle.trim()}><Plus size={15}/>Create goal</button></form>
      {visibleGoals.length?<div className="academic-overview-grid">{visibleGoals.map(x=><article className="content-card" key={x.id}><span className="eyebrow">{x.category.replace('_',' ')}</span><h3>{x.title}</h3><p>{x.status} · {x.progress}% · {x.target_date??'No target date'}</p></article>)}</div>:<EmptyState title="No goals yet" detail="Create a measurable goal and track its progress."/>}
    </section>}
    {tab==='deadlines'&&<section className="content-card"><h2>Deadline tracker</h2><form className="accounting-form" onSubmit={createDeadline}><label className="field"><span>Deadline</span><input required value={deadlineTitle} onChange={e=>setDeadlineTitle(e.target.value)}/></label><label className="field"><span>Due</span><input required type="datetime-local" value={deadlineAt} onChange={e=>setDeadlineAt(e.target.value)}/></label><label className="field"><span>Type</span><select value={deadlineType} onChange={e=>setDeadlineType(e.target.value)}><option value="manual">Manual</option><option value="academic">Academic</option><option value="goal">Goal</option><option value="task">Task</option><option value="calendar">Calendar</option><option value="examination">Examination</option><option value="meeting">Meeting</option></select></label><label className="field"><span>Responsible person</span><select value={deadlineResponsibility} onChange={e=>setDeadlineResponsibility(e.target.value)}><option value="">Unassigned</option>{members.map(x=><option key={x.profile_id} value={x.profile_id}>{x.profile?.full_name||x.profile?.email||x.profile_id}</option>)}</select></label><button className="button button-primary" disabled={saving||!deadlineTitle.trim()}><Plus size={15}/>Add deadline</button></form>
      <div className="accounting-table-wrap"><table><thead><tr><th>Deadline</th><th>Due</th><th>Responsibility</th><th>Status</th></tr></thead><tbody>{deadlines.map(x=><tr key={x.id}><td>{x.title}</td><td>{new Date(x.due_at).toLocaleString()}</td><td>{members.find(m=>m.profile_id===x.responsibility_profile_id)?.profile?.full_name||'Unassigned'}</td><td>{x.status}</td></tr>)}</tbody></table></div>
    </section>}
    {tab==='tasks'&&<section className="content-card"><h2>Staff task board</h2><form className="accounting-form" onSubmit={createTask}><label className="field"><span>Task</span><input required value={taskTitle} onChange={e=>setTaskTitle(e.target.value)}/></label><label className="field"><span>Department</span><select value={taskDepartment} onChange={e=>setTaskDepartment(e.target.value)}><option value="">No department</option>{departments.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label className="field"><span>Assignee</span><select value={taskAssignee} onChange={e=>setTaskAssignee(e.target.value)}><option value="">Unassigned</option>{members.map(x=><option key={x.profile_id} value={x.profile_id}>{x.profile?.full_name||x.profile?.email||x.profile_id}</option>)}</select></label><label className="field"><span>Due</span><input type="datetime-local" value={taskDue} onChange={e=>setTaskDue(e.target.value)}/></label><button className="button button-primary" disabled={saving||!taskTitle.trim()}><Plus size={15}/>Create task</button></form>
      <div className="academic-overview-grid">{tasks.map(x=><article className="content-card" key={x.id}><h3>{x.title}</h3><p>{x.status} · {x.priority} · {x.due_at?new Date(x.due_at).toLocaleString():'No due date'}</p><select value={x.status} onChange={e=>void updateTaskStatus(x.id,e.target.value)}><option value="open">Open</option><option value="assigned">Assigned</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select><button className="button button-quiet" type="button" onClick={()=>setSelectedTaskId(x.id)}>Comments</button></article>)}</div>
      {selectedTask&&<section className="content-card"><h3>Comments · {selectedTask.title}</h3>{taskComments.map(x=><p key={x.id}><strong>{members.find(m=>m.profile_id===x.created_by)?.profile?.full_name||'Staff'}:</strong> {x.comment_text}</p>)}<form onSubmit={addComment}><label className="field"><span>Add comment</span><textarea value={comment} onChange={e=>setComment(e.target.value)} required/></label><button className="button button-primary" disabled={saving}>Add comment</button></form></section>}
    </section>}
    {tab==='budget'&&<section className="content-card"><h2>Budget planner</h2>{!canFinance&&<ErrorState message="Budget planning requires accounting permissions."/>}{canFinance&&<>
      <form className="accounting-form" onSubmit={createBudget}><label className="field"><span>Budget title</span><input required value={budgetTitle} onChange={e=>setBudgetTitle(e.target.value)}/></label><label className="field"><span>Category</span><input required value={budgetCategory} onChange={e=>setBudgetCategory(e.target.value)}/></label><label className="field"><span>Planned amount</span><input required type="number" min={0} step=".01" value={budgetAmount} onChange={e=>setBudgetAmount(e.target.value)}/></label><label className="field"><span>Academic year</span><select value={budgetYear} onChange={e=>setBudgetYear(e.target.value)}><option value="">No year</option>{years.map(y=><option key={y.id} value={y.id}>{y.name}</option>)}</select></label><label className="field"><span>Department</span><select value={budgetDepartment} onChange={e=>setBudgetDepartment(e.target.value)}><option value="">School-wide</option>{departments.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><button className="button button-primary" disabled={saving||!budgetTitle.trim()}><Plus size={15}/>Add budget line</button></form>
      <div className="accounting-table-wrap"><table><thead><tr><th>Budget line</th><th>Planned</th><th>Actual</th><th>Variance</th></tr></thead><tbody>{budget.map(x=>{const actual=actuals.filter(a=>a.budget_line_id===x.id).reduce((n,a)=>n+a.actual_amount,0);return <tr key={x.id}><td>{x.title}<small>{x.category}</small></td><td>{x.currency_code} {x.planned_amount.toFixed(2)}</td><td>{actual.toFixed(2)}</td><td>{(x.planned_amount-actual).toFixed(2)}</td></tr>;})}</tbody></table></div>
      <form className="accounting-form" onSubmit={createActual}><label className="field"><span>Budget line</span><select required value={actualLine} onChange={e=>setActualLine(e.target.value)}><option value="">Choose line</option>{budget.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label><label className="field"><span>Actual amount</span><input required type="number" min={0} step=".01" value={actualAmount} onChange={e=>setActualAmount(e.target.value)}/></label><label className="field"><span>Actual date</span><input required type="date" value={actualOn} onChange={e=>setActualOn(e.target.value)}/></label><label className="field"><span>Accounting reference</span><input required value={actualReference} onChange={e=>setActualReference(e.target.value)} placeholder="Ledger / voucher reference"/></label><button className="button button-primary" disabled={saving||!actualLine}><CheckCircle2 size={15}/>Record actual</button></form>
    </>}</section>}
  </div>;
}
