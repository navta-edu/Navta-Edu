import {canUseAdminTool} from './institutionAccess';
export function subAdminTasks(user,tools){
  return tools.filter(tool=>!['stats','settings','institutions'].includes(tool.id)&&canUseAdminTool(user,tool));
}
