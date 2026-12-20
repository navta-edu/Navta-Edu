const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { isPortalTestRole, isPortalTestRouteAllowed } = require('../services/portalTest');
const access = require('../services/institutionAccess');

// Protect routes - Verify Token
exports.protect = async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const token = req.get('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  const secret = process.env.JWT_SECRET;
  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authorized to access this route' });
  }
  if (!secret) {
    return res.status(503).json({ success: false, message: 'Sign-in is temporarily unavailable.' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ success: false, message: 'Not authorized to access this route' });
  }
  if (typeof decoded?.id !== 'string' || !/^[0-9a-f]{24}$/i.test(decoded.id)) {
    return res.status(401).json({ success: false, message: 'Not authorized to access this route' });
  }

  try {
    const account = await access.system(() => User.findById(decoded.id));
    if (!account || account.portalTestOwner) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }
    if ((decoded.v || 0) !== (account.sessionVersion || 0)) return res.status(401).json({ message: 'Your password changed. Please sign in again.' });

    req.user = account;
    if (account.isActive === false) return res.status(403).json({ message: 'This account is suspended. Contact your administrator.' });
    if (account.institution) {
      const institution = await require('../models/Institution').findById(account.institution).lean();
      if (!institution || institution.status !== 'active') return res.status(403).json({ message: 'Institution access is suspended. Contact the Main Admin.' });
      req.institution = institution;
      req.features = require('../services/institutionFeatures').effectiveFeatures(account,institution);
    }
    if (account.mustChangePassword && !/^\/api\/auth\/(me|change-password)(?:\?|$)/.test(req.originalUrl.toLowerCase())) return res.status(403).json({ code: 'PASSWORD_CHANGE_REQUIRED', message: 'Set a new password before continuing.' });
    if (account.role === 'admin' && !access.isMain(account)) {
      const permission = access.subAdminPermission(req.method, req.originalUrl, account);
      if (!permission || permission !== true && !access.hasPermission(account, permission)) return res.status(403).json({ message: 'The Main Admin has not granted access to this feature.' });
    }
    if(account.role==='parent'&&!/^\/api\/(?:guardian(?:\/|$)|notifications(?:\/|\?|$)|presence\/(?:heartbeat|leave)(?:\?|$)|auth\/(?:me|profile|preferences|account-services|change-password|request-verification|verify-email)(?:\?|$))/.test(req.originalUrl.toLowerCase()))return res.status(403).json({message:'Guardian accounts have read-only access to Main Admin-linked student records.'});
    const role = req.get('X-Navta-Portal-Test');
    if (role !== undefined) {
      const testUser = access.isMain(account) && isPortalTestRole(role)
        ? await access.system(() => User.findOne({ portalTestOwner: account._id, role }))
        : null;
      if (!testUser) {
        return res.status(403).json({
          success: false,
          code: 'PORTAL_TEST_UNAVAILABLE',
          message: 'Portal testing is available only to System Admin.'
        });
      }
      if (!isPortalTestRouteAllowed(role, req.method, req.originalUrl)) {
        return res.status(403).json({
          success: false,
          code: 'PORTAL_TEST_READ_ONLY',
          message: 'This action is unavailable in the test portal.'
        });
      }
      req.portalTest = { role, ownerId: account._id };
      req.user = testUser;
    }
    const controlPlane = account.role === 'admin' && /^\/api\/(?:guardian-admin|presence|team-chat|notifications|auth\/(?:me|profile|preferences|request-verification|verify-email|change-password)|institutions\/(?:registry|subadmins|template|import|access))(?:\/|\?|$)/.test(req.originalUrl.toLowerCase());
    const context = access.contextFor(req.user, controlPlane ? undefined : req.get('X-Navta-Institution'));
    if (context.institution && /^\/api\/tocho(?:\/|$)/.test(req.originalUrl.toLowerCase())) return res.status(403).json({ message: 'Tocho publishes to the shared NAVTA library. Select All institutions / NAVTA library before using book imports.' });
    if (context.institution && !req.institution) {
      const institution = await require('../models/Institution').findById(context.institution).lean();
      if (!institution || institution.status !== 'active') return res.status(403).json({ message: 'Institution access is unavailable.' });
      req.institution = institution;
    }
    return access.storage.run(context, () => require('../services/institutionFeatures').enforceFeature(req,res,()=>require('./sharedContentWrite')(req, res, next)));
  } catch (error) {
    if (error.statusCode === 403) return res.status(403).json({ message: error.message });
    console.error('Unable to load authenticated account:', error.name);
    return res.status(503).json({ success: false, message: 'Sign-in is temporarily unavailable.' });
  }
};

exports.optionalProtect = (req, res, next) => req.get('Authorization') ? exports.protect(req, res, next) : access.storage.run({ institution: null }, next);
exports.mainOnly = (req, res, next) => access.isMain(req.user) ? next() : res.status(403).json({ message: 'Only the Main Admin can perform this action.' });
exports.authorizeLearner = (req,res,next) => req.user?.role === 'student' || require('../services/institutionFeatures').isFaculty(req.user) ? next() : res.status(403).json({message:'A student or enabled faculty learning account is required.'});

// Grant access to specific roles
exports.authorizeRoles = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'User not authenticated' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `User role '${req.user.role}' is not authorized to access this route`
      });
    }
    next();
  };
};
