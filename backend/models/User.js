
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const UserSchema = new mongoose.Schema({
  emailVerifiedAt: { type: Date, default: null },
  adminTier: { type: String, enum: ['main', 'sub'], default: 'sub' },
  permissions: { type: [String], enum: require('../services/institutionAccess').PERMISSIONS, default: [] },
  assignedInstitutions: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Institution' }],
  memberId: { type: String, trim: true, default: '' },
  featureAccess: { type: [String], default: undefined },
  section: { type: String, trim: true, default: '' },
  isActive: { type: Boolean, default: true },
  mustChangePassword: { type: Boolean, default: false },
  sessionVersion: { type: Number, default: 0 },
  name: {
    type: String,
    required: [true, 'Please add a name']
  },
  email: {
    type: String,
    required: [true, 'Please add an email'],
    unique: true,
    match: [
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
      'Please add a valid email'
    ]
  },
  password: {
    type: String,
    minlength: 6,
    validate:{validator:value=>!value||Buffer.byteLength(value)<=72,message:'Passwords must be at most 72 UTF-8 bytes.'},
    select: false,
    required: function () {
      return !this.googleId && !this.portalTestOwner;
    }
  },
  googleId: {
    type: String,
    unique: true,
    sparse: true
  },
  avatar: {
    type: String,
    default: ''
  },
  role: {
    type: String,
    enum: ['student', 'teacher', 'admin', 'external_teacher', 'parent'],
    default: 'student'
  },
  portalTestOwner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    immutable: true
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  isProfileComplete: {
    type: Boolean,
    default: false
  },
  schoolName: {
    type: String,
    default: ''
  },
  department: {
    type: String,
    default: ''
  },
  stream: {
    type: String,
    default: ''
  },
  // Selected school class for the student
  classLevel: {
    type: String,
    default: ''
  },
  address: {
    type: String,
    default: ''
  }
});

UserSchema.index(
  { portalTestOwner: 1, role: 1 },
  {
    unique: true,
    partialFilterExpression: { portalTestOwner: { $type: 'objectId' } }
  }
);
UserSchema.index({ adminTier: 1 }, { unique: true, partialFilterExpression: { adminTier: 'main' } });
UserSchema.index({ institution: 1, role: 1, memberId: 1 }, { unique: true, partialFilterExpression: { institution: { $type: 'objectId' }, memberId: { $type: 'string' } }, collation: { locale: 'en', strength: 2 } });

// Encrypt password using bcrypt
UserSchema.pre('save', async function (next) {
  if (!this.isModified('password') || !this.password) {
    next();
    return;
  }

  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  if (!this.isNew) this.sessionVersion = (this.sessionVersion || 0) + 1;
  next();
});

// Match user-entered password against the stored hash
UserSchema.methods.matchPassword = async function (enteredPassword) {
  if (!this.password) return false;
  return bcrypt.compare(enteredPassword, this.password);
};

UserSchema.plugin(require('../services/institutionAccess').tenantPlugin, { shared: false });

module.exports =
  mongoose.models.User ||
  mongoose.model('User', UserSchema);
