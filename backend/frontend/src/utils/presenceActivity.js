import activities from '../../../config/siteActivities.json';

export function presenceActivity(pathname = '/', hash = '') {
  if (pathname === '/admin' && ['#pyq', '#note'].includes(hash)) return hash === '#pyq' ? 'admin-pyqs' : 'admin-notes';
  if (['/profile', '/settings', '/onboarding', '/account-action'].some(path => pathname === path || pathname.startsWith(path + '/'))) return 'account';
  return activities.find(item => item.path !== '/' && !item.path.includes('#') && (pathname === item.path || pathname.startsWith(item.path + '/')))?.key || 'other';
}
