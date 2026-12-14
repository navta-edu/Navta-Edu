export const MODULES = [
  ['members.manage', 'Manage members'], ['content.manage', 'Manage learning content'],
  ['questions.manage', 'Manage question bank'], ['tests.manage', 'Create and manage tests'],
  ['reports.view', 'View performance and grade answers'], ['announcements.manage', 'Manage announcements'], ['chat.moderate','Review reported institute chat'],['attendance.manage','Manage attendance'],['timetable.manage','Manage timetable'],['assignments.manage','Manage homework and submissions'],
];
export const can = (user, permission) => !!user?.isMainAdmin || user?.role === 'admin' && !!user.permissions?.includes(permission);
export function canUseAdminTool(user, tool) {
  if (user?.isMainAdmin) return true;
  if (['stats', 'settings', 'teamChat'].includes(tool.id)) return true;
  if(tool.id==='institutions')return !!user.assignedInstitutions?.length||!!user.permissions?.length;
  if(tool.id==='learning')return ['attendance.manage','timetable.manage','assignments.manage','reports.view'].some(p=>can(user,p));
  if(tool.id==='quality')return can(user,'questions.manage');
  if(tool.id==='pdf-check')return ['content.manage','questions.manage'].some(permission=>can(user,permission));
  if(tool.id==='duplicates')return can(user,'questions.manage');
  const platform=!user.assignedInstitutions?.length;
  const mapping = { note:'content.manage',revision:'content.manage',studio:'questions.manage',cropper:'questions.manage',paper:'tests.manage',pyq:'content.manage',quiz:'tests.manage',questions:'questions.manage',chapter:'content.manage',reports:'reports.view',announcements:'announcements.manage',moderation:'chat.moderate',...(platform?{users:'members.manage',studyMaterial:'content.manage',curriculum:'content.manage'}:{}) };
  return !!mapping[tool.id] && can(user,mapping[tool.id]);
}
export function selectedInstitution() { return sessionStorage.getItem('navta-institution') || ''; }
export function validateInstitutionScope(user) {
  const selected=selectedInstitution();
  if(user?.role==='admin'&&!user.assignedInstitutions?.length&&user.permissions?.length)return;
  if(selected&&!user?.isMainAdmin&&!(user?.role==='admin'&&(user.assignedInstitutions||[]).some(id=>String(id)===selected)))sessionStorage.removeItem('navta-institution');
}
export function selectInstitution(id, openWorkspace = false, query = '') {
  if(document.querySelector('[data-unsaved="true"]')&&!window.confirm('Leave this unfinished form and change institution?'))return;
  if (id) sessionStorage.setItem('navta-institution',id); else sessionStorage.removeItem('navta-institution');
  window.location.replace(openWorkspace?'/admin/institutions'+query:window.location.pathname+window.location.search+window.location.hash);
}
