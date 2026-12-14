const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true, index: true },
  status: { type: String, enum: ['preview', 'archived', 'undone'], default: 'preview' },
  filters: { type: mongoose.Schema.Types.Mixed, default: {} },
  groups: { type: [mongoose.Schema.Types.Mixed], default: [] },
  backups: { type: [mongoose.Schema.Types.Mixed], default: [] },
  scanned: Number, protectedGroups: Number, incomplete: Boolean,
  previewExpiresAt: { type: Date, required: true },
  archivedAt: Date, undoneAt: Date,
  expiresAt: { type: Date, default: () => new Date(Date.now() + 30 * 86400000), index: { expires: 0 } },
}, { timestamps: true });
schema.plugin(require('../services/institutionAccess').tenantPlugin, { shared: false });
module.exports = mongoose.models.QuestionDuplicateCleanup || mongoose.model('QuestionDuplicateCleanup', schema);
