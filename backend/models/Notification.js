const mongoose = require('mongoose');
const { Schema } = mongoose;
const id = Schema.Types.ObjectId;

// A release or announcement has one immutable audience snapshot. The inbox is
// account-wide, including for admins who switch the institution in their toolbar.
const notification = new Schema({
  key: { type: String, required: true, unique: true, maxlength: 200 },
  kind: { type: String, enum: ['release', 'announcement', 'chat', 'message', 'test'], required: true },
  title: { type: String, required: true, maxlength: 120 },
  summary: { type: String, required: true, maxlength: 220 },
  body: { type: String, required: true, maxlength: 3000 },
  path: { type: String, default: '', maxlength: 400 },
  audienceLabel: String,
  recipientCount: { type: Number, required: true },
  trackable: { type: Boolean, required: true },
  createdAt: { type: Date, default: Date.now, required: true },
});
notification.index({ trackable: 1, createdAt: -1, _id: -1 });

// Per-recipient rows keep large broadcasts out of a single growing document.
const receipt = new Schema({
  notification: { type: id, ref: 'Notification', required: true },
  recipient: { type: id, ref: 'User', required: true },
  role: { type: String, required: true },
  institution: { type: id, default: null },
  // Omitted on legacy rows, null for non-chat notifications.
  conversation: id,
  createdAt: { type: Date, required: true },
  readAt: { type: Date, default: null },
});
receipt.index({ notification: 1, recipient: 1 }, { unique: true });
receipt.index({ recipient: 1, readAt: 1, createdAt: -1, notification: -1 });
receipt.index({ recipient: 1, createdAt: -1, notification: -1 });
receipt.index({ notification: 1, readAt: -1, recipient: 1 });

module.exports = {
  Notification: mongoose.models.Notification || mongoose.model('Notification', notification),
  Receipt: mongoose.models.NotificationReceipt || mongoose.model('NotificationReceipt', receipt),
};
