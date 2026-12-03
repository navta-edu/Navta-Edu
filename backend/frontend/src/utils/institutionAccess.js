export const MODULES = [
  ['members.manage', 'Manage members'], ['content.manage', 'Manage learning content'],
  ['questions.manage', 'Manage question bank'], ['tests.manage', 'Create and manage tests'],
  ['reports.view', 'View performance and grade answers'], ['announcements.manage', 'Manage announcements'], ['chat.moderate','Review reported institute chat'],
];
export const can = (user, permission) => !!user?.isMainAdmin || user?.role === 'admin' && !!user.permissions?.includes(permission);
export function canUseAdminTool(user, tool) {
  if (user?.isMainAdmin) return true;
  if (['stats', 'institutions', 'settings'].includes(tool.id)) return true;
  const mapping = { note:'content.manage',revision:'content.manage',studio:'questions.manage',cropper:'questions.manage',paper:'tests.manage',pyq:'content.manage',quiz:'tests.manage',questions:'questions.manage',chapter:'content.manage' };
  return !!mapping[tool.id] && can(user,mapping[tool.id]);
}
export function selectedInstitution() { return sessionStorage.getItem('navta-institution') || ''; }
export function selectInstitution(id, openWorkspace = false, query = '') {
  if(document.querySelector('[data-unsaved="true"]')&&!window.confirm('Leave this unfinished form and change institution?'))return;
  if (id) sessionStorage.setItem('navta-institution',id); else sessionStorage.removeItem('navta-institution');
  window.location.replace(openWorkspace?'/admin/institutions'+query:window.location.pathname+window.location.search+window.location.hash);
}
