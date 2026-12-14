import {
  LayoutDashboard, UsersRound, Library, Layers3, FolderTree, NotebookPen,
  Workflow, BookOpenCheck, Target, ScanLine, FilePlus2, Archive,
  ListChecks, Database, Gift, Activity, Settings, ShieldCheck, MessageCircle, Radio,
} from 'lucide-react';

export const ADMIN_GROUPS = [
  { id: 'content', label: 'Learning Content', description: 'Notes, books and chapter revision', tone: 'blue' },
  { id: 'assessment', label: 'Tests & Questions', description: 'Questions, papers and assessments', tone: 'violet' },
  { id: 'curriculum', label: 'Curriculum', description: 'Subjects, classes, exams and chapters', tone: 'teal' },
  { id: 'management', label: 'People & System', description: 'Accounts, rewards and administration', tone: 'amber' },
];
export const ADMIN_TOOLS = [
  { id: 'stats', label: 'Overview', to: '/admin', icon: LayoutDashboard, group: 'workspace', description: 'Platform numbers and frequently used tools', keywords: 'dashboard stats metrics' },
  { id: 'note', label: 'Study Notes', to: '/admin#note', icon: NotebookPen, group: 'content', description: 'Upload and manage chapter notes and PDFs', keywords: 'upload study material' },
  { id: 'revision', label: 'Flashcards & Flowcharts', to: '/admin/chapter-revision', icon: Workflow, group: 'content', description: 'Create and publish chapter revision resources', keywords: 'chapter revision cards diagrams' },
  { id: 'pdf-check', label: 'PDF Check & Split', to: '/admin/pdf-check', icon: ScanLine, group: 'content', description: 'Check PDF pages, prepare smaller parts and continue to the selected tool', keywords: 'pdf quality size readable split scan upload download' },
  { id: 'tocho', label: 'Tocho Book Import', to: '/admin/tocho', icon: BookOpenCheck, group: 'content', description: 'Scan books into questions, solutions and notes', keywords: 'pdf word docx book scan' },
  { id: 'studio', label: 'Question Studio', to: '/admin/navta-test', icon: Target, group: 'assessment', description: 'NAVTA TEST question bank, authoring and AI imports', keywords: 'navta test mcq short long assertion reason case study' },
  { id: 'duplicates', label: 'Duplicate Questions', to: '/admin/question-duplicates', icon: Archive, group: 'assessment', description: 'Review exact question copies and recover removed duplicates', keywords: 'duplicate copies cleanup archive restore question bank' },
  { id: 'cropper', label: 'PDF Question Cropper', to: '/admin/pdf-question-cropper', icon: ScanLine, group: 'assessment', description: 'Crop questions and diagrams from PDF pages', keywords: 'image picture scan crop' },
  { id: 'paper', label: 'Paper Builder', to: '/admin/question-paper-builder', icon: FilePlus2, group: 'assessment', description: 'Format papers, set marks and add OR alternatives', keywords: 'question paper print pdf replace marking' },
  { id: 'pyq', label: 'PYQ Library', to: '/admin#pyq', icon: Archive, group: 'assessment', description: 'Upload past papers and scan their questions', keywords: 'previous year questions papers scan' },
  { id: 'quiz', label: 'Quiz Builder', to: '/admin#quiz', icon: ListChecks, group: 'assessment', description: 'Create interactive quizzes and assessments', keywords: 'build assessment' },
  { id: 'questions', label: 'Quiz Question Bank', to: '/admin#questions', icon: Database, group: 'assessment', description: 'Manage the question bank used by quizzes', keywords: 'legacy general question bank mcq' },
  { id: 'studyMaterial', label: 'Subject Library', to: '/admin#studyMaterial', icon: Library, group: 'curriculum', description: 'Create and manage subjects', keywords: 'study material module subject' },
  { id: 'curriculum', label: 'Classes & Exams', to: '/admin#curriculum', icon: Layers3, group: 'curriculum', description: 'Set class, preparation and subject mappings', keywords: 'curriculum setup preparation methods' },
  { id: 'chapter', label: 'Chapter Setup', to: '/admin#chapter', icon: FolderTree, group: 'curriculum', description: 'Add chapters to the correct subject and class', keywords: 'add create chapter' },
  { id: 'institutions', label: 'Institution Registry', to: '/admin/institutions', icon: UsersRound, group: 'management', description: 'Private Excel registry, sub-admin access and institution workspaces', keywords: 'school teachers students permissions institution import excel' },
  { id:'learning',label:'Learning Operations',to:'/admin/learning-tools',icon:ListChecks,group:'management',description:'Attendance, timetable, homework and study actions by institution',keywords:'assignments gradebook progress attendance timetable' },
  { id:'quality',label:'Import Quality Desk',to:'/admin/import-quality',icon:ScanLine,group:'assessment',description:'Review source questions, missing answers and import checks',keywords:'review validation OCR source solution' },
  { id:'guardians',label:'Guardian Access',to:'/admin/guardians',icon:ShieldCheck,group:'management',description:'Verify and link read-only guardian accounts',keywords:'parent guardian identity student' },
  { id:'qa',label:'QA & Release Checks',to:'/admin/qa',icon:Activity,group:'management',description:'Read-only isolation checks and executed release regression',keywords:'staging regression testing diagnostics' },
  { id: 'team', label: 'Team Access', to: '/admin/team', icon: UsersRound, group: 'management', description: 'Delegate NAVTA admin work and module permissions', keywords: 'sub admin staff permissions access team' },
  { id: 'presence', label: 'Active Users', to: '/admin/active-users', icon: Radio, group: 'management', description: 'See connected users, current screens and recent activity', keywords: 'online active idle studying working last seen live' },
  { id: 'teamChat', label: 'Team Chat', to: '/admin/team-chat', icon: MessageCircle, group: 'management', description: 'Message admins and NAVTA team members or create a group', keywords: 'chat messages groups emoji symbols discuss issue' },
  { id: 'reports', label: 'Student Performance', to: '/admin/institutions?tab=registry&tool=performance', icon: Activity, group: 'management', description: 'Choose an institute to review student progress', keywords: 'reports results grades' },
  { id: 'announcements', label: 'Announcements', to: '/admin/institutions?tab=registry&tool=announcements', icon: Activity, group: 'management', description: 'Choose the audience for an institute update', keywords: 'announce notice message' },
  { id: 'moderation', label: 'Chat Reports', to: '/admin/institutions?tab=registry&tool=moderation', icon: ShieldCheck, group: 'management', description: 'Choose an institute to review chat reports', keywords: 'chat moderation safety' },
  { id: 'users', label: 'Users & Roles', to: '/admin#users', icon: UsersRound, group: 'management', description: 'Create and manage students, educators and admins', keywords: 'user audit registry teacher people' },
  { id: 'reward', label: 'Rewards', to: '/admin#reward', icon: Gift, group: 'management', description: 'Manage reward items and availability', keywords: 'reward store shop catalog coins' },
  { id: 'activity', label: 'Activity Log', to: '/admin#activity', icon: Activity, group: 'management', description: 'Review recent administrative changes', keywords: 'history audit logs' },
  { id: 'settings', label: 'Settings', to: '/settings', icon: Settings, group: 'management', description: 'Manage your account and preferences', keywords: 'profile password' },
];
export function activeAdminTool(pathname, hash = '') {
  if (pathname === '/admin') return ADMIN_TOOLS.find(tool => tool.to === pathname + hash) || ADMIN_TOOLS[0];
  return ADMIN_TOOLS.find(tool => tool.to.split('#')[0] === pathname) || ADMIN_TOOLS[0];
}
export function searchAdminTools(query, tools = ADMIN_TOOLS) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return tools.filter(tool => words.every(word => `${tool.label} ${tool.description} ${tool.keywords}`.toLowerCase().includes(word)));
}
