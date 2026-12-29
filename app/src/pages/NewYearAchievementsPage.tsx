import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Award, Download, Sparkles } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import './NewYearExperiencePage.css';

type Badge = { title: string; detail: string };
type Child = { student_id: string; student_name: string; badges: Badge[] };
type AchievementData = { role: string; badges?: Badge[]; children?: Child[]; school_milestones?: Badge[] };
type Memory = { id: string; title: string; description: string; memory_date: string; category: string; is_published: boolean };
type Milestone = { id: string; title: string; description: string; target_date: string | null; status: string; progress: number };
type Card = { id: string; name: string; greeting: string; recipient_type: string };

function cleanBadges(value: unknown): Badge[] {
  return Array.isArray(value) ? value.filter((item): item is Badge =>
    Boolean(item && typeof item === 'object' && typeof (item as Badge).title === 'string' && typeof (item as Badge).detail === 'string')) : [];
}

function downloadCertificate(title: string, name: string, badges: Badge[]) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFillColor(12, 18, 52); doc.rect(0, 0, 210, 297, 'F');
  doc.setTextColor(255, 215, 128); doc.setFontSize(14); doc.text('CAMPUS CONNECT 2027', 105, 38, { align: 'center' });
  doc.setTextColor(255,255,255); doc.setFontSize(28); doc.text(title, 105, 73, { align: 'center' });
  doc.setFontSize(13); doc.text('This digital certificate recognises verified 2027 activity for', 105, 104, { align: 'center' });
  doc.setFontSize(22); doc.text(name, 105, 122, { align: 'center' });
  doc.setFontSize(12); doc.setTextColor(220,225,240);
  badges.forEach((badge, index) => doc.text(`${index + 1}. ${badge.title} — ${badge.detail}`, 28, 148 + index * 13, { maxWidth: 154 }));
  doc.setTextColor(255,215,128); doc.text('Verified from existing Campus Connect records', 105, 265, { align: 'center' });
  doc.save(`${title.toLowerCase().replace(/[^a-z0-9]+/g,'-')}-${name.toLowerCase().replace(/[^a-z0-9]+/g,'-')}.pdf`);
}

function downloadGreeting(card: Card, schoolName: string) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFillColor(12,18,52); doc.rect(0,0,210,297,'F');
  doc.setTextColor(255,215,128); doc.setFontSize(15); doc.text('CAMPUS CONNECT 2027',105,38,{align:'center'});
  doc.setTextColor(255,255,255); doc.setFontSize(26); doc.text(card.name,105,82,{align:'center',maxWidth:170});
  doc.setFontSize(15); doc.text(card.greeting,105,118,{align:'center',maxWidth:158});
  doc.setTextColor(255,215,128); doc.setFontSize(12); doc.text(schoolName,105,240,{align:'center'});
  doc.save(`${card.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')}-greeting-card.pdf`);
}

function downloadReport(schoolName: string, milestones: Badge[], memories: Memory[]) {
  const doc = new jsPDF({ unit:'mm', format:'a4' });
  doc.setFontSize(20); doc.text('2027 School Performance Report',20,24);
  doc.setFontSize(12); doc.text(schoolName,20,34);
  doc.setFontSize(14); doc.text('Verified school milestones',20,52);
  milestones.forEach((item,index)=>doc.text(`${index+1}. ${item.title} — ${item.detail}`,20,62+index*10,{maxWidth:170}));
  doc.setFontSize(14); doc.text('Published annual memories',20,122);
  memories.forEach((item,index)=>doc.text(`${index+1}. ${item.memory_date} — ${item.title}`,20,132+index*10,{maxWidth:170}));
  doc.setFontSize(9); doc.text('Generated from existing Campus Connect records and published school memories.',20,275);
  doc.save('2027-school-performance-report.pdf');
}

export function NewYearAchievementsPage() {
  const { user, activeMembership } = useAuth();
  const schoolId = activeMembership?.school_id;
  const role = activeMembership?.role;
  const [data,setData]=useState<AchievementData|null>(null);
  const [memories,setMemories]=useState<Memory[]>([]);
  const [milestones,setMilestones]=useState<Milestone[]>([]);
  const [cards,setCards]=useState<Card[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [memoryTitle,setMemoryTitle]=useState('');
  const [memoryDescription,setMemoryDescription]=useState('');
  const [memoryDate,setMemoryDate]=useState('2027-01-01');
  const [milestoneTitle,setMilestoneTitle]=useState('');
  const [milestoneDate,setMilestoneDate]=useState('');

  const load=useCallback(async()=>{
    if(!schoolId) return;
    setLoading(true); setError('');
    try {
      const client=requireSupabase();
      const {data:rpc,error:rpcError}=await client.rpc('get_new_year_achievements',{target_school:schoolId});
      if(rpcError) throw rpcError;
      setData(rpc as AchievementData);
      const [{data:memoryData,error:memoryError},{data:milestoneData,error:milestoneError},{data:cardData,error:cardError}]=await Promise.all([
        client.from('new_year_memories').select('id,title,description,memory_date,category,is_published').eq('school_id',schoolId).order('memory_date',{ascending:false}),
        role==='school_admin'?client.from('new_year_milestones').select('id,title,description,target_date,status,progress').eq('school_id',schoolId).order('target_date',{ascending:true}):Promise.resolve({data:[],error:null}),
        client.from('seasonal_cards').select('id,name,greeting,recipient_type').eq('school_id',schoolId).eq('is_active',true).order('created_at',{ascending:false}),
      ]);
      if(memoryError) throw memoryError; if(milestoneError) throw milestoneError; if(cardError) throw cardError;
      setMemories((memoryData??[]) as Memory[]); setMilestones((milestoneData??[]) as Milestone[]); setCards((cardData??[]) as Card[]);
    } catch(caught){setError(caught instanceof Error?caught.message:'Could not load achievements and memories.');}
    finally{setLoading(false);}
  },[schoolId,role]);
  useEffect(()=>{void load();},[load]);

  async function saveMemory(event:FormEvent){event.preventDefault(); if(!schoolId||!user) return; setError('');
    const {error:saveError}=await requireSupabase().from('new_year_memories').insert({school_id:schoolId,title:memoryTitle,description:memoryDescription,memory_date:memoryDate,is_published:true,created_by:user.id});
    if(saveError)setError(saveError.message); else{setNotice('Memory published.');setMemoryTitle('');setMemoryDescription('');void load();}
  }
  async function saveMilestone(event:FormEvent){event.preventDefault(); if(!schoolId||!user) return; setError('');
    const {error:saveError}=await requireSupabase().from('new_year_milestones').insert({school_id:schoolId,title:milestoneTitle,target_date:milestoneDate||null,created_by:user.id});
    if(saveError)setError(saveError.message); else{setNotice('Milestone added.');setMilestoneTitle('');setMilestoneDate('');void load();}
  }

  if(loading) return <LoadingState />;
  if(error) return <ErrorState message={error}/>;
  const isAdmin=role==='school_admin';
  const schoolMilestones=cleanBadges(data?.school_milestones);
  const ownBadges=cleanBadges(data?.badges);
  return <main className="ny-admin page-content">
    <header><p><Sparkles size={15}/> Campus Connect 2027</p><h1>Achievements & memories</h1><p>Verified activity from existing school records, plus curated annual memories.</p></header>
    {notice&&<div className="ny-admin__saved" role="status">{notice}</div>}
    {isAdmin&&<>
      <section><h2>School milestones</h2><p>Computed from existing verified records. Counts are not engagement scores.</p><div className="academic-overview-grid">{schoolMilestones.map((item)=><article className="content-card" key={item.title}><Award size={18}/><h3>{item.title}</h3><p>{item.detail}</p></article>)}</div></section>
      <section><h2>Annual milestone tracker</h2><form onSubmit={saveMilestone}><input required placeholder="Milestone title" value={milestoneTitle} onChange={e=>setMilestoneTitle(e.target.value)}/><input type="date" value={milestoneDate} onChange={e=>setMilestoneDate(e.target.value)}/><button type="submit">Add milestone</button></form>{milestones.length?<div className="academic-overview-grid">{milestones.map(x=><article className="content-card" key={x.id}><h3>{x.title}</h3><p>{x.target_date??'No date'} · {x.status} · {x.progress}%</p></article>)}</div>:<EmptyState title="No tracked milestones" detail="Add the first annual milestone."/>}</section>
      <section><h2>Annual school memories</h2><form onSubmit={saveMemory}><input required placeholder="Memory title" value={memoryTitle} onChange={e=>setMemoryTitle(e.target.value)}/><textarea required placeholder="What happened and why it matters" value={memoryDescription} onChange={e=>setMemoryDescription(e.target.value)}/><input type="date" required value={memoryDate} onChange={e=>setMemoryDate(e.target.value)}/><button type="submit">Publish memory</button></form></section>
      <section><h2>School performance report</h2><button type="button" onClick={()=>downloadReport(activeMembership?.school.name??'School',schoolMilestones,memories)}><Download size={15}/> Download 2027 report</button></section>
    </>}
    {!isAdmin&&<>
      <section><h2>My verified badges</h2>{ownBadges.length?<div className="academic-overview-grid">{ownBadges.map(b=><article className="content-card" key={b.title}><Award size={18}/><h3>{b.title}</h3><p>{b.detail}</p></article>)}</div>:<EmptyState title="No verified badges yet" detail="Badges appear only when existing school records verify the activity."/>}
      {ownBadges.length>0&&<button type="button" onClick={()=>downloadCertificate(role==='teacher'?'Teacher Appreciation Certificate':'Student Achievement Certificate',user?.email??'Campus Connect member',ownBadges)}><Download size={15}/> Download certificate</button>}</section>
      {data?.children?.map(child=>child.badges.length>0&&<section key={child.student_id}><h2>{child.student_name}</h2>{child.badges.map(b=><article className="content-card" key={b.title}><h3>{b.title}</h3><p>{b.detail}</p></article>)}</section>)}
    </>}
    <section><h2>Published school memories</h2>{memories.filter(x=>x.is_published).length?<div className="academic-overview-grid">{memories.filter(x=>x.is_published).map(x=><article className="content-card" key={x.id}><span className="eyebrow">{x.memory_date} · {x.category}</span><h3>{x.title}</h3><p>{x.description}</p></article>)}</div>:<EmptyState title="No published memories" detail="Published memories will appear here."/>}</section>
    <section><h2>Downloadable New Year greeting cards</h2>{cards.length?<div className="academic-overview-grid">{cards.map(card=><article className="content-card" key={card.id}><h3>{card.name}</h3><p>{card.greeting}</p><button type="button" onClick={()=>downloadGreeting(card,activeMembership?.school.name??'School')}><Download size={15}/> Download card</button></article>)}</div>:<EmptyState title="No greeting cards" detail="Create a greeting card in New Year experience."/>}</section>
  </main>;
}
