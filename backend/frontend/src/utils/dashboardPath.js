// Keep the default entry page and dashboard navigation aligned for every role.
export function dashboardPath(user) {
  if (!user) return '/';
  return {
    admin: '/admin',
    student: '/dashboard',
    teacher: '/teacher',
    external_teacher: '/external-teacher',
    parent: '/guardian',
  }[user.role] || '/unauthorized';
}
