const AdminActivity = require('../models/AdminActivity');

async function recordAdminActivity(user, action, resource, resourceId, details = {}) {
  if (!user?.id && !user?._id) return;
  const allowed=['name','classLevel','section','isActive','status','permissions','assignedInstitutions','featureAccess'];
  const safeDetails=Object.fromEntries(Object.entries(details).filter(([key])=>allowed.includes(key)));

  try {
    await AdminActivity.create({
      actor: user._id || user.id,
      actorName: user.name || 'Administrator',
      action,
      actorRole:user.role,
      details:safeDetails,
      resource,
      resourceId
    });
  } catch (error) {
    // The underlying action has already succeeded. Keep its response accurate.
    console.error('Failed to record admin activity:', error.name, error.code);
  }
}

module.exports = { recordAdminActivity };
