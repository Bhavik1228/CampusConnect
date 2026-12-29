import { useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, BookCopy, BookMarked, BookOpenCheck, BookOpenText, CalendarDays, Check, ChevronDown, ClipboardList, Globe,
  ChevronLeft, ClipboardCheck, GraduationCap, LayoutDashboard, LogOut, Menu,
  Settings, UsersRound, X, CalendarClock, CircleDollarSign, UserRoundPlus,
  Award, BellRing, BriefcaseBusiness, Building2, FileBadge2, FileStack, FileText, HeartPulse, ClipboardPlus, Search, Library, Truck, Wallet, ShieldAlert, Headphones,
  MessageCircle, Megaphone, ShieldCheck, LifeBuoy, RotateCcw,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePlatformBranding } from '../contexts/PlatformBrandingContext';
import { ErrorState, LoadingState } from './Feedback';
import type { AppRole } from '../types/database';
import { requireSupabase } from '../lib/supabase';
import { CommandPalette, openCommandPalette } from './CommandPalette';
import { NewYearNotificationBanner } from './NewYearExperience';
import { NewYearThemeToggle } from './NewYearExperience';
import { isNewYearExperienceActive } from '../lib/new-year';

type NavigationItem = { to: string; label: string; icon: LucideIcon; roles?: AppRole[]; module?: string };
type NavigationGroup = { id: string; title: string; icon: LucideIcon; items: NavigationItem[] };

function normalizePerformanceRoute(path: string) {
  return path
    .split('/')
    .map((segment) => (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(segment) || segment.length >= 24 ? ':id' : segment))
    .join('/')
    .slice(0, 160) || '/workspace';
}

const dashboardItem: NavigationItem = { to: '/dashboard', label: 'Overview', icon: LayoutDashboard };
const accountSecurityItem: NavigationItem = { to: '/account-security', label: 'Account security', icon: ShieldCheck };
const supportItem: NavigationItem = { to: '/support', label: 'Support Bot', icon: LifeBuoy };
const draftDemoItem: NavigationItem = { to: '/draft-recovery-demo', label: 'Draft recovery demo', icon: RotateCcw };
const navigation: NavigationGroup[] = [
  { id: 'academics', title: 'Academics', icon: CalendarDays, items: [
    { to: '/academic-planning', label: 'Academic planning', icon: CalendarDays, roles: ['school_admin', 'academic_coordinator'] },
    { to: '/timetable', label: 'Timetable', icon: CalendarClock, module: 'module_timetable' },
    { to: '/announcements', label: 'Announcements', icon: BellRing, module: 'module_announcements' },
    { to: '/attendance', label: 'Attendance', icon: ClipboardCheck, module: 'module_attendance' },
    { to: '/classes', label: 'Classes & groups', icon: UsersRound },
    { to: '/subjects', label: 'Subjects', icon: BookMarked },
    { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  ] },
  { id: 'productivity', title: 'Productivity', icon: CalendarClock, items: [
    { to: '/productivity', label: 'Productivity workspace', icon: CalendarClock },
    { to: '/academic-planner?tab=academic', label: 'Academic planner', icon: CalendarDays, roles: ['school_admin','academic_coordinator'] },
    { to: '/school-goals?tab=goals', label: 'School goals', icon: Award, roles: ['school_admin','academic_coordinator'] },
    { to: '/personal-goals?tab=personal', label: 'Personal goals', icon: Award, roles: ['school_admin','academic_coordinator','teacher','hr_staff_administrator'] },
    { to: '/deadline-tracker?tab=deadlines', label: 'Deadline tracker', icon: CalendarClock },
    { to: '/staff-task-board?tab=tasks', label: 'Staff task board', icon: ClipboardList },
    { to: '/budget-planner?tab=budget', label: 'Budget planner', icon: CircleDollarSign, roles: ['school_admin','finance_manager','accountant','bursar','cashier'] },
  ] },
  { id: 'people', title: 'People', icon: UsersRound, items: [
    { to: '/students', label: 'Students', icon: GraduationCap },
    { to: '/parent-access', label: 'Parent access', icon: UserRoundPlus, roles: ['school_admin'] },
    { to: '/admissions', label: 'Admissions & enrolment', icon: UserRoundPlus, roles: ['school_admin', 'admissions_officer'], module: 'module_admissions' },
    { to: '/admissions/scheduling', label: 'Interview scheduling', icon: CalendarClock, roles: ['school_admin', 'admissions_officer'], module: 'module_admissions' },
    { to: '/staff', label: 'Staff & teachers', icon: BriefcaseBusiness, roles: ['school_admin', 'academic_coordinator', 'teacher', 'hr_staff_administrator'] },
    { to: '/staff-credentials', label: 'Staff login credentials', icon: FileBadge2, roles: ['school_admin'] },
  ] },
  { id: 'finance', title: 'Finance', icon: CircleDollarSign, items: [
    { to: '/finance', label: 'Student fees', icon: CircleDollarSign, roles: ['finance_manager', 'accountant', 'bursar', 'cashier', 'auditor'], module: 'module_finance' },
    { to: '/staff', label: 'Accounting & specialist staff', icon: UserRoundPlus, roles: ['school_admin'], module: 'module_finance' },
  ] },
  { id: 'learning-library', title: 'Learning & Library', icon: Library, items: [
    { to: '/learning', label: 'Learning', icon: BookOpenText, module: 'module_learning' },
    { to: '/courses-lessons', label: 'Courses & lessons', icon: Library, module: 'module_learning' },
    { to: '/learning-materials', label: 'Learning materials', icon: FileStack, module: 'module_learning' },
    { to: '/curriculum-intelligence', label: 'Curriculum intelligence', icon: BookOpenCheck, roles: ['school_admin', 'academic_coordinator', 'teacher'], module: 'module_learning' },
    { to: '/assignments', label: 'Assignments & homework', icon: ClipboardList, roles: ['school_admin', 'academic_coordinator', 'teacher', 'student', 'parent'], module: 'module_assignments' },
    { to: '/grades-results', label: 'Grades & results', icon: Award, roles: ['school_admin', 'academic_coordinator', 'teacher', 'student', 'parent'], module: 'module_assessment_results' },
    { to: '/library', label: 'Library', icon: BookCopy, roles: ['school_admin', 'academic_coordinator', 'librarian', 'teacher'], module: 'module_library' },
  ] },
  { id: 'student-life', title: 'Student Life', icon: HeartPulse, items: [
    { to: '/behaviour', label: 'Behaviour management', icon: ShieldCheck, roles: ['school_admin', 'academic_coordinator', 'teacher', 'librarian', 'secretary', 'hr_staff_administrator', 'safeguarding_officer'] },
    { to: '/behaviour/my', label: 'My behaviour', icon: Award, roles: ['parent', 'student'] },
    { to: '/health', label: 'Health', icon: HeartPulse, roles: ['nurse', 'doctor'], module: 'module_health' },
  ] },
  { id: 'school-operations', title: 'School Operations', icon: BriefcaseBusiness, items: [
    { to: '/admin-workflows', label: 'Administrative workflows', icon: BriefcaseBusiness, roles: ['school_admin', 'transport_manager', 'facilities_manager', 'it_support_technician', 'safeguarding_officer', 'procurement_officer', 'compliance_audit_officer'] },
    { to: '/transport', label: 'Transport', icon: Truck, roles: ['transport_manager'], module: 'module_transport' },
    { to: '/facilities', label: 'Facilities', icon: Building2, roles: ['facilities_manager'] },
    { to: '/procurement', label: 'Procurement', icon: Wallet, roles: ['procurement_officer'] },
    { to: '/safeguarding', label: 'Safeguarding', icon: ShieldAlert, roles: ['school_admin', 'safeguarding_officer'] },
    { to: '/it-support', label: 'IT support', icon: Headphones, roles: ['it_support_technician'] },
    { to: '/compliance', label: 'Compliance', icon: ShieldCheck, roles: ['compliance_audit_officer', 'auditor'] },
    { to: '/visitors', label: 'Visitors', icon: ClipboardPlus, roles: ['secretary'], module: 'module_visitors' },
  ] },
  { id: 'website-communication', title: 'Website & Communication', icon: Globe, items: [
    { to: '/website-management', label: 'Website content', icon: Globe, roles: ['website_editor', 'website_publisher'] },
    { to: '/communications', label: 'Communications', icon: MessageCircle, roles: ['school_admin'] },
    { to: '/family-communications', label: 'Family communications', icon: Megaphone, roles: ['school_admin', 'academic_coordinator', 'parent'], module: 'module_messaging' },
    { to: '/messaging', label: 'Messages', icon: MessageCircle, module: 'module_messaging' },
  ] },
  { id: 'administration', title: 'Administration', icon: Settings, items: [
    { to: '/school-data', label: 'School data dashboard', icon: Activity, roles: ['school_admin', 'academic_coordinator', 'auditor'] },
    { to: '/setup-health', label: 'Setup & data health', icon: Activity, roles: ['school_admin', 'academic_coordinator'] },
    { to: '/reports', label: 'Reports', icon: FileText, roles: ['school_admin', 'academic_coordinator', 'auditor'], module: 'module_reports' },
    { to: '/permissions', label: 'Roles & permissions', icon: ShieldCheck, roles: ['school_admin'] },
    { to: '/audit-log', label: 'Audit log', icon: ShieldCheck, roles: ['school_admin', 'auditor', 'compliance_audit_officer'] },
    { to: '/new-year', label: 'New Year 2027', icon: Award, roles: ['school_admin'] },
    { to: '/new-year-achievements', label: 'Achievements & memories', icon: Award, roles: ['school_admin','teacher','student','parent'] },
    { to: '/wrapped', label: 'Wrapped 2026', icon: Award, roles: ['school_admin'] },
    { to: '/readiness-2027', label: '2027 Readiness Centre', icon: ClipboardCheck, roles: ['school_admin'] },
  ] },
];

const teacherNavigationPaths = new Set([
  '/timetable', '/classes', '/subjects', '/attendance', '/grades-results', '/calendar', '/library',
  '/learning', '/assignments', '/courses-lessons', '/learning-materials', '/curriculum-intelligence', '/messaging', '/behaviour', '/wrapped',
  '/personal-goals', '/deadline-tracker', '/staff-task-board', '/new-year-achievements',
]);
const teacherNavigationLabels: Record<string, string> = {
  '/timetable': 'My timetable',
  '/classes': 'My classes',
  '/subjects': 'My subjects',
  '/learning': 'Assessments',
  '/assignments': 'Assignments',
};
const teacherNavigationGroupTitles: Record<string, string> = {
  'learning-library': 'Learning',
  'website-communication': 'Communication',
};
const studentNavigation: NavigationGroup[] = [
  { id: 'my-day', title: 'My day', icon: CalendarDays, items: [
    { to: '/timetable', label: 'My timetable', icon: CalendarClock },
    { to: '/attendance', label: 'My attendance', icon: ClipboardCheck },
    { to: '/calendar', label: 'School calendar', icon: CalendarDays },
    { to: '/announcements', label: 'Announcements', icon: BellRing, module: 'module_announcements' },
  ] },
  { id: 'learning', title: 'Learning', icon: BookOpenText, items: [
    { to: '/courses-lessons', label: 'Courses & lessons', icon: Library, module: 'module_learning' },
    { to: '/learning-materials', label: 'Learning materials', icon: FileStack, module: 'module_learning' },
    { to: '/assignments', label: 'Assignments', icon: ClipboardList, module: 'module_assignments' },
    { to: '/grades-results', label: 'Published results', icon: Award, module: 'module_assessment_results' },
  ] },
  { id: 'my-school', title: 'My school', icon: UsersRound, items: [
    { to: '/my-profile', label: 'My profile', icon: UsersRound },
    { to: '/update-centre', label: 'Update Centre', icon: BellRing },
    { to: '/wrapped', label: 'Wrapped 2026', icon: Award },
    { to: '/new-year-achievements', label: 'Achievements & memories', icon: Award },
  ] },
  { id: 'student-services', title: 'Services', icon: LifeBuoy, items: [
    { to: '/behaviour/my', label: 'Behaviour & achievements', icon: Award },
    { to: '/library', label: 'Library', icon: Library, module: 'module_library' },
    { to: '/messaging', label: 'Messages', icon: MessageCircle, module: 'module_messaging' },
  ] },
];

const pageNames: Record<string, string> = {
  '/dashboard': 'Overview', '/students': 'Students', '/admissions': 'Admissions & enrolment', '/teachers': 'Teachers', '/staff': 'Staff & teachers', '/staff-credentials': 'Staff login credentials',
  '/communications': 'Communications',
  '/guardian-contact-verification': 'Guardian contact verification',
  '/parent-access': 'Parent access',
  '/classes': 'Classes', '/subjects': 'Subjects', '/timetable': 'Timetable', '/attendance': 'Attendance',
  '/learning': 'Learning', '/courses-lessons': 'Courses & lessons', '/learning-materials': 'Learning materials', '/curriculum-intelligence': 'Curriculum intelligence', '/assignments': 'Assignments & homework', '/grades-results': 'Grades & results', '/calendar': 'Calendar', '/settings': 'Settings',
  '/past-paper-pipeline': 'Past-paper pipeline',
  '/finance': 'Student fees', '/accounting-staff': 'Accounting & specialist staff',
  '/website-management': 'Website content', '/admin-workflows': 'Administrative workflows',
  '/admissions/scheduling': 'Interview scheduling',
  '/family-communications': 'Family communications',
  '/school-data': 'School data dashboard',
  '/account-security': 'Account security',
  '/permissions': 'Roles & permissions',
  '/setup-health': 'Setup & Data Health',
  '/academic-planning': 'Academic planning',
  '/productivity': 'Productivity workspace',
  '/academic-planner': 'Academic planner',
  '/school-goals': 'School goals',
  '/personal-goals': 'Personal goals',
  '/deadline-tracker': 'Deadline tracker',
  '/staff-task-board': 'Staff task board',
  '/budget-planner': 'Budget planner',
  '/messaging': 'Messages', '/audit-log': 'Audit log', '/behaviour': 'Behaviour management',
  '/behaviour/my': 'My behaviour',
  '/my-profile': 'My profile',
  '/update-centre': 'Update Centre',
  '/wrapped': 'Wrapped 2026',
  '/new-year-achievements': 'Achievements & memories',
  '/readiness-2027': '2027 Readiness Centre',
  '/student-credentials': 'Student portal accounts',
  '/support': 'Support Bot',
  '/draft-recovery-demo': 'Draft recovery demo',
  '/library': 'Library', '/health': 'Student health', '/health/report': 'Health report', '/visitors': 'Visitor management',
  '/behaviour/report': 'Behaviour report',
};

export function AppShell() {
  const { activeMembership, memberships, selectSchool, signOut, user } = useAuth();
  const { platformName, logoUrl, maintenanceNotice } = usePlatformBranding();
  const brandName = isNewYearExperienceActive() ? 'Campus Connect 2027' : platformName;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [expandedNavigationGroups, setExpandedNavigationGroups] = useState<string[]>([]);
  const [loadedSidebarPreferenceKey, setLoadedSidebarPreferenceKey] = useState('');
  const [schoolMenuOpen, setSchoolMenuOpen] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [isHeadOfDepartment, setIsHeadOfDepartment] = useState(false);
  const [modules, setModules] = useState<Record<string, boolean> | null>(null);
  const [permissionSummary, setPermissionSummary] = useState<Record<string, Record<string, boolean>> | null>(null);
  const [modulesError, setModulesError] = useState('');
  const [maintenance, setMaintenance] = useState<{ active: boolean; scope: string | null; read_only: boolean; notice: string; ends_at: string | null; emergency: boolean } | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const performanceRoute = useRef(normalizePerformanceRoute(location.pathname));
  const performanceSessionId = useRef(crypto.randomUUID());
  performanceRoute.current = normalizePerformanceRoute(location.pathname);
  const sidebarPreferenceKey = `campus-connect-sidebar:${user?.id ?? 'anonymous'}:${activeMembership?.school_id ?? 'no-school'}`;
  const isHealthcareRole = activeMembership?.role === 'nurse' || activeMembership?.role === 'doctor';
  const isSecretaryRole = activeMembership?.role === 'secretary';
  const isRestrictedRole = isHealthcareRole || isSecretaryRole;
  const limitedRolePaths: Partial<Record<AppRole, string[]>> = {
    student: [
      '/dashboard', '/timetable', '/attendance', '/calendar', '/announcements',
      '/courses-lessons', '/learning-materials', '/assignments', '/grades-results',
      '/my-profile', '/behaviour/my', '/library', '/messaging',
      '/change-temporary-password', '/account-security', '/wrapped',
    ],
    auditor: ['/dashboard', '/school-data', '/finance', '/audit-log', '/account-security'],
    librarian: ['/dashboard', '/library', '/behaviour', '/account-security'],
    accounts_payable_officer: ['/dashboard', '/account-security'],
    website_editor: ['/dashboard', '/website-management', '/account-security'],
    website_publisher: ['/dashboard', '/website-management', '/account-security'],
    admissions_officer: ['/dashboard', '/admissions', '/admissions/scheduling', '/account-security'],
    hr_staff_administrator: ['/dashboard', '/staff', '/behaviour', '/account-security'],
    transport_manager: ['/dashboard', '/admin-workflows', '/account-security'],
    facilities_manager: ['/dashboard', '/admin-workflows', '/account-security'],
    it_support_technician: ['/dashboard', '/admin-workflows', '/account-security'],
    safeguarding_officer: ['/dashboard', '/admin-workflows', '/behaviour', '/account-security'],
    procurement_officer: ['/dashboard', '/admin-workflows', '/account-security'],
    compliance_audit_officer: ['/dashboard', '/admin-workflows', '/audit-log', '/account-security'],
  };
  const rolePaths = limitedRolePaths[activeMembership?.role ?? 'student'];
  const isLimitedRole = rolePaths !== undefined;
  const title = pageNames[location.pathname]
    ?? (location.pathname.startsWith('/health/report/') ? 'Health report'
      : location.pathname.startsWith('/behaviour/report/') ? 'Behaviour report'
        : location.pathname.startsWith('/visitors/verify/') ? 'Badge verification' : 'Workspace');
  const modulePath = location.pathname.startsWith('/admissions/scheduling')
    ? '/admissions'
    : location.pathname === '/past-paper-pipeline'
    ? '/learning'
    : location.pathname.startsWith('/health/report/')
    ? '/health'
    : location.pathname.startsWith('/behaviour/report/')
    ? '/behaviour'
    : location.pathname.startsWith('/visitors/verify/') ? '/visitors' : location.pathname;
  const communicationsTab = new URLSearchParams(location.search).get('tab');
  const policyPath = modulePath === '/communications'
    ? communicationsTab === 'guardian-contacts'
      ? '/guardian-contact-verification'
      : communicationsTab === 'family'
        ? '/family-communications'
        : '/announcements'
    : modulePath;
  const isHealthRoute = modulePath === '/health';
  const setupHealthReturn = location.state && typeof location.state === 'object'
    && 'setupHealthReturn' in location.state
    && location.state.setupHealthReturn
    && typeof location.state.setupHealthReturn === 'object'
    && 'from' in location.state.setupHealthReturn
    && location.state.setupHealthReturn.from === '/setup-health';
  const isVisitorRoute = modulePath === '/visitors';
  const isSupportRoute = modulePath === '/support';
  const moduleForPath: Record<string, string> = {
    '/admissions': 'module_admissions',
    '/timetable': 'module_timetable',
    '/attendance': 'module_attendance',
    '/learning': 'module_learning',
    '/courses-lessons': 'module_learning',
    '/learning-materials': 'module_learning',
    '/curriculum-intelligence': 'module_learning',
    '/announcements': 'module_announcements',
    '/reports': 'module_reports',
    '/transport': 'module_transport',
    '/assignments': 'module_assignments',
    '/grades-results': 'module_assessment_results',
    '/finance': 'module_finance',
    '/accounting-staff': 'module_finance',
    '/messaging': 'module_messaging',
    '/family-communications': 'module_messaging',
    '/library': 'module_library',
    '/health': 'module_health',
    '/visitors': 'module_visitors',
  };
  const permissionModuleForPath: Record<string, string> = {
    '/students': 'students',
    '/guardian-contact-verification': 'students',
    '/admissions': 'admissions',
    '/staff': 'staff',
    '/staff-credentials': 'staff',
    '/teachers': 'staff',
    '/website-management': 'website',
    '/admin-workflows': 'administrative_workflows',
    '/classes': 'academics',
    '/subjects': 'academics',
    '/timetable': 'timetable',
    '/attendance': 'attendance',
    '/learning': 'learning',
    '/courses-lessons': 'learning',
    '/learning-materials': 'learning',
    '/curriculum-intelligence': 'learning',
    '/assignments': 'assignments',
    '/grades-results': 'assessment_results',
    '/calendar': 'academics',
    '/finance': 'finance',
    '/accounting-staff': 'finance',
    '/library': 'library',
    '/health': 'health',
    '/visitors': 'visitors',
    '/behaviour': 'students',
    '/messaging': 'messaging',
    '/family-communications': 'messaging',
    '/audit-log': 'audit',
  };
  const permissionModule = permissionModuleForPath[policyPath];
  const permissionDenied = Boolean(permissionModule && permissionSummary?.[permissionModule]?.access === false);
  const maintenanceModuleForPath: Record<string, string> = {
    '/announcements': 'communication',
    '/guardian-contact-verification': 'students',
    '/admissions': 'admissions',
    '/timetable': 'timetable',
    '/attendance': 'attendance',
    '/learning': 'learning',
    '/courses-lessons': 'learning',
    '/learning-materials': 'learning',
    '/curriculum-intelligence': 'learning',
    '/assignments': 'assignments',
    '/grades-results': 'grades',
    '/finance': 'finance',
    '/accounting-staff': 'finance',
    '/messaging': 'messaging',
    '/family-communications': 'messaging',
    '/library': 'library',
    '/health': 'health',
    '/visitors': 'visitors',
    '/students': 'students',
    '/teachers': 'staff',
    '/staff': 'staff',
    '/staff-credentials': 'staff',
    '/classes': 'academics',
    '/subjects': 'academics',
    '/calendar': 'calendar',
  };
  const disabledModule = moduleForPath[policyPath] && modules?.[moduleForPath[policyPath]] === false;
  const isAccountingRole = ['finance_manager', 'accountant', 'bursar', 'cashier'].includes(activeMembership?.role ?? '');
  const roleNavigation = activeMembership?.role === 'student'
    ? studentNavigation
    : activeMembership?.role === 'school_admin'
    ? navigation.map((group) => ({
      ...group,
      items: group.items.filter((item) => item.to !== '/announcements' && item.to !== '/family-communications'),
    })).filter((group) => group.items.length > 0)
    : isLimitedRole
    ? navigation.map((group) => ({ ...group, items: group.items.filter((item) => rolePaths.includes(item.to)) }))
      .filter((group) => group.items.length > 0)
    : activeMembership?.role === 'teacher'
    ? navigation.map((group) => ({
      ...group,
      title: teacherNavigationGroupTitles[group.id] ?? group.title,
      items: group.items.filter((item) => teacherNavigationPaths.has(item.to))
        .map((item) => ({ ...item, label: teacherNavigationLabels[item.to] ?? item.label })),
    })).filter((group) => group.items.length > 0)
    : navigation;
  const roleNavigationWithHod = activeMembership?.role === 'teacher' && isHeadOfDepartment
    ? [...roleNavigation, { id: 'people', title: 'People', icon: UsersRound, items: [{ to: '/staff', label: 'Department staff', icon: BriefcaseBusiness }] }]
    : roleNavigation;
  const visibleNavigation = isRestrictedRole
    ? roleNavigationWithHod.map((group) => ({
      ...group,
      items: group.items.filter((item) => item.to === (isHealthcareRole ? '/health' : '/visitors')
        || (isSecretaryRole && item.to === '/behaviour')),
    })).filter((group) => group.items.length > 0)
    : roleNavigationWithHod;
  const visibleNavigationWithUpdate = activeMembership?.role === 'student'
    ? visibleNavigation
    : [...visibleNavigation, { id: 'software', title: 'Software', icon: BellRing, items: [{ to: '/update-centre', label: 'Update Centre', icon: BellRing }] }];
  const accessibleNavigationGroups = visibleNavigationWithUpdate.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      (!item.roles || item.roles.includes(activeMembership?.role ?? 'student'))
      && (!item.module || modules?.[item.module] !== false)
      && (!permissionModuleForPath[item.to] || permissionSummary?.[permissionModuleForPath[item.to]]?.access !== false)),
  })).filter((group) => group.items.length > 0);
  const dashboardNavigationItem = activeMembership?.role === 'teacher'
    ? { ...dashboardItem, label: 'My dashboard' }
    : dashboardItem;
  const accessibleNavigation = [
    ...(!isRestrictedRole ? [dashboardNavigationItem, accountSecurityItem] : []),
    supportItem,
    ...(activeMembership?.role === 'student' ? [] : [draftDemoItem]),
    ...accessibleNavigationGroups.flatMap((group) => group.items),
  ];
  const canAccessSettings = !isRestrictedRole && !isLimitedRole && !isAccountingRole && activeMembership?.role !== 'teacher';
  const navigationGroupIds = accessibleNavigationGroups.map((group) => group.id);
  const navigationGroupIdsKey = navigationGroupIds.join('|');

  useEffect(() => {
    let collapsed = false;
    let expanded: string[] = [];
    try {
      const saved = JSON.parse(localStorage.getItem(sidebarPreferenceKey) ?? 'null') as unknown;
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        const preferences = saved as { collapsed?: unknown; expanded?: unknown };
        collapsed = preferences.collapsed === true;
        if (Array.isArray(preferences.expanded)) {
          expanded = [...new Set(preferences.expanded.filter((id): id is string =>
            typeof id === 'string' && navigationGroupIds.includes(id)))];
        }
      }
    } catch (error) {
      console.error('Could not restore sidebar preferences.', error);
    }
    setSidebarCollapsed(collapsed);
    setExpandedNavigationGroups(expanded);
    setLoadedSidebarPreferenceKey(sidebarPreferenceKey);
  }, [sidebarPreferenceKey, navigationGroupIdsKey]);

  useEffect(() => {
    if (loadedSidebarPreferenceKey !== sidebarPreferenceKey) return;
    try {
      localStorage.setItem(sidebarPreferenceKey, JSON.stringify({
        collapsed: sidebarCollapsed,
        expanded: [...new Set(expandedNavigationGroups.filter((id) => navigationGroupIds.includes(id)))],
      }));
    } catch (error) {
      console.error('Could not save sidebar preferences.', error);
    }
  }, [sidebarPreferenceKey, sidebarCollapsed, expandedNavigationGroups, loadedSidebarPreferenceKey, navigationGroupIdsKey]);

  useEffect(() => {
    const activeGroup = accessibleNavigationGroups.find((group) =>
      group.items.some((item) => item.to === modulePath));
    if (activeGroup) {
      setExpandedNavigationGroups((current) => current.includes(activeGroup.id) ? current : [...current, activeGroup.id]);
    }
  }, [location.pathname, navigationGroupIdsKey]);

  useEffect(() => {
    let active = true;
    setIsHeadOfDepartment(false);
    if (activeMembership?.role !== 'teacher' || !activeMembership.school_id || !user?.id) {
      return () => { active = false; };
    }
    void (async () => {
      try {
        const client = requireSupabase();
        const { data: teachers, error: teacherError } = await client.from('teacher_profiles')
          .select('id').eq('school_id', activeMembership.school_id).eq('profile_id', user.id);
        if (teacherError) throw teacherError;
        const teacherIds = (teachers ?? []).map((teacher) => teacher.id);
        if (!teacherIds.length) return;
        const { data: responsibilities, error: responsibilityError } = await client.from('teacher_responsibilities')
          .select('id').eq('school_id', activeMembership.school_id)
          .eq('responsibility_type', 'head_of_department').in('teacher_id', teacherIds);
        if (responsibilityError) throw responsibilityError;
        if (active) setIsHeadOfDepartment((responsibilities ?? []).length > 0);
      } catch (error) {
        console.error('Could not verify teacher responsibilities for navigation.', error);
      }
    })();
    return () => { active = false; };
  }, [activeMembership?.role, activeMembership?.school_id, user?.id]);

  useEffect(() => {
    let active = true;
    setModules(null);
    setModulesError('');
    if (!activeMembership) return () => { active = false; };
    void (async () => {
      try {
        const client = requireSupabase();
        if (isSupportRoute) {
          if (active) {
            setModules({});
            setMaintenance(null);
          }
          return;
        }
        const [moduleResult, maintenanceResult] = await Promise.all([
          isRestrictedRole
            ? client.rpc(isHealthcareRole ? 'health_access_enabled' : 'visitor_access_enabled', { target_school: activeMembership.school_id })
            : client.from('school_module_settings')
              .select('module_admissions,module_attendance,module_timetable,module_learning,module_assignments,module_assessment_results,module_finance,module_messaging,module_library,module_health,module_visitors,module_announcements')
              .eq('school_id', activeMembership.school_id)
              .maybeSingle(),
          client.rpc('platform_maintenance_status', {
            target_school: activeMembership.school_id,
            target_module: maintenanceModuleForPath[policyPath] ?? null,
          }),
        ]);
        if (moduleResult.error) throw moduleResult.error;
        if (isRestrictedRole && typeof moduleResult.data !== 'boolean') throw new Error('Could not verify that this school module is enabled.');
        if (!isRestrictedRole && !moduleResult.data) throw new Error('School module settings are missing. Ask a school administrator to check the school setup.');
        if (maintenanceResult.error) throw maintenanceResult.error;
        if (!maintenanceResult.data || typeof maintenanceResult.data.active !== 'boolean') throw new Error('Maintenance status returned an invalid response.');
        if (active) {
          setModules(isRestrictedRole
            ? { [isHealthcareRole ? 'module_health' : 'module_visitors']: moduleResult.data === true }
            : moduleResult.data as Record<string, boolean>);
          setMaintenance(maintenanceResult.data);
        }
      } catch (error) {
        console.error('Could not load school feature availability.', error);
        if (active) setModulesError(error instanceof Error ? error.message : 'Could not load school feature availability.');
      }
    })();
    return () => { active = false; };
  }, [activeMembership?.school_id, location.pathname, isHealthcareRole, isRestrictedRole, isSupportRoute]);

  useEffect(() => {
    let active = true;
    if (!activeMembership?.school_id) {
      setPermissionSummary(null);
      return () => { active = false; };
    }
    setPermissionSummary(null);
    setModulesError('');
    void (async () => {
      try {
        const { data, error } = await requireSupabase().rpc('get_school_permission_summary', {
          target_school: activeMembership.school_id,
        });
        if (error) throw error;
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          throw new Error('The school permission summary returned an invalid response.');
        }
        if (active) setPermissionSummary(data as Record<string, Record<string, boolean>>);
      } catch (error) {
        console.error('Could not load school permission summary.', error);
        if (active) setModulesError(error instanceof Error ? error.message : 'Could not load school permissions.');
      }
    })();
    return () => { active = false; };
  }, [activeMembership?.school_id]);

  useEffect(() => {
    if (!activeMembership) return;
    let active = true;
    const refreshStatus = async () => {
      try {
        const { data, error } = await requireSupabase().rpc('platform_maintenance_status', {
          target_school: activeMembership.school_id,
          target_module: maintenanceModuleForPath[policyPath] ?? null,
        });
        if (error) throw error;
        if (!data || typeof data.active !== 'boolean') throw new Error('Maintenance status returned an invalid response.');
        if (active) setMaintenance(data);
      } catch (error) {
        console.error('Could not refresh maintenance status.', error);
        if (active) setModulesError(error instanceof Error ? error.message : 'Could not refresh maintenance status.');
      }
    };
    void refreshStatus();
    const timer = window.setInterval(() => { void refreshStatus(); }, 20_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activeMembership?.school_id, location.pathname, location.search]);

  useEffect(() => {
    const targetSchoolId = activeMembership?.school_id;
    if (!targetSchoolId || !user?.id || typeof PerformanceObserver === 'undefined') return;

    let largestContentfulPaint = 0;
    let cumulativeLayoutShift = 0;
    let interactionToNextPaint = 0;
    let hasLayoutShift = false;
    let hasInteraction = false;
    let disposed = false;
    let persisting = false;
    let persistAgain = false;
    let persistTimer: number | undefined;
    const sessionId = performanceSessionId.current;
    const observers: { observer: PerformanceObserver; consume: (entry: PerformanceEntry) => void }[] = [];

    const observe = (type: string, consume: (entry: PerformanceEntry) => void) => {
      if (!PerformanceObserver.supportedEntryTypes.includes(type)) return;
      const observer = new PerformanceObserver((list) => {
        list.getEntries().forEach(consume);
        schedulePersist();
      });
      observer.observe({ type, buffered: true });
      observers.push({ observer, consume });
    };

    observe('largest-contentful-paint', (entry) => {
      largestContentfulPaint = Math.max(largestContentfulPaint, entry.startTime);
    });
    observe('layout-shift', (entry) => {
      const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
      if (!shift.hadRecentInput) {
        cumulativeLayoutShift += shift.value;
        hasLayoutShift = true;
      }
    });
    observe('event', (entry) => {
      const event = entry as PerformanceEntry & { interactionId?: number };
      if ((event.interactionId ?? 0) > 0) {
        interactionToNextPaint = Math.max(interactionToNextPaint, entry.duration);
        hasInteraction = true;
      }
    });

    const persistMetrics = async () => {
      if (persisting) {
        persistAgain = true;
        return;
      }
      observers.forEach(({ observer, consume }) => observer.takeRecords().forEach(consume));
      if (persistTimer !== undefined) {
        window.clearTimeout(persistTimer);
        persistTimer = undefined;
      }
      const metrics = [
        ...(largestContentfulPaint > 0 ? [{ school_id: targetSchoolId, profile_id: user.id, session_id: sessionId, metric_name: 'lcp', metric_value: largestContentfulPaint }] : []),
        ...(hasLayoutShift ? [{ school_id: targetSchoolId, profile_id: user.id, session_id: sessionId, metric_name: 'cls', metric_value: cumulativeLayoutShift }] : []),
        ...(hasInteraction ? [{ school_id: targetSchoolId, profile_id: user.id, session_id: sessionId, metric_name: 'inp', metric_value: interactionToNextPaint }] : []),
      ];
      if (metrics.length === 0) return;
      persisting = true;
      try {
        const { error } = await requireSupabase().from('platform_performance_metrics').upsert(metrics, {
          onConflict: 'school_id,profile_id,session_id,metric_name',
        });
        if (error) throw error;
      } catch (error) {
        console.error('Could not record platform performance metrics.', error);
      } finally {
        persisting = false;
        if (persistAgain) {
          persistAgain = false;
          void persistMetrics();
        }
      }
    };

    function schedulePersist() {
      if (disposed) return;
      if (persistTimer !== undefined) window.clearTimeout(persistTimer);
      persistTimer = window.setTimeout(() => { void persistMetrics(); }, 1500);
    }

    window.addEventListener('pagehide', persistMetrics);
    return () => {
      disposed = true;
      void persistMetrics();
      window.removeEventListener('pagehide', persistMetrics);
      observers.forEach(({ observer }) => observer.disconnect());
    };
  }, [activeMembership?.school_id, user?.id]);

  useEffect(() => {
    const targetSchoolId = activeMembership?.school_id;
    if (!targetSchoolId || !user?.id || typeof PerformanceObserver === 'undefined') return;

    let remainingSamples = 40;
    let flushTimer: number | undefined;
    let flushing = false;
    const sessionId = crypto.randomUUID();
    const queued: {
      event_id: string;
      school_id: string;
      profile_id: string;
      session_id: string;
      event_type: 'request' | 'database';
      label: string;
      route: string;
      duration_ms: number;
      status_code: number | null;
    }[] = [];

    const flush = async () => {
      if (flushing || queued.length === 0) return;
      flushing = true;
      const batch = queued.splice(0, 20);
      try {
        const { error } = await requireSupabase().from('platform_runtime_performance_events').insert(batch);
        if (error) throw error;
      } catch (error) {
        console.error('Could not record request performance samples.', error);
      } finally {
        flushing = false;
        if (queued.length) void flush();
      }
    };

    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceResourceTiming & { responseStatus?: number })[]) {
        if (remainingSamples <= 0) break;
        let url: URL;
        try {
          url = new URL(entry.name);
        } catch {
          continue;
        }

        const configuredSupabaseUrl = import.meta.env.VITE_SUPABASE_URL;
        if (!configuredSupabaseUrl || url.host !== new URL(configuredSupabaseUrl).host) continue;

        const segments = url.pathname.split('/').filter(Boolean);
        const restIndex = segments.indexOf('rest');
        const functionsIndex = segments.indexOf('functions');
        const authIndex = segments.indexOf('auth');
        const storageIndex = segments.indexOf('storage');
        let eventType: 'request' | 'database';
        let label: string;
        if (restIndex >= 0 && segments[restIndex + 1] === 'v1' && segments[restIndex + 2]) {
          eventType = 'database';
          const resource = segments[restIndex + 2] === 'rpc'
            ? `rpc:${segments[restIndex + 3] ?? 'unknown'}`
            : segments[restIndex + 2];
          label = `db:${resource.replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 60)}`;
        } else if (functionsIndex >= 0 && segments[functionsIndex + 1] === 'v1' && segments[functionsIndex + 2]) {
          eventType = 'request';
          label = `function:${segments[functionsIndex + 2].replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60)}`;
        } else if (authIndex >= 0 && segments[authIndex + 1] === 'v1' && segments[authIndex + 2]) {
          eventType = 'request';
          label = `auth:${segments[authIndex + 2].replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60)}`;
        } else if (storageIndex >= 0 && segments[storageIndex + 1] === 'v1' && segments[storageIndex + 2]) {
          eventType = 'request';
          label = `storage:${segments[storageIndex + 2].replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60)}`;
        } else {
          continue;
        }

        queued.push({
          event_id: crypto.randomUUID(),
          school_id: targetSchoolId,
          profile_id: user.id,
          session_id: sessionId,
          event_type: eventType,
          label,
          route: performanceRoute.current.slice(0, 160) || '/workspace',
          duration_ms: Math.min(120000, Math.max(0, entry.duration)),
          status_code: typeof entry.responseStatus === 'number' && entry.responseStatus >= 100
            ? Math.min(599, entry.responseStatus)
            : null,
        });
        remainingSamples -= 1;
      }

      if (queued.length >= 20) {
        void flush();
      } else if (queued.length && flushTimer === undefined) {
        flushTimer = window.setTimeout(() => {
          flushTimer = undefined;
          void flush();
        }, 2000);
      }
    });

    observer.observe({ type: 'resource', buffered: true });
    const flushOnHide = () => { void flush(); };
    window.addEventListener('pagehide', flushOnHide);
    return () => {
      observer.disconnect();
      window.removeEventListener('pagehide', flushOnHide);
      if (flushTimer !== undefined) window.clearTimeout(flushTimer);
      void flush();
    };
  }, [activeMembership?.school_id, user?.id]);

  useEffect(() => {
    const targetSchoolId = activeMembership?.school_id;
    if (!targetSchoolId || !user?.id) return;
    const route = normalizePerformanceRoute(location.pathname);
    const startedAt = performance.now();
    let firstFrame = 0;
    let secondFrame = 0;
    const record = (durationMs: number) => {
      void requireSupabase().from('platform_runtime_performance_events').insert({
        event_id: crypto.randomUUID(),
        school_id: targetSchoolId,
        profile_id: user.id,
        session_id: performanceSessionId.current,
        event_type: 'page',
        label: 'route-render',
        route,
        duration_ms: Math.min(120000, Math.max(0, durationMs)),
        status_code: null,
      }).then(({ error }) => {
        if (error) console.error('Could not record page performance sample.', error);
      });
    };

    const navigation = performance.getEntriesByType('navigation')[0];
    if (location.key === 'default' && navigation) {
      record(navigation.duration);
      return;
    }

    firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => record(performance.now() - startedAt));
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [activeMembership?.school_id, location.key, location.pathname, user?.id]);

  async function logout() {
    setLogoutError('');
    try {
      await signOut();
      navigate('/login');
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : 'Could not sign out.');
    }
  }

  function toggleNavigationGroup(groupId: string) {
    setExpandedNavigationGroups((current) => current.includes(groupId)
      ? current.filter((id) => id !== groupId)
      : [...current, groupId]);
  }

  function sidebarContent(collapsed: boolean, idPrefix: string) {
    return <>
      <div className="sidebar-top">
        <a className="brand" href="/"><span className="brand-mark">{logoUrl ? <img src={logoUrl} alt="" /> : <BookOpenCheck size={20} />}</span><span>{brandName}</span></a>
        <button
          type="button"
          className="icon-button sidebar-collapse-toggle"
          onClick={() => setSidebarCollapsed((current) => !current)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        ><ChevronLeft size={17} className={collapsed ? 'sidebar-collapse-icon collapsed' : 'sidebar-collapse-icon'} /></button>
        <button className="icon-button mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={20} /></button>
      </div>
      {!isRestrictedRole && !isLimitedRole && <div className="school-picker-wrap">
        <button className="school-picker" onClick={() => setSchoolMenuOpen(!schoolMenuOpen)} aria-label={`Switch school. Current school: ${activeMembership?.school.name ?? 'School'}`} title={collapsed ? activeMembership?.school.name : undefined} aria-expanded={schoolMenuOpen}>
          <span className="school-monogram">{activeMembership?.school.name.slice(0, 1).toUpperCase() ?? 'S'}</span>
          <span className="school-picker-copy"><strong>{activeMembership?.school.name}</strong><small>{activeMembership?.role.replace(/_/g, ' ')}</small></span>
          <ChevronDown size={16} />
        </button>
        {schoolMenuOpen && <div className="school-menu">{memberships.map((membership) => <button key={membership.school_id} onClick={() => { selectSchool(membership.school_id); setSchoolMenuOpen(false); setMobileOpen(false); }}><span>{membership.school.name}</span>{membership.school_id === activeMembership?.school_id && <Check size={15} />}</button>)}</div>}
      </div>}
      <nav className="side-navigation" aria-label="Main navigation">
        {!isRestrictedRole && <NavLink to={dashboardNavigationItem.to} end onClick={() => setMobileOpen(false)} title={collapsed ? dashboardNavigationItem.label : undefined} className={({ isActive }) => `nav-item dashboard-nav-item${isActive ? ' active' : ''}`}><LayoutDashboard size={18} strokeWidth={1.8} /><span>{dashboardNavigationItem.label}</span></NavLink>}
        {accessibleNavigationGroups.map((group) => {
          const Icon = group.icon;
          const expanded = expandedNavigationGroups.includes(group.id);
          const active = group.items.some((item) => item.to === modulePath);
          return <section className={`nav-group${active ? ' has-active-route' : ''}`} key={group.id}>
            <button
              type="button"
              className={`nav-group-toggle${active ? ' active' : ''}`}
              onClick={() => toggleNavigationGroup(group.id)}
              aria-expanded={expanded}
              aria-controls={`${idPrefix}-navigation-group-${group.id}`}
              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${group.title} navigation`}
              title={collapsed ? group.title : undefined}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{group.title}</span>
              <ChevronDown size={15} className={expanded ? 'nav-group-chevron expanded' : 'nav-group-chevron'} aria-hidden="true" />
            </button>
            <div id={`${idPrefix}-navigation-group-${group.id}`} className="nav-group-items" hidden={!expanded}>
              {group.items.map(({ to, label, icon: ItemIcon }) => <NavLink key={to} to={to} onClick={() => setMobileOpen(false)} title={collapsed ? label : undefined} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><ItemIcon size={17} strokeWidth={1.8} /><span>{label}</span></NavLink>)}
            </div>
          </section>;
        })}
        <NavLink to={supportItem.to} onClick={() => setMobileOpen(false)} title={sidebarCollapsed ? supportItem.label : undefined} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><LifeBuoy size={18} strokeWidth={1.8} /><span>{supportItem.label}</span></NavLink>
      </nav>
      <div className="sidebar-bottom">
        {!isRestrictedRole && <NavLink to={accountSecurityItem.to} onClick={() => setMobileOpen(false)} title={collapsed ? accountSecurityItem.label : undefined} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><ShieldCheck size={18} strokeWidth={1.8} /><span>{accountSecurityItem.label}</span></NavLink>}
        {!isRestrictedRole && !isLimitedRole && !isAccountingRole && activeMembership?.role !== 'teacher' && <NavLink to="/settings" onClick={() => setMobileOpen(false)} title={collapsed ? 'Settings' : undefined} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><Settings size={18} strokeWidth={1.8} /><span>Settings</span></NavLink>}
        <div className="profile-row"><span className="avatar">{(user?.user_metadata.full_name as string | undefined)?.slice(0, 1).toUpperCase() ?? user?.email?.slice(0, 1).toUpperCase()}</span><span className="profile-copy"><strong>{(user?.user_metadata.full_name as string | undefined) ?? user?.email}</strong><small>{user?.email}</small></span><button className="icon-button" onClick={() => void logout()} aria-label="Sign out" title={collapsed ? 'Sign out' : undefined}><LogOut size={17} /></button></div>
      </div>
    </>;
  }

  if (isHealthcareRole && !isHealthRoute && !isSupportRoute) return <Navigate to="/health" replace />;
  if (isSecretaryRole && !isVisitorRoute && modulePath !== '/behaviour' && !isSupportRoute) return <Navigate to="/visitors" replace />;
  if (rolePaths && !rolePaths.includes(modulePath) && !isSupportRoute) return <Navigate to="/dashboard" replace />;
  if (location.pathname === '/permissions' && activeMembership?.role !== 'school_admin') return <Navigate to="/dashboard" replace />;
  if (location.pathname === '/setup-health' && !['school_admin', 'academic_coordinator'].includes(activeMembership?.role ?? '')) return <Navigate to="/dashboard" replace />;

  return (
    <div className="app-layout">
      <aside className={`sidebar desktop-sidebar${sidebarCollapsed ? ' is-collapsed' : ''}`}>{sidebarContent(sidebarCollapsed, 'desktop')}</aside>
      {mobileOpen && <div className="mobile-backdrop" onClick={() => setMobileOpen(false)}><aside className="sidebar mobile-sidebar" onClick={(event) => event.stopPropagation()}>{sidebarContent(false, 'mobile')}</aside></div>}
      <NewYearNotificationBanner />
      <main className="workspace">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={21} /></button><span className="breadcrumbs">Workspace <ChevronLeft size={14} className="crumb-chevron" /> <strong>{title}</strong></span></div>
          <div className="topbar-actions"><NewYearThemeToggle /><button type="button" className="command-palette-trigger" aria-label="Search Campus Connect (Control K)" onClick={openCommandPalette}><Search size={16} /><span>Search</span><kbd>Ctrl K</kbd></button><span className="role-badge"><span></span>{activeMembership?.role.replace(/_/g, ' ')}</span></div>
        </header>
        <div className="page-content">
          {setupHealthReturn && location.pathname !== '/setup-health' && <aside className="setup-health-return-banner" role="status">
            <span>Working on a setup item?</span>
            <button type="button" onClick={() => navigate('/setup-health', { replace: true, state: null })}>Return to Setup &amp; Data Health</button>
          </aside>}
          {maintenance?.active && <aside className="platform-maintenance-notice" role="status">{maintenance.notice || maintenanceNotice || 'Maintenance is in progress.'}{maintenance.read_only ? ' This workspace is read-only; changes are temporarily disabled.' : ''}{maintenance.ends_at ? ` Scheduled until ${new Date(maintenance.ends_at).toLocaleString()}.` : ''}</aside>}
          {!maintenance?.active && maintenanceNotice && <aside className="platform-maintenance-notice" role="status">{maintenanceNotice}</aside>}
          {logoutError && <ErrorState message={logoutError} />}
          {permissionDenied
            ? <section className="content-card"><ErrorState message="Your current role permissions do not allow access to this module. Contact a school administrator if you need access." /></section>
            : modulesError && !isSupportRoute
              ? <ErrorState message={modulesError} />
              : modules === null || (!isSupportRoute && maintenance === null)
                ? <LoadingState label="Loading school features…" />
                : maintenance?.active && !maintenance.read_only && !isSupportRoute
                  ? <section className="content-card school-maintenance-block"><span className="brand-mark"><ShieldCheck size={20} /></span><span className="eyebrow">Maintenance in progress</span><h1>{maintenance.emergency ? 'Emergency maintenance' : 'This workspace is temporarily unavailable'}</h1><p>{maintenance.notice || maintenanceNotice || 'Campus Connect is undergoing maintenance. Please try again later.'}</p>{maintenance.ends_at && <small>Scheduled to end {new Date(maintenance.ends_at).toLocaleString()}.</small>}<button className="button button-quiet" onClick={() => void logout()}><LogOut size={14} /> Sign out</button></section>
                  : disabledModule
                    ? <section className="content-card system-owner-panel"><h2>This feature is unavailable</h2><p className="system-owner-muted">This module is disabled for your school by platform or school settings.</p></section>
                    : <Outlet />}
        </div>
        <CommandPalette
          routes={[
            ...accessibleNavigation.map((item) => ({ path: item.to, label: item.label, icon: item.icon })),
            ...(canAccessSettings ? [{ path: '/settings', label: 'Settings', icon: Settings }] : []),
          ]}
          schoolId={activeMembership?.school_id ?? ''}
          profileId={user?.id ?? ''}
          canAccessSettings={canAccessSettings}
          role={activeMembership?.role ?? 'student'}
        />
        <footer className="workspace-footer"><span>Campus Connect</span><span>School information & learning management</span></footer>
      </main>
    </div>
  );
}
