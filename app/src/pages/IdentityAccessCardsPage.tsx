import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { Camera, Download, GraduationCap, BriefcaseBusiness, IdCard, KeyRound, QrCode, RefreshCw, Search, ShieldCheck, UserRound, X } from 'lucide-react';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { EmptyState, ErrorState, LoadingState, SuccessMessage } from '../components/Feedback';
import { CardLookupPanel } from '../components/CardLookupPanel';
import { createIdentityCardPdf, type IdentityCardPdfRow } from '../lib/identity-card-pdf';
import './IdentityAccessCardsPage.css';

type CardRow = IdentityCardPdfRow & {
  holder_id: string | null;
  holder_profile_id: string | null;
  holder_name: string;
  holder_identifier: string;
  holder_secondary: string;
  holder_role: string;
  temporary_organization: string;
  temporary_purpose: string;
  template_json: Record<string, unknown>;
  created_at: string;
};
type StudentOption = { id: string; first_name: string; last_name: string; student_number: string; class_id: string | null };
type StaffOption = { id: string; first_name: string; last_name: string; employee_number: string; employment_status: string; job_title: string };
type ClassOption = { id: string; name: string };
type SchoolBrand = {
  name: string;
  motto: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  address: string | null;
  logo_path: string | null;
  primary_color: string | null;
  secondary_color: string | null;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function parseScan(text: string) {
  try {
    const url = new URL(text);
    return url.searchParams.get('token') ?? text;
  } catch {
    return text.trim();
  }
}

export function IdentityAccessCardsPage() {
  const { activeMembership } = useAuth();
  const schoolId = activeMembership?.school_id;
  const isAdmin = activeMembership?.role === 'school_admin';
  const [tab, setTab] = useState<'issue' | 'cards' | 'scan'>('issue');
  const [cards, setCards] = useState<CardRow[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [schoolBrand, setSchoolBrand] = useState<SchoolBrand | null>(null);
  const [loading, setLoading] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [workingId, setWorkingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cardType, setCardType] = useState<'student' | 'staff' | 'temporary_access'>('student');
  const [holderId, setHolderId] = useState('');
  const [temporaryName, setTemporaryName] = useState('');
  const [temporaryOrganization, setTemporaryOrganization] = useState('');
  const [temporaryPurpose, setTemporaryPurpose] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [query, setQuery] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [lookupValue, setLookupValue] = useState('');
  const [previewQr, setPreviewQr] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const barcodeRef = useRef<HTMLCanvasElement>(null);
  const controlsRef = useRef<{ stop(): void } | null>(null);

  const load = useCallback(async () => {
    if (!schoolId || !isAdmin) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [cardResult, studentResult, staffResult, classResult, schoolResult] = await Promise.all([
        client.from('school_identity_cards').select('*').eq('school_id', schoolId).order('created_at', { ascending: false }),
        client.from('students').select('id,first_name,last_name,student_number,class_id').eq('school_id', schoolId).eq('status', 'active').order('last_name').order('first_name'),
        client.from('staff_profiles').select('id,first_name,last_name,employee_number,employment_status,job_title').eq('school_id', schoolId).neq('employment_status', 'terminated').order('last_name').order('first_name'),
        client.from('school_classes').select('id,name').eq('school_id', schoolId).order('name'),
        client.from('schools').select('name,motto,contact_email,contact_phone,website,address,logo_path,primary_color,secondary_color').eq('id', schoolId).single(),
      ]);
      if (cardResult.error) throw cardResult.error;
      if (studentResult.error) throw studentResult.error;
      if (staffResult.error) throw staffResult.error;
      if (classResult.error) throw classResult.error;
      if (schoolResult.error) throw schoolResult.error;
      setCards((cardResult.data ?? []) as CardRow[]);
      setStudents((studentResult.data ?? []) as StudentOption[]);
      setStaff((staffResult.data ?? []) as StaffOption[]);
      setClasses((classResult.data ?? []) as ClassOption[]);
      setSchoolBrand(schoolResult.data as SchoolBrand);
    } catch (loadError) {
      setError(errorMessage(loadError, 'ID and access cards could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [schoolId, isAdmin]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    void QRCode.toDataURL(`${window.location.origin}/card/scan?token=preview`, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 220,
    }).then(setPreviewQr).catch(() => setPreviewQr(''));
  }, []);

  useEffect(() => {
    if (!barcodeRef.current) return;
    try {
      JsBarcode(barcodeRef.current, 'CC-PREVIEW-0001', {
        format: 'CODE128',
        width: 1,
        height: 28,
        displayValue: true,
        fontSize: 8,
        margin: 0,
      });
    } catch {
      // A preview-only barcode failure must not block card issuance.
    }
  }, []);

  useEffect(() => {
    if (tab !== 'scan' || !cameraActive || !videoRef.current) return;
    let active = true;
    const originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      if (String(args[0]).includes('MultiFormatReader')) return;
      originalConsoleError(...args);
    };
    const reader = new BrowserMultiFormatReader();
    void reader.decodeFromVideoDevice(undefined, videoRef.current, (result) => {
      if (!active || !result) return;
      const value = parseScan(result.getText());
      setLookupValue(value);
      setCameraActive(false);
      controlsRef.current?.stop();
    }).then((controls) => {
      controlsRef.current = controls;
    }).catch(() => {
      if (active) setError('Camera scanning is unavailable. Use the manual card number or QR token field.');
    });
    return () => {
      active = false;
      console.error = originalConsoleError;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [tab, cameraActive]);

  async function issueCard(event: FormEvent) {
    event.preventDefault();
    if (!schoolId) return;
    if (cardType !== 'temporary_access' && !holderId) {
      setError('Select a student or staff record.');
      return;
    }
    if (cardType === 'temporary_access' && !temporaryName.trim()) {
      setError('Enter the temporary access holder name.');
      return;
    }
    setIssuing(true);
    setError('');
    setNotice('');
    try {
      const { data, error: issueError } = await requireSupabase().rpc('issue_school_identity_card', {
        target_school: schoolId,
        target_card_type: cardType,
        target_holder_id: cardType === 'temporary_access' ? null : holderId,
        temporary_name: cardType === 'temporary_access' ? temporaryName.trim() : null,
        temporary_organization: cardType === 'temporary_access' ? temporaryOrganization.trim() : null,
        temporary_purpose: cardType === 'temporary_access' ? temporaryPurpose.trim() : null,
        valid_from: cardType === 'temporary_access' ? new Date().toISOString() : null,
        valid_until: cardType === 'temporary_access' && validUntil ? new Date(validUntil).toISOString() : null,
        template_json: {},
      });
      if (issueError) throw issueError;
      if (!data || typeof data !== 'object') throw new Error('The card service returned an invalid response.');
      const { doc, filename } = await createIdentityCardPdf(data as IdentityCardPdfRow, {
        name: schoolBrand?.name ?? activeMembership?.school.name ?? 'School',
        motto: schoolBrand?.motto ?? null,
        contactEmail: schoolBrand?.contact_email ?? null,
        contactPhone: schoolBrand?.contact_phone ?? null,
        website: schoolBrand?.website ?? null,
        address: schoolBrand?.address ?? null,
        primaryColor: schoolBrand?.primary_color ?? null,
        secondaryColor: schoolBrand?.secondary_color ?? null,
        logoUrl: schoolBrand?.logo_path ?? null,
      });
      doc.save(filename);
      setNotice(`${(data as IdentityCardPdfRow).holder_name}’s card was issued and downloaded.`);
      setHolderId('');
      setTemporaryName('');
      setTemporaryOrganization('');
      setTemporaryPurpose('');
      setValidUntil('');
      await load();
    } catch (issueError) {
      setError(errorMessage(issueError, 'The card could not be issued.'));
    } finally {
      setIssuing(false);
    }
  }

  async function downloadCard(card: CardRow) {
    setWorkingId(card.id);
    setError('');
    try {
      const { doc, filename } = await createIdentityCardPdf(card, {
        name: schoolBrand?.name ?? activeMembership?.school.name ?? 'School',
        motto: schoolBrand?.motto ?? null,
        contactEmail: schoolBrand?.contact_email ?? null,
        contactPhone: schoolBrand?.contact_phone ?? null,
        website: schoolBrand?.website ?? null,
        address: schoolBrand?.address ?? null,
        primaryColor: schoolBrand?.primary_color ?? null,
        secondaryColor: schoolBrand?.secondary_color ?? null,
        logoUrl: schoolBrand?.logo_path ?? null,
      });
      doc.save(filename);
    } catch (downloadError) {
      setError(errorMessage(downloadError, 'The card PDF could not be generated.'));
    } finally {
      setWorkingId('');
    }
  }

  async function revokeCard(card: CardRow) {
    if (!schoolId || !window.confirm(`Revoke ${card.holder_name}’s card?`)) return;
    setWorkingId(card.id);
    setError('');
    try {
      const { error: updateError } = await requireSupabase().from('school_identity_cards')
        .update({ status: 'revoked', revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('school_id', schoolId).eq('id', card.id);
      if (updateError) throw updateError;
      await load();
      setNotice(`${card.holder_name}’s card was revoked.`);
    } catch (revokeError) {
      setError(errorMessage(revokeError, 'The card could not be revoked.'));
    } finally {
      setWorkingId('');
    }
  }

    async function markLost(card: CardRow) {
      if (!schoolId || !window.confirm(`Mark ${card.holder_name}’s card as lost?`)) return;
      setWorkingId(card.id);
      setError('');
      try {
        const { error: updateError } = await requireSupabase().from('school_identity_cards')
          .update({ status: 'lost', updated_at: new Date().toISOString() })
          .eq('school_id', schoolId).eq('id', card.id);
        if (updateError) throw updateError;
        await load();
        setNotice(`${card.holder_name}’s card was marked lost.`);
      } catch (lostError) {
        setError(errorMessage(lostError, 'The card could not be marked lost.'));
      } finally {
        setWorkingId('');
      }
    }

    async function replaceCard(card: CardRow) {
      if (!schoolId || !window.confirm(`Issue a replacement card for ${card.holder_name}?`)) return;
      setWorkingId(card.id);
      setError('');
      setNotice('');
      try {
        const { data, error: issueError } = await requireSupabase().rpc('issue_school_identity_card', {
          target_school: schoolId,
          target_card_type: card.card_type,
          target_holder_id: card.holder_type === 'temporary' ? null : card.holder_id,
          temporary_name: card.holder_type === 'temporary' ? card.holder_name : null,
          temporary_organization: card.holder_type === 'temporary' ? card.temporary_organization : null,
          temporary_purpose: card.holder_type === 'temporary' ? card.temporary_purpose : null,
          valid_from: card.holder_type === 'temporary' ? card.valid_from : null,
          valid_until: card.holder_type === 'temporary' ? card.valid_until : card.expires_at,
          template_json: card.template_json,
        });
        if (issueError) throw issueError;
        if (!data || typeof data !== 'object') throw new Error('The replacement card service returned an invalid response.');
        const newCard = data as IdentityCardPdfRow;
        const { error: updateError } = await requireSupabase().from('school_identity_cards')
          .update({ status: 'replaced', replaced_by: newCard.id, updated_at: new Date().toISOString() })
          .eq('school_id', schoolId).eq('id', card.id);
        if (updateError) throw updateError;
        const { doc, filename } = await createIdentityCardPdf(newCard, {
          name: schoolBrand?.name ?? activeMembership?.school.name ?? 'School',
          motto: schoolBrand?.motto ?? null,
          contactEmail: schoolBrand?.contact_email ?? null,
          contactPhone: schoolBrand?.contact_phone ?? null,
          website: schoolBrand?.website ?? null,
          address: schoolBrand?.address ?? null,
          primaryColor: schoolBrand?.primary_color ?? null,
          secondaryColor: schoolBrand?.secondary_color ?? null,
          logoUrl: schoolBrand?.logo_path ?? null,
        });
        doc.save(filename);
        await load();
        setNotice(`A replacement card for ${card.holder_name} was issued and downloaded.`);
      } catch (replaceError) {
        setError(errorMessage(replaceError, 'A replacement card could not be issued.'));
      } finally {
        setWorkingId('');
      }
    }

  if (!isAdmin) return <div className="page-stack"><ErrorState message="ID and access card management is available to school administrators only." /></div>;
  const filteredCards = cards.filter((card) => `${card.holder_name} ${card.card_number} ${card.holder_identifier} ${card.holder_secondary}`.toLowerCase().includes(query.trim().toLowerCase()));
  const selectedStudent = students.find((student) => student.id === holderId);
  const selectedStaff = staff.find((person) => person.id === holderId);
  const selectedClass = classes.find((schoolClass) => schoolClass.id === selectedStudent?.class_id);
  const previewName = cardType === 'temporary_access'
    ? temporaryName.trim() || 'Temporary visitor'
    : cardType === 'staff'
      ? selectedStaff ? `${selectedStaff.first_name} ${selectedStaff.last_name}` : 'Staff member'
      : selectedStudent ? `${selectedStudent.first_name} ${selectedStudent.last_name}` : 'Student name';
  const previewIdentifier = cardType === 'temporary_access'
    ? 'TEMP-PREVIEW'
    : cardType === 'staff'
      ? selectedStaff?.employee_number || 'EMPLOYEE ID'
      : selectedStudent?.student_number || 'STUDENT ID';
  const previewSecondary = cardType === 'temporary_access'
    ? temporaryOrganization.trim() || 'Organization'
    : cardType === 'staff'
      ? selectedStaff?.job_title || 'Staff member'
      : selectedClass?.name || 'Class not assigned';
  const previewRole = cardType === 'temporary_access'
    ? temporaryPurpose.trim() || 'Temporary access'
    : cardType === 'staff'
      ? 'Staff ID'
      : 'Student ID';
  const previewExpiry = cardType === 'temporary_access' && validUntil
    ? new Date(validUntil).toLocaleString()
    : cardType === 'temporary_access'
      ? 'No expiry set'
      : 'No expiry';

  return <div className="page-stack identity-cards-page">
    <header className="page-heading"><div><span className="eyebrow">{activeMembership?.school.name}</span><h1>ID &amp; access cards</h1><p>Issue student/staff ID cards and temporary access passes with QR/barcode verification and secure scan logging.</p></div><button className="button button-quiet" type="button" onClick={() => void load()} disabled={loading}><RefreshCw size={15} />Refresh</button></header>
    {error && <ErrorState message={error} />}
    {notice && <SuccessMessage message={notice} />}
    <section className="content-card identity-cards-tabs">
      <div className="academic-tabs">
        <button type="button" className={tab === 'issue' ? 'active' : ''} onClick={() => setTab('issue')}><KeyRound size={15} />Issue card</button>
        <button type="button" className={tab === 'cards' ? 'active' : ''} onClick={() => setTab('cards')}><ShieldCheck size={15} />Issued cards</button>
        <button type="button" className={tab === 'scan' ? 'active' : ''} onClick={() => setTab('scan')}><Camera size={15} />Scan &amp; lookup</button>
      </div>
    </section>
    {tab === 'issue' && <section className="identity-card-studio">
      <div className="content-card identity-card-form">
        <div className="section-heading"><div><span className="eyebrow">Card studio</span><h2>Issue a verified card</h2><p>Choose the card type, select the holder, then issue and download the print-ready PDF.</p></div><KeyRound size={18} /></div>
        <form onSubmit={(event) => void issueCard(event)}>
          <fieldset className="identity-card-type-picker">
            <legend>Card type</legend>
            <button type="button" className={cardType === 'student' ? 'active' : ''} onClick={() => { setCardType('student'); setHolderId(''); }}><GraduationCap size={18} /><span><strong>Student ID</strong><small>School attendance and student lookup</small></span></button>
            <button type="button" className={cardType === 'staff' ? 'active' : ''} onClick={() => { setCardType('staff'); setHolderId(''); }}><BriefcaseBusiness size={18} /><span><strong>Staff ID</strong><small>Employee identity and access</small></span></button>
            <button type="button" className={cardType === 'temporary_access' ? 'active' : ''} onClick={() => { setCardType('temporary_access'); setHolderId(''); }}><UserRound size={18} /><span><strong>Access pass</strong><small>Visitor or temporary access</small></span></button>
          </fieldset>
          {cardType === 'student' && <label className="field"><span>Student</span><select required value={holderId} onChange={(event) => setHolderId(event.target.value)}><option value="">Select a student</option>{students.map((student) => <option key={student.id} value={student.id}>{student.first_name} {student.last_name} · {student.student_number}</option>)}</select></label>}
          {cardType === 'staff' && <label className="field"><span>Staff member</span><select required value={holderId} onChange={(event) => setHolderId(event.target.value)}><option value="">Select a staff member</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.first_name} {person.last_name} · {person.employee_number}</option>)}</select></label>}
          {cardType === 'temporary_access' && <>
            <div className="identity-card-form-grid">
              <label className="field"><span>Holder name</span><input required value={temporaryName} onChange={(event) => setTemporaryName(event.target.value)} placeholder="Full name" /></label>
              <label className="field"><span>Organization</span><input value={temporaryOrganization} onChange={(event) => setTemporaryOrganization(event.target.value)} placeholder="Company or group" /></label>
            </div>
            <label className="field"><span>Purpose</span><input value={temporaryPurpose} onChange={(event) => setTemporaryPurpose(event.target.value)} placeholder="Reason for campus access" /></label>
            <label className="field"><span>Valid until</span><input type="datetime-local" value={validUntil} onChange={(event) => setValidUntil(event.target.value)} /></label>
          </>}
          <div className="identity-card-form-footer">
            <p><ShieldCheck size={15} />The issued card receives a unique QR token, barcode, card number, and scan audit trail.</p>
            <button className="button button-primary" type="submit" disabled={issuing}>{issuing ? 'Issuing card…' : <><Download size={15} />Issue & download PDF</>}</button>
          </div>
        </form>
      </div>
      <aside className="identity-card-preview-panel">
        <div className="identity-card-preview-heading"><div><span className="eyebrow">Live preview</span><h2>{cardType === 'temporary_access' ? 'Access pass' : cardType === 'staff' ? 'Staff ID card' : 'Student ID card'}</h2></div><IdCard size={20} /></div>
        <div className="identity-card-preview-set">
          <div className={`identity-card-preview-mini identity-card-preview-mini-front identity-card-preview-${cardType}`}>
            <div className="identity-card-preview-top">
              <span>{schoolBrand?.name ?? activeMembership?.school.name ?? 'Campus Connect'}</span>
              <small>{previewRole}</small>
            </div>
            <div className="identity-card-preview-mini-motto">{schoolBrand?.motto || 'LEARN · GROW · LEAD'}</div>
            <div className="identity-card-preview-body">
              <div className="identity-card-avatar">{previewName.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</div>
              <div className="identity-card-copy"><strong>{previewName}</strong><span>{previewIdentifier}</span><small>{previewSecondary}</small></div>
              {previewQr ? <img className="identity-card-preview-qr" src={previewQr} alt="Card QR preview" /> : <div className="identity-card-preview-qr identity-card-preview-qr-empty"><QrCode size={24} /></div>}
            </div>
            <div className="identity-card-preview-bottom">
              <div><span>VALIDITY</span><strong>{previewExpiry}</strong></div>
              <canvas ref={barcodeRef} aria-label="Barcode preview" />
            </div>
            <div className="identity-card-preview-footer"><span>PREVIEW-0001</span><small>SCAN FOR VERIFIED CARD INFORMATION</small></div>
          </div>
          <div className={`identity-card-preview-mini identity-card-preview-mini-back identity-card-preview-${cardType}`}>
            <div className="identity-card-preview-back-title">TERMS &amp; CONDITIONS</div>
            <p>This card remains the property of the school. Return it when it expires, is replaced, or is no longer required.</p>
            <p>Use is subject to school access and safeguarding rules. Report loss or misuse immediately.</p>
            <div className="identity-card-preview-back-contact">
              <strong>School contact</strong>
              <span>{schoolBrand?.contact_phone || 'Phone not provided'}</span>
              <span>{schoolBrand?.contact_email || 'Email not provided'}</span>
              <span>{schoolBrand?.website || 'Website not provided'}</span>
            </div>
            <div className="identity-card-preview-back-sign"><strong>School Administration</strong><small>{schoolBrand?.motto || 'LEARN · GROW · LEAD'}</small></div>
          </div>
        </div>
        <p className="identity-card-preview-note">This preview shows the print layout. The issued PDF receives the final unique card number, QR token, and barcode.</p>
      </aside>
    </section>}
    {tab === 'cards' && <section className="content-card identity-cards-list">
      <div className="section-heading"><div><span className="eyebrow">Card directory</span><h2>Issued cards</h2></div><ShieldCheck size={18} /></div>
      <label className="table-search identity-cards-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, card number, or identifier" /></label>
      {loading ? <LoadingState label="Loading cards…" /> : filteredCards.length === 0 ? <EmptyState title="No cards found" detail="Issue a card or adjust the search." /> : <div className="accounting-table-wrap"><table className="accounting-table"><thead><tr><th>Holder</th><th>Card</th><th>Identifier</th><th>Status</th><th>Expiry</th><th>Actions</th></tr></thead><tbody>{filteredCards.map((card) => <tr key={card.id}><td><strong>{card.holder_name}</strong><small>{card.holder_role || card.holder_secondary}</small></td><td>{card.card_type === 'temporary_access' ? 'Access pass' : card.card_type === 'staff' ? 'Staff ID' : 'Student ID'}<br /><span className="identity-card-number">{card.card_number}</span></td><td>{card.holder_identifier || '—'}</td><td><span className={`card-status card-status-${card.status}`}>{card.status}</span></td><td>{card.valid_until ? new Date(card.valid_until).toLocaleString() : card.expires_at ? new Date(card.expires_at).toLocaleString() : '—'}</td><td><div className="identity-card-actions"><button className="button button-quiet" type="button" disabled={workingId === card.id} onClick={() => void downloadCard(card)}><Download size={13} />PDF</button>{card.status === 'active' && <><button className="button button-quiet" type="button" disabled={workingId === card.id} onClick={() => void markLost(card)}>Lost</button><button className="button button-quiet" type="button" disabled={workingId === card.id} onClick={() => void replaceCard(card)}>Replace</button><button className="button button-quiet" type="button" disabled={workingId === card.id} onClick={() => void revokeCard(card)}><X size={13} />Revoke</button></>}{card.status === 'lost' && <button className="button button-quiet" type="button" disabled={workingId === card.id} onClick={() => void replaceCard(card)}>Replace</button>}</div></td></tr>)}</tbody></table></div>}
    </section>}
    {tab === 'scan' && <section className="content-card identity-card-scanner">
      <div className="section-heading"><div><span className="eyebrow">Camera scan</span><h2>Scan QR or barcode</h2></div><Camera size={18} /></div>
      {!cameraActive ? <button className="button button-primary" type="button" onClick={() => setCameraActive(true)}><Camera size={15} />Start camera scan</button> : <div className="identity-camera"><video ref={videoRef} muted playsInline /><button className="button button-quiet" type="button" onClick={() => setCameraActive(false)}>Cancel scan</button></div>}
      <CardLookupPanel initialLookup={lookupValue} autoLookup={Boolean(lookupValue)} showManual />
    </section>}
  </div>;
}
