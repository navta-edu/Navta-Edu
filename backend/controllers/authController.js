
const User = require('../models/User');
const Student = require('../models/Student');
const Teacher = require('../models/Teacher');
const Streak = require('../models/Streak');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const { isPortalTestEmail, isPortalTestRole, provisionPortalTestUser } = require('../services/portalTest');

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const institutionAccess = require('../services/institutionAccess');

// Generate JWT
const getSignedToken = (id, version = 0) => {
  return jwt.sign(
    { id, v: version },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '30d' }
  );
};

// Send authentication response
const sendTokenResponse = async (user, statusCode, res) => {
  const institution=user.institution?await require('../models/Institution').findById(user.institution).lean():null;
  const token = getSignedToken(user._id, user.sessionVersion || 0);

  return res.status(statusCode).json({
    success: true,
    token,
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      ...institutionAccess.accountFields(user, institution),
      isVerified: user.isVerified,
      emailVerifiedAt: user.emailVerifiedAt,
      isProfileComplete: user.isProfileComplete,
      classLevel: user.classLevel || ''
    }
  });
};

// @route POST /api/auth/register
exports.register = async (req, res) => {
  try {
    req.body ||= {};
    if(typeof req.body.password==='string'&&(req.body.password.length<12||Buffer.byteLength(req.body.password)>72))return res.status(400).json({message:'Use a password with at least 12 characters and at most 72 UTF-8 bytes.'});
    if(typeof req.body.name==='string')req.body.name=req.body.name.trim();
    if(typeof req.body.name==='string'&&req.body.name.length>160||typeof req.body.email==='string'&&req.body.email.length>254)return res.status(400).json({message:'Check the length of your name and email.'});
    if((req.body.role||'student')==='student'){const level=require('../services/institutionDirectory').className(req.body.classLevel);if(!require('../config/classLevels.json').includes(level))return res.status(400).json({message:'Choose Class 6 through Class 12.'});req.body.classLevel=level;}
    if (typeof req.body.email !== 'string' || typeof req.body.name !== 'string' || typeof req.body.password !== 'string') return res.status(400).json({ message: 'Enter a name, email and password.' });
    req.body.email = req.body.email.trim().toLowerCase();
    if (['institution', 'institutionId', 'institutionCode', 'adminTier', 'permissions', 'assignedInstitutions'].some(key => Object.hasOwn(req.body, key))) return res.status(403).json({ message: 'Institution accounts are registered by the Main Admin only.' });
    const {
      name,
      email,
      password,
      role,
      stream,
      classLevel,
      qualification,
      bio
    } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide name, email and password'
      });
    }

    if ((role !== undefined && !isPortalTestRole(role)) || isPortalTestEmail(email)) {
      return res.status(400).json({ success: false, message: 'Select a valid account type and email.' });
    }

    if (role === 'student' && !classLevel) {
      return res.status(400).json({
        success: false,
        message: 'Please select your class'
      });
    }

    const userExists = await User.findOne({ email }).collation({ locale: 'en', strength: 2 });

    if (userExists) {
      return res.status(400).json({
        success: false,
        message: 'User already exists'
      });
    }

    const user = await User.create({
      name,
      email,
      password,
      role: role || 'student',
      classLevel: (role || 'student') === 'student'
        ? (classLevel || '')
        : ''
    });

    if (user.role === 'student') {
      await Student.create({
        user: user._id,
        stream: stream || 'General'
      });

      await Streak.create({
        user: user._id,
        currentStreak: 1,
        longestStreak: 1,
        lastActiveDate: new Date()
      });
    } else if (user.role === 'teacher') {
      await Teacher.create({
        user: user._id,
        qualification: qualification || 'Qualified Educator',
        bio: bio || '',
        subjects: []
      });
    }

    return sendTokenResponse(user, 201, res);
  } catch (err) {
    console.error('Registration error:', err.name,err.code);
    return res.status(500).json({
      success: false,
      message: err.name==='ValidationError'?'Check the required account fields.':'Your account could not be created. Please retry.'
    });
  }
};

// @route POST /api/auth/login
exports.login = async (req, res) => {
  try {
    req.body ||= {};
    if(typeof req.body.password==='string'&&Buffer.byteLength(req.body.password)>72||typeof req.body.email==='string'&&req.body.email.length>254)return res.status(400).json({message:'Check your email and password length.'});
    if(req.body.classLevel){const level=require('../services/institutionDirectory').className(req.body.classLevel);if(!require('../config/classLevels.json').includes(level))return res.status(400).json({message:'Choose Class 6 through Class 12.'});req.body.classLevel=level;}
    if (typeof req.body.email !== 'string' || typeof req.body.password !== 'string') return res.status(400).json({ message: 'Enter your email and password.' });
    req.body.email = req.body.email.trim();
    const { email, password, classLevel } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password'
      });
    }

    const user = await User.findOne({ email }).select('+password') ||
      await User.findOne({ email: email.toLowerCase() }).select('+password');

    if (!user || user.portalTestOwner || !(await user.matchPassword(password))) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    // Save a selected class if provided by the login page.
    // If none is provided, retain the class already saved on the account.
    if (user.isActive === false) return res.status(403).json({ message: 'This account is suspended.' });
    if (user.role === 'student' && classLevel && !user.institution) {
      user.classLevel = classLevel;
      await user.save();
    }

    if(user.role==='student')await require('../services/loginStreak').update(user._id);

    return sendTokenResponse(user, 200, res);
  } catch (err) {
    console.error('Login error:', err.name,err.code);
    return res.status(500).json({
      success: false,
      message:'Sign-in is temporarily unavailable. Please retry.'
    });
  }
};

// @route GET /api/auth/me
exports.getMe = async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const user = req.user;

    let profile = null;
    let streak = null;
    let learningProfile = null;
    const institution=req.institution;

    if (user.role === 'student') {
      profile = await Student.findOne({
        user: user._id
      }).populate('rewardsRedeemed.reward');

      streak = await Streak.findOne({ user: user._id });
    } else if (user.role === 'teacher') {
      profile = await Teacher.findOne({ user: user._id });
    }

    if (require('../services/institutionFeatures').isFaculty(user)) {
      const learning = await require('../services/facultyLearning').ensureLearningProfile(user);
      learningProfile = learning.profile;
      streak = learning.streak;
    }

    return res.status(200).json({
      success: true,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        ...institutionAccess.accountFields(user, institution),
        isVerified: user.isVerified,
      emailVerifiedAt: user.emailVerifiedAt,
        isProfileComplete: user.isProfileComplete,
        classLevel: user.classLevel || ''
      },
      profile,
      learningProfile,
      institution: req.institution || null,
      streak,
      ...(req.portalTest ? { portalTest: { role: req.portalTest.role } } : {})
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message
    });
  }
};

exports.startPortalTest = async (req, res) => {
  if (!institutionAccess.isMain(req.user)) return res.status(403).json({ message: 'Only Main Admin can test other portals.' });
  res.set('Cache-Control', 'no-store');
  const { role } = req.body || {};
  if (!isPortalTestRole(role)) {
    return res.status(400).json({ success: false, message: 'Select Student or Educator.' });
  }
  try {
    await provisionPortalTestUser(req.user._id, role);
    return res.json({ success: true, role });
  } catch (error) {
    console.error('Unable to prepare portal test profile:', error.name, error.code);
    return res.status(500).json({ success: false, message: 'Unable to open the test portal. Please try again.' });
  }
};

// @route POST /api/auth/verify-email
exports.verifyEmail = async (req,res) => {try{return res.status(202).json({message:await require('../services/accountChallenges').request(req.user.email,'verify',req.ip)});}catch(e){return res.status(e.statusCode||503).json({message:e.statusCode?e.message:'Email delivery is temporarily unavailable.'});}};

// @route POST /api/auth/forgot-password
exports.forgotPassword = async (req,res) => {try{return res.status(202).json({message:await require('../services/accountChallenges').request(req.body?.email,'reset',req.ip)});}catch(e){return res.status(e.statusCode||503).json({message:e.statusCode?e.message:'Email delivery is temporarily unavailable.'});}};

// @route POST /api/auth/google
exports.googleAuth = async (req, res) => {
  try {
    const { credential, classLevel } = req.body;

    if (typeof credential!=='string'||!credential||credential.length>8192) {
      return res.status(400).json({
        success: false,
        message: 'Google credential is required'
      });
    }

    if(classLevel&&!require('../config/classLevels.json').includes(require('../services/institutionDirectory').className(classLevel)))return res.status(400).json({message:'Choose Class 6 through Class 12.'});
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(500).json({
        success: false,
        message: 'Google authentication is not configured on the server'
      });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID
    });

    const payload = ticket.getPayload();

    if (!payload || !payload.email || !payload.email_verified) {
      return res.status(401).json({
        success: false,
        message: 'Invalid Google account information'
      });
    }

    const {
      sub: googleId,
      email,
      name,
      picture
    } = payload;

    let user = await User.findOne({
      $or: [{ googleId }, { email }]
    });

    if (user?.portalTestOwner || isPortalTestEmail(email)) {
      return res.status(401).json({ success: false, message: 'Google authentication failed' });
    }

    if (user) {
      if (!user.googleId) user.googleId = googleId;
      if (!user.emailVerifiedAt) user.emailVerifiedAt = new Date();
      if (picture && !user.avatar) user.avatar = picture;

      if (user.isActive === false) return res.status(403).json({ message: 'This account is suspended.' });
      if (classLevel && user.role === 'student' && !user.institution) {
        user.classLevel = classLevel;
      }

      await user.save();
    } else {
      user = await User.create({
        name,
        email,
        googleId,
        avatar: picture || '',
        role: 'student',
        classLevel: classLevel || '',
        isVerified: true,
        emailVerifiedAt: new Date()
      });

      await Student.create({
        user: user._id,
        stream: 'General'
      });

      await Streak.create({
        user: user._id,
        currentStreak: 1,
        longestStreak: 1,
        lastActiveDate: new Date()
      });
    }

    return sendTokenResponse(user, 200, res);
  } catch (err) {
    console.error('Google authentication error:', err.message);

    return res.status(401).json({
      success: false,
      message: 'Google authentication failed'
    });
  }
};

// @route PUT /api/auth/complete-profile
exports.completeProfile = async (req, res) => {
  try {
    if (req.user.institution && (req.body.role && req.body.role !== req.user.role || req.body.classLevel && req.body.classLevel !== req.user.classLevel)) return res.status(403).json({ message: 'Your institution administrator manages account type and class.' });
    const {
      role,
      stream,
      classLevel,
      department,
      schoolName,
      address
    } = req.body;

    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    if (role !== undefined && role !== user.role) {
      if (!isPortalTestRole(role) || !isPortalTestRole(user.role)) {
        return res.status(403).json({ success: false, message: 'This account type cannot be changed here.' });
      }
      user.role = role;
    }
    if (stream) user.stream = stream;
    if (classLevel) user.classLevel = classLevel;
    if (department) user.department = department;
    if (schoolName) user.schoolName = schoolName;
    if (address) user.address = address;

    if (user.role === 'student') {
      const existingStudent = await Student.findOne({
        user: user._id
      });

      if (!existingStudent) {
        await Student.create({
          user: user._id,
          stream: stream || 'General'
        });
      } else if (stream) {
        existingStudent.stream = stream;
        await existingStudent.save();
      }
    } else if (user.role === 'teacher') {
      const existingTeacher = await Teacher.findOne({
        user: user._id
      });

      if (!existingTeacher) {
        await Teacher.create({
          user: user._id,
          qualification: 'Qualified Educator',
          bio: '',
          subjects: []
        });
      }
    }

    user.isProfileComplete = true;
    await user.save();

    return res.status(200).json({
      success: true,
      user
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message
    });
  }
};

// Public auth handlers look up credentials across institutions; no membership fields are accepted.
for (const name of ['register', 'login', 'googleAuth', 'forgotPassword']) {
  const handler = exports[name];
  exports[name] = (req, res, next) => institutionAccess.system(() => handler(req, res, next));
}
exports.changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || Buffer.byteLength(currentPassword)>72 || typeof newPassword !== 'string' || newPassword.length < 12 || Buffer.byteLength(newPassword) > 72 || newPassword === currentPassword) return res.status(400).json({ message: 'Use a different password with at least 12 characters and at most 72 UTF-8 bytes.' });
  try {
    const account = await institutionAccess.system(() => User.findById(req.user.id).select('+password'));
    if (!account || !await account.matchPassword(currentPassword)) return res.status(400).json({ message: 'Current password is incorrect.' });
    account.password = newPassword; account.mustChangePassword = false; await institutionAccess.system(() => account.save());
    return sendTokenResponse(account, 200, res);
  } catch { res.status(500).json({ message: 'Unable to change your password. Try again.' }); }
};
