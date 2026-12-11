const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'TeamConversation', required: true, immutable: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  body: { type: String, required: true, maxlength: 3000 },
  clientId: { type: String, required: true, maxlength: 80, match: /^[A-Za-z0-9_-]{8,80}$/, immutable: true }
}, { timestamps: true });

schema.index({ conversation: 1, sender: 1, clientId: 1 }, { unique: true });
schema.index({ conversation: 1, _id: -1 });

module.exports = mongoose.models.TeamMessage || mongoose.model('TeamMessage', schema);
