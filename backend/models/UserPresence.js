const mongoose = require('mongoose');
const activities = require('../config/siteActivities.json');

// Platform operational status. Identity is always taken from the signed-in user.
// Only the Main Admin may read it; no URLs, answers, keystrokes or IPs are stored.
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tabId: { type: String, required: true, maxlength: 80 },
  sessionVersion: { type: Number, required: true },
  sequence: { type: Number, default: 0, min: 0, max: Number.MAX_SAFE_INTEGER, validate: Number.isSafeInteger },
  activityKey: { type: String, enum: activities.map(item => item.key), required: true },
  visible: { type: Boolean, default: false },
  connected: { type: Boolean, default: true },
  lastInteractionAt: { type: Date, required: true },
  lastSeenAt: { type: Date, required: true },
});
schema.index({ user: 1, tabId: 1 }, { unique: true });
schema.index({ lastSeenAt: 1 }, { expireAfterSeconds: 86400 });
module.exports = mongoose.models.UserPresence || mongoose.model('UserPresence', schema);
