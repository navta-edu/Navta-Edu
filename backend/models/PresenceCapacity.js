const mongoose = require('mongoose');

// A per-user transaction lock bounds new tab/tombstone admission across
// concurrent requests. It contains no activity content or additional identity.
const schema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  revision: { type: Number, default: 0 },
  lastUsedAt: { type: Date, required: true }
});
schema.index({ lastUsedAt: 1 }, { expireAfterSeconds: 86400 });
module.exports = mongoose.models.PresenceCapacity || mongoose.model('PresenceCapacity', schema);
