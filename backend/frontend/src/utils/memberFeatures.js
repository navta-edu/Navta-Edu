import catalog from '../../../config/institutionFeatures.json';
export { catalog };
export const isFaculty = user => !!user?.institution && ['teacher','external_teacher'].includes(user.role);
export function hasFeature(user,feature){return !!user?.isMainAdmin || !['admin','parent'].includes(user?.role) && (!user?.institution || !!user.features?.includes(feature));}
export function staffCan(user,permission){
  if(user?.isMainAdmin||user?.role==='admin'&&user.permissions?.includes(permission))return true;
  const map={'tests.manage':'test-create','reports.view':'student-performance','announcements.manage':'announce-create','content.manage':'notes-upload','attendance.manage':'attendance-manage','timetable.manage':'timetable-manage','assignments.manage':'assignment-manage'};
  return ['teacher','external_teacher'].includes(user?.role)&&hasFeature(user,map[permission]||permission);
}
export const learnerFeatureForPath=path=>({ '/dashboard':['practice','analytics','rewards'],'/navta-test':['practice'],'/analytics':['analytics'],'/streak':['analytics'],'/mistake-notebook':['mistakes'],'/panic-mode':['panic'],'/revision':['revision'],'/rewards':['rewards'],'/notes':['navta-notes','institute-notes','notes-upload'],'/pyqs':['pyqs','pyq-upload'],'/assessments':['practice','question-create'],'/teacher/question-paper-builder':['paper-builder'],'/educator/question-paper-builder':['paper-builder'] }[path]||(path.startsWith('/results/')?['analytics','practice']:null));
