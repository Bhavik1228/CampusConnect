import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft, ArrowLeft, CheckCheck, Download, FileText, Inbox, MessageCircle,
  Paperclip, Plus, RefreshCw, Search, Send, X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';
import type { AppRole } from '../types/database';

interface Recipient {
  profile_id: string;
  display_name: string;
  role: AppRole;
}

interface Conversation {
  conversation_id: string;
  other_profile_id: string;
  other_display_name: string;
  other_role: AppRole;
  other_last_read_at: string | null;
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number;
}

interface Message {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

interface Attachment {
  id: string;
  message_id: string;
  file_name: string;
  storage_path: string;
  content_type: string;
  file_size: number;
}

interface MessagingCopy {
  heading: string;
  description: string;
  contactHeading: string;
  contactHelp: string;
  emptyTitle: string;
  emptyDetail: string;
}

const PAGE_SIZE = 50;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_FILE_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const roleNames: Record<AppRole, string> = {
  system_admin: 'System admin',
  school_admin: 'School admin',
  academic_coordinator: 'Academic coordinator',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent',
  finance_manager: 'Finance manager',
  accountant: 'Accountant',
  bursar: 'Bursar',
  cashier: 'Cashier',
  accounts_payable_officer: 'Accounts payable officer',
  auditor: 'Auditor',
  librarian: 'Librarian',
  website_editor: 'Website editor',
  website_publisher: 'Website publisher',
  admissions_officer: 'Admissions officer',
  hr_staff_administrator: 'HR / staff administrator',
  transport_manager: 'Transport manager',
  facilities_manager: 'Facilities manager',
  it_support_technician: 'IT support technician',
  safeguarding_officer: 'Safeguarding officer',
  procurement_officer: 'Procurement officer',
  compliance_audit_officer: 'Compliance officer',
  nurse: 'School nurse',
  doctor: 'School doctor',
  secretary: 'School secretary',
};

const messagingCopy: Partial<Record<AppRole, MessagingCopy>> = {
  student: {
    heading: 'Messages',
    description: 'Ask a teacher or school leader about your learning and school day.',
    contactHeading: 'Find a teacher or school leader',
    contactHelp: 'Only people authorized to contact you at this school are listed.',
    emptyTitle: 'Your message inbox is clear',
    emptyDetail: 'When a teacher or school leader messages you, the conversation will appear here.',
  },
  parent: {
    heading: 'School messages',
    description: "Contact teachers and school leaders linked to your child's school.",
    contactHeading: 'Find a teacher or school leader',
    contactHelp: 'Contact options follow your school’s family communication permissions.',
    emptyTitle: 'No school conversations yet',
    emptyDetail: 'Messages from your school and conversations you start will appear here.',
  },
  teacher: {
    heading: 'Messages',
    description: 'Coordinate with school colleagues and contact families in your assigned classes.',
    contactHeading: 'Find a colleague, student or family',
    contactHelp: 'Student and family contacts are limited to your assigned classes.',
    emptyTitle: 'No conversations yet',
    emptyDetail: 'Start a conversation with an authorized school contact.',
  },
  school_admin: {
    heading: 'School messages',
    description: 'Manage private conversations with members of your school community.',
    contactHeading: 'Find a school member',
    contactHelp: 'Your administrator role can contact members of this school.',
    emptyTitle: 'No conversations yet',
    emptyDetail: 'Start a private conversation with an authorized member of your school.',
  },
  academic_coordinator: {
    heading: 'School messages',
    description: 'Coordinate school operations through private conversations.',
    contactHeading: 'Find a school member',
    contactHelp: 'Your coordinator role can contact members of this school.',
    emptyTitle: 'No conversations yet',
    emptyDetail: 'Start a private conversation with an authorized member of your school.',
  },
};

function formatDate(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatThreadDate(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const sameDay = new Date().toDateString() === date.toDateString();
  return new Intl.DateTimeFormat(undefined, sameDay
    ? { timeStyle: 'short' }
    : { month: 'short', day: 'numeric' }).format(date);
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase() || 'U';
}

function displayPreview(body: string | null) {
  return (body ?? 'No messages yet').replace(/\s+/g, ' ').trim().slice(0, 105);
}

function getCopy(role: AppRole | undefined): MessagingCopy {
  if (role && messagingCopy[role]) return messagingCopy[role]!;
  return {
    heading: 'Work messages',
    description: 'Coordinate with the school colleagues available to your role.',
    contactHeading: 'Find a school colleague',
    contactHelp: 'Only contacts permitted for your school role are listed.',
    emptyTitle: 'No conversations yet',
    emptyDetail: 'Start a private conversation with an authorized school colleague.',
  };
}

export function MessagingPage() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.school_id;
  const role = activeMembership?.role;
  const copy = getCopy(role);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [activeConversation, setActiveConversation] = useState('');
  const [selectedRecipient, setSelectedRecipient] = useState('');
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [attachmentsEnabled, setAttachmentsEnabled] = useState(true);
  const [moduleEnabled, setModuleEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [threadSearch, setThreadSearch] = useState('');
  const [contactSearch, setContactSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [mobileConversationOpen, setMobileConversationOpen] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);
  const scrollToBottomRef = useRef(false);
  const previousScrollHeightRef = useRef<number | null>(null);
  const messageLoadRequestRef = useRef(0);

  const activeThread = conversations.find((item) => item.conversation_id === activeConversation) ?? null;
  const unreadTotal = conversations.reduce((total, thread) => total + thread.unread_count, 0);
  const attachmentsByMessage = useMemo(() => {
    const grouped = new Map<string, Attachment[]>();
    for (const attachment of attachments) {
      grouped.set(attachment.message_id, [...(grouped.get(attachment.message_id) ?? []), attachment]);
    }
    return grouped;
  }, [attachments]);
  const filteredThreads = useMemo(() => {
    const normalized = threadSearch.trim().toLocaleLowerCase();
    return conversations.filter((thread) => (!unreadOnly || thread.unread_count > 0)
      && (!normalized || `${thread.other_display_name} ${roleNames[thread.other_role]} ${thread.last_message ?? ''}`
        .toLocaleLowerCase().includes(normalized)));
  }, [conversations, threadSearch, unreadOnly]);
  const filteredRecipients = useMemo(() => {
    const normalized = contactSearch.trim().toLocaleLowerCase();
    return recipients.filter((recipient) => !normalized
      || `${recipient.display_name} ${roleNames[recipient.role]}`.toLocaleLowerCase().includes(normalized));
  }, [contactSearch, recipients]);

  const loadThreads = useCallback(async () => {
    if (!schoolId) {
      setLoading(false);
      return;
    }
    setError('');
    try {
      const client = requireSupabase();
      const [
        { data: threadData, error: threadError },
        { data: recipientData, error: recipientError },
        { data: settingData, error: settingError },
      ] = await Promise.all([
        client.rpc('list_direct_conversations', { target_school: schoolId }),
        client.rpc('list_message_recipients', { target_school: schoolId }),
        client.rpc('get_messaging_settings', { target_school: schoolId }),
      ]);
      if (threadError) throw threadError;
      if (recipientError) throw recipientError;
      if (settingError) throw settingError;
      const nextThreads = (threadData ?? []) as Conversation[];
      const settings = settingData?.[0] as { module_messaging: boolean; messaging_attachments: boolean } | undefined;
      if (!settings) throw new Error('Your messaging access could not be confirmed for this school. Refresh your school membership and try again.');
      setConversations(nextThreads);
      setRecipients((recipientData ?? []) as Recipient[]);
      setModuleEnabled(settings.module_messaging);
      setAttachmentsEnabled(settings.messaging_attachments);
      setActiveConversation((current) => current && nextThreads.some((thread) => thread.conversation_id === current)
        ? current
        : (nextThreads[0]?.conversation_id ?? ''));
      if (settings && !settings.module_messaging) setMessages([]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load your school inbox.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [schoolId]);

  const loadMessagePage = useCallback(async (beforeMessage: string | null = null) => {
    const requestId = ++messageLoadRequestRef.current;
    if (!schoolId || !activeConversation) {
      setMessages([]);
      setAttachments([]);
      setHasOlderMessages(false);
      return;
    }
    if (beforeMessage) setLoadingOlder(true);
    else setLoadingMessages(true);
    try {
      const client = requireSupabase();
      const { data: messageData, error: messageError } = await client.rpc('list_conversation_messages', {
        target_conversation: activeConversation,
        target_page_size: PAGE_SIZE,
        before_message: beforeMessage,
      });
      if (messageError) throw messageError;
      const page = (messageData ?? []) as Message[];
      const messageIds = page.map((message) => message.id);
      let pageAttachments: Attachment[] = [];
      if (messageIds.length) {
        const { data: attachmentData, error: attachmentError } = await client
          .from('message_attachments')
          .select('id, message_id, file_name, storage_path, content_type, file_size')
          .eq('school_id', schoolId)
          .in('message_id', messageIds);
        if (attachmentError) throw attachmentError;
        pageAttachments = (attachmentData ?? []) as Attachment[];
      }
      if (requestId !== messageLoadRequestRef.current) return;
      setHasOlderMessages(page.length === PAGE_SIZE);

      if (beforeMessage) {
        previousScrollHeightRef.current = historyRef.current?.scrollHeight ?? null;
        setMessages((current) => {
          const knownIds = new Set(current.map((message) => message.id));
          return [...page.filter((message) => !knownIds.has(message.id)), ...current];
        });
        setAttachments((current) => {
          const knownIds = new Set(current.map((attachment) => attachment.id));
          return [...pageAttachments.filter((attachment) => !knownIds.has(attachment.id)), ...current];
        });
      } else {
        setMessages(page);
        setAttachments(pageAttachments);
        scrollToBottomRef.current = true;
        const { error: readError } = await client.rpc('mark_conversation_read', {
          target_conversation: activeConversation,
        });
        if (readError) throw readError;
        if (requestId !== messageLoadRequestRef.current) return;
        setConversations((current) => current.map((thread) => thread.conversation_id === activeConversation
          ? { ...thread, unread_count: 0 }
          : thread));
      }
    } catch (loadError) {
      if (requestId === messageLoadRequestRef.current) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load this conversation.');
      }
    } finally {
      if (requestId === messageLoadRequestRef.current) {
        setLoadingMessages(false);
        setLoadingOlder(false);
      }
    }
  }, [activeConversation, schoolId]);

  useEffect(() => {
    setActiveConversation('');
    setSelectedRecipient('');
    setConversations([]);
    setRecipients([]);
    setMessages([]);
    setAttachments([]);
    setDraft('');
    setFile(null);
    setError('');
    setNotice('');
    setModuleEnabled(true);
    setLoading(true);
    setMobileConversationOpen(false);
    void loadThreads();
  }, [loadThreads, schoolId]);

  useEffect(() => { void loadMessagePage(); }, [loadMessagePage]);

  useEffect(() => {
    if (!schoolId || !moduleEnabled) return;
    const client = requireSupabase();
    const channel = client.channel(`school-messages-${schoolId}-${user?.id ?? 'member'}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `school_id=eq.${schoolId}`,
      }, (payload) => {
        const conversationId = String(payload.new.conversation_id ?? '');
        void loadThreads();
        if (conversationId === activeConversation) void loadMessagePage();
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [activeConversation, loadMessagePage, loadThreads, moduleEnabled, schoolId, user?.id]);

  useEffect(() => {
    if (!historyRef.current) return;
    if (previousScrollHeightRef.current !== null) {
      const previousHeight = previousScrollHeightRef.current;
      historyRef.current.scrollTop += historyRef.current.scrollHeight - previousHeight;
      previousScrollHeightRef.current = null;
    } else if (scrollToBottomRef.current) {
      historyRef.current.scrollTop = historyRef.current.scrollHeight;
      scrollToBottomRef.current = false;
    }
  }, [messages]);

  async function beginConversation(recipientId: string) {
    if (!schoolId || !recipientId) return;
    setError('');
    setNotice('');
    try {
      const { data, error: startError } = await requireSupabase().rpc('start_direct_conversation', {
        target_school: schoolId,
        target_profile: recipientId,
      });
      if (startError) throw startError;
      setActiveConversation(data as string);
      setSelectedRecipient('');
      setContactSearch('');
      setComposeOpen(false);
      setMobileConversationOpen(true);
      await loadThreads();
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Could not open this conversation.');
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !activeConversation || !user || (!draft.trim() && !file) || sending) return;
    setSending(true);
    setError('');
    setNotice('');
    let uploadedPath: string | null = null;
    try {
      const client = requireSupabase();
      if (file) {
        if (file.size < 1 || file.size > MAX_FILE_SIZE || file.name.length > 200) {
          throw new Error('Choose a file smaller than 10 MB with a filename under 200 characters.');
        }
        if (!ALLOWED_FILE_TYPES.has(file.type)) {
          throw new Error('Choose a PDF, JPG, PNG, TXT, DOC or DOCX file.');
        }
        const path = `${schoolId}/${activeConversation}/${user.id}/${crypto.randomUUID()}`;
        const { error: uploadError } = await client.storage.from('message-attachments').upload(path, file, {
          contentType: file.type,
          upsert: false,
        });
        if (uploadError) throw uploadError;
        uploadedPath = path;
        const { error: messageError } = await client.rpc('send_message_with_attachment', {
          target_school: schoolId,
          target_conversation: activeConversation,
          message_body: draft.trim(),
          target_file_name: file.name,
          target_storage_path: path,
          target_content_type: file.type,
          target_file_size: file.size,
        });
        if (messageError) throw messageError;
      } else {
        const { error: messageError } = await client.rpc('send_direct_message', {
          target_school: schoolId,
          target_conversation: activeConversation,
          message_body: draft.trim(),
        });
        if (messageError) throw messageError;
      }
      setDraft('');
      setFile(null);
      setNotice('Message sent.');
      await Promise.all([loadMessagePage(), loadThreads()]);
    } catch (sendError) {
      if (uploadedPath) {
        const { error: cleanupError } = await requireSupabase().storage.from('message-attachments').remove([uploadedPath]);
        if (cleanupError) console.error('Unable to remove an unlinked message attachment.', cleanupError);
      }
      setError(sendError instanceof Error ? sendError.message : 'Could not send this message.');
    } finally {
      setSending(false);
    }
  }

  async function downloadAttachment(attachment: Attachment) {
    setError('');
    try {
      const { data, error: linkError } = await requireSupabase()
        .storage.from('message-attachments').createSignedUrl(attachment.storage_path, 60);
      if (linkError) throw linkError;
      const response = await fetch(data.signedUrl);
      if (!response.ok) throw new Error(`The attachment could not be downloaded (HTTP ${response.status}).`);
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = attachment.file_name;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Could not download this attachment.');
    }
  }

  async function refreshInbox() {
    setRefreshing(true);
    await loadThreads();
    if (activeConversation) await loadMessagePage();
  }

  async function handleLoadOlder() {
    const oldestMessage = messages[0];
    if (oldestMessage && !loadingOlder) await loadMessagePage(oldestMessage.id);
  }

  if (loading) return <LoadingState label={role === 'student' ? 'Loading your messages…' : 'Loading your school inbox…'} />;

  return (
    <div className="page-stack messaging-page">
      <header className="page-heading messaging-page-heading">
        <div>
          <span className="eyebrow">{role === 'student' ? 'Your school' : role === 'parent' ? 'Family inbox' : 'Communication'}</span>
          <h1>{copy.heading}</h1>
          <p>{copy.description}</p>
        </div>
        <div className="messaging-heading-actions">
          <span className="messaging-inbox-total"><Inbox size={16} />{unreadTotal ? `${unreadTotal} unread` : 'Inbox up to date'}</span>
          <button className="button button-quiet" type="button" onClick={() => void refreshInbox()} disabled={refreshing}>
            <RefreshCw size={16} className={refreshing ? 'spin' : undefined} />Refresh
          </button>
        </div>
      </header>
      {error && <ErrorState message={error} />}
      {notice && <div className="messaging-notice" role="status">{notice}</div>}
      {!moduleEnabled
        ? <section className="content-card messaging-disabled">
          <MessageCircle size={23} />
          <h2>Messaging is turned off</h2>
          <p>Your school administrator has paused private messages. You can return when the service is available.</p>
        </section>
        : <div className={`messaging-layout${mobileConversationOpen ? ' show-conversation' : ''}`}>
          <aside className="content-card messaging-sidebar" aria-label="Message inbox">
            <div className="messaging-sidebar-header">
              <div><span className="eyebrow">Your inbox</span><h2>Conversations</h2></div>
              <span className="messaging-inbox-count">{conversations.length}</span>
            </div>
            <div className="messaging-inbox-tools">
              <label className="messaging-search">
                <Search size={16} aria-hidden="true" />
                <span className="visually-hidden">Search conversations</span>
                <input value={threadSearch} onChange={(event) => setThreadSearch(event.target.value)} placeholder="Search conversations" />
                {threadSearch && <button type="button" aria-label="Clear conversation search" onClick={() => setThreadSearch('')}><X size={15} /></button>}
              </label>
              <div className="messaging-list-actions">
                <div className="messaging-filter-tabs" role="group" aria-label="Filter conversations">
                  <button type="button" className={!unreadOnly ? 'active' : ''} aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>All</button>
                  <button type="button" className={unreadOnly ? 'active' : ''} aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>Unread{unreadTotal > 0 ? ` · ${unreadTotal}` : ''}</button>
                </div>
                <button className="button button-primary messaging-new-button" type="button" onClick={() => {
                  setComposeOpen((open) => !open);
                  setSelectedRecipient('');
                  setContactSearch('');
                }}>
                  {composeOpen ? <X size={15} /> : <Plus size={15} />}{composeOpen ? 'Close' : 'New message'}
                </button>
              </div>
            </div>
            {composeOpen && <section className="messaging-contact-picker" aria-label="Start a conversation">
              <h3>{copy.contactHeading}</h3>
              <p>{copy.contactHelp}</p>
              <label className="messaging-search messaging-contact-search">
                <Search size={15} aria-hidden="true" />
                <span className="visually-hidden">Search authorized contacts</span>
                <input value={contactSearch} onChange={(event) => setContactSearch(event.target.value)} placeholder="Search by name or role" />
              </label>
              <div className="messaging-contact-list">
                {filteredRecipients.length
                  ? filteredRecipients.slice(0, 30).map((recipient) => <button
                    type="button"
                    key={recipient.profile_id}
                    className={`messaging-contact${selectedRecipient === recipient.profile_id ? ' selected' : ''}`}
                    aria-pressed={selectedRecipient === recipient.profile_id}
                    onClick={() => setSelectedRecipient(recipient.profile_id)}
                  >
                    <span className="messaging-avatar">{initials(recipient.display_name)}</span>
                    <span><strong>{recipient.display_name}</strong><small>{roleNames[recipient.role]}</small></span>
                    {selectedRecipient === recipient.profile_id && <CheckCheck size={16} />}
                  </button>)
                  : <p className="messaging-no-contacts">{recipients.length ? 'No authorized contacts match your search.' : 'No additional contacts are available for your role.'}</p>}
              </div>
              {filteredRecipients.length > 30 && <p className="messaging-contact-limit">Type a name to narrow the contact list.</p>}
              <button className="button button-primary messaging-open-contact" type="button" disabled={!selectedRecipient} onClick={() => void beginConversation(selectedRecipient)}>
                <MessageCircle size={15} />Open conversation
              </button>
            </section>}
            <div className="messaging-thread-list">
              {filteredThreads.length
                ? filteredThreads.map((thread) => <button
                  type="button"
                  key={thread.conversation_id}
                  className={`messaging-thread${activeConversation === thread.conversation_id ? ' active' : ''}${thread.unread_count > 0 ? ' unread' : ''}`}
                  aria-pressed={activeConversation === thread.conversation_id}
                  onClick={() => {
                    setActiveConversation(thread.conversation_id);
                    setMobileConversationOpen(true);
                  }}
                >
                  <span className="messaging-avatar">{initials(thread.other_display_name)}</span>
                  <span className="messaging-thread-content">
                    <span className="messaging-thread-top"><strong>{thread.other_display_name}</strong><time>{formatThreadDate(thread.last_message_at)}</time></span>
                    <span className="messaging-thread-role">{roleNames[thread.other_role]}</span>
                    <span className="messaging-thread-preview">{displayPreview(thread.last_message)}</span>
                  </span>
                  {thread.unread_count > 0 && <span className="messaging-unread" aria-label={`${thread.unread_count} unread messages`}>{thread.unread_count > 99 ? '99+' : thread.unread_count}</span>}
                </button>)
                : <div className="messaging-list-empty">
                  <MessageCircle size={20} />
                  <strong>{unreadOnly ? 'No unread messages' : threadSearch ? 'No matching conversations' : 'Your inbox is empty'}</strong>
                  <span>{unreadOnly ? 'You’re caught up.' : threadSearch ? 'Try another name or phrase.' : 'Start a conversation with an authorized contact.'}</span>
                </div>}
            </div>
          </aside>

          <section className="content-card messaging-conversation" aria-label="Conversation">
            {activeThread ? <>
              <header className="messaging-conversation-header">
                <button className="icon-button messaging-back-button" type="button" aria-label="Back to conversations" onClick={() => setMobileConversationOpen(false)}><ArrowLeft size={18} /></button>
                <span className="messaging-avatar">{initials(activeThread.other_display_name)}</span>
                <div>
                  <h2>{activeThread.other_display_name}</h2>
                  <span>{roleNames[activeThread.other_role]} · Private conversation</span>
                </div>
              </header>
              <div className="messaging-history" aria-live="polite" ref={historyRef}>
                {hasOlderMessages && <button type="button" className="messaging-load-older" onClick={() => void handleLoadOlder()} disabled={loadingOlder}>
                  <ArrowDownLeft size={15} />{loadingOlder ? 'Loading earlier messages…' : 'Load earlier messages'}
                </button>}
                {loadingMessages && !messages.length
                  ? <LoadingState label="Loading conversation…" />
                  : messages.length === 0
                    ? <div className="messaging-first-message">
                      <span className="messaging-first-message-icon"><MessageCircle size={22} /></span>
                      <strong>Start a conversation with {activeThread.other_display_name.split(' ')[0]}</strong>
                      <p>Your messages are private to the participants in this school conversation.</p>
                    </div>
                    : messages.map((message) => <article className={`message-bubble${message.sender_id === user?.id ? ' own' : ''}`} key={message.id}>
                      {message.sender_id !== user?.id && <span className="message-sender">{activeThread.other_display_name}</span>}
                      {message.body && <p>{message.body}</p>}
                      {(attachmentsByMessage.get(message.id) ?? []).map((attachment) => <button className="message-attachment" key={attachment.id} type="button" onClick={() => void downloadAttachment(attachment)}>
                        <FileText size={16} /><span>{attachment.file_name}</span><small>{Math.max(1, Math.ceil(attachment.file_size / 1024))} KB</small><Download size={14} />
                      </button>)}
                      <time>{formatDate(message.created_at)}{message.sender_id === user?.id ? ` · ${activeThread.other_last_read_at && message.created_at <= activeThread.other_last_read_at ? 'Read' : 'Sent'}` : ''}</time>
                    </article>)}
              </div>
              <form className="messaging-compose" onSubmit={(event) => void sendMessage(event)}>
                {file && <div className="messaging-file-preview"><Paperclip size={15} /><span>{file.name} · {(file.size / 1024).toFixed(0)} KB</span><button type="button" aria-label="Remove attachment" onClick={() => setFile(null)}><X size={15} /></button></div>}
                <label className="messaging-compose-input">
                  <span className="visually-hidden">Write a message</span>
                  <textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={10000} rows={2} placeholder="Write a message…" />
                </label>
                <div className="messaging-compose-footer">
                  <span className="messaging-compose-help">{draft.length}/10,000 · Only conversation members can read these messages</span>
                  <div className="messaging-compose-actions">
                    {attachmentsEnabled && <label className="icon-button messaging-attach-button" title="Attach a file">
                      <Paperclip size={18} /><span className="visually-hidden">Attach a file</span>
                      <input type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.txt,.doc,.docx" onChange={(event) => {
                        const nextFile = event.target.files?.[0] ?? null;
                        if (nextFile && nextFile.size > MAX_FILE_SIZE) {
                          setError('Attachments must be no larger than 10 MB.');
                          event.target.value = '';
                          return;
                        }
                        setError('');
                        setFile(nextFile);
                        event.target.value = '';
                      }} />
                    </label>}
                    <button className="button button-primary messaging-send-button" type="submit" disabled={sending || (!draft.trim() && !file)}>
                      <Send size={15} />{sending ? 'Sending…' : 'Send'}
                    </button>
                  </div>
                </div>
              </form>
            </> : <div className="messaging-conversation-empty">
              <span className="messaging-empty-mark"><MessageCircle size={26} /></span>
              <h2>{copy.emptyTitle}</h2>
              <p>{copy.emptyDetail}</p>
              {conversations.length > 0 && <span className="messaging-empty-hint">Choose a conversation from your inbox.</span>}
            </div>}
          </section>
        </div>}
    </div>
  );
}
