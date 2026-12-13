const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  kind: { type: String, enum: ['pdf', 'generate'], required: true, immutable: true },
  key: { subject: String, classLevel: String, exam: String, chapter: String },
  output: { type: String, enum: ['both', 'cards', 'flowcharts'], default: 'both', immutable: true },
  status: { type: String, enum: ['queued', 'processing', 'completed', 'failed'], default: 'queued', index: true },
  active: { type: Boolean, default: true },
  progress: { type: mongoose.Schema.Types.Mixed, default: { stage: 'queued', message: 'Revision draft is queued.' } },
  draft: { type: mongoose.Schema.Types.Mixed, default: null },
  documentInfo: { type: mongoose.Schema.Types.Mixed, default: null },
  error: { type: mongoose.Schema.Types.Mixed, default: null },
  heartbeatAt: { type: Date, default: Date.now, required: true },
  completedAt: Date,
  expiresAt: { type: Date, default: () => new Date(Date.now() + 24 * 60 * 60 * 1000), index: { expires: 0 } },
}, { timestamps: true });
schema.index({ createdBy: 1 }, { unique: true, partialFilterExpression: { active: true } });
schema.plugin(require('../services/institutionAccess').tenantPlugin, { shared: false });
module.exports = mongoose.models.ChapterRevisionImportJob || mongoose.model('ChapterRevisionImportJob', schema);
