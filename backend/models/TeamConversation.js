const mongoose = require('mongoose');

// NAVTA staff chat is a platform workspace. It deliberately does not inherit
// an institution scope; route queries always require the current participant.
const schema = new mongoose.Schema({
  kind: { type: String, enum: ['direct', 'group'], required: true, immutable: true },
  title: { type: String, required: true, trim: true, maxlength: 140 },
  participants: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    validate: {
      validator(ids) {
        return ids.length >= 2 && ids.length <= 30 &&
          new Set(ids.map(String)).size === ids.length &&
          (this.kind !== 'direct' || ids.length === 2) &&
          (!this.createdBy || ids.some(id => String(id) === String(this.createdBy)));
      },
      message: 'Conversations need 2–30 distinct team members, including their creator.'
    }
  },
  pairKey: { type: String, immutable: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  lastMessageAt: { type: Date, default: Date.now },
  lastMessagePreview: { type: String, default: '', maxlength: 200 }
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ pairKey: 1 }, { unique: true, partialFilterExpression: { pairKey: { $type: 'string' } } });
schema.index({ participants: 1, lastMessageAt: -1, _id: -1 });

module.exports = mongoose.models.TeamConversation || mongoose.model('TeamConversation', schema);
