const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  assessment: { type: mongoose.Schema.Types.ObjectId, ref: 'InstitutionAssessment', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  startedAt: { type: Date, required: true },
  deadline: { type: Date, required: true },
  submittedAt: Date,
  status: { type: String, enum: ['in_progress', 'awaiting_review', 'graded'], default: 'in_progress' },
  answers: { type: [mongoose.Schema.Types.Mixed], default: [], select: false },
  grades: { type: [mongoose.Schema.Types.Mixed], default: [] },
  score: { type: Number, default: 0 },
  totalMarks: { type: Number, required: true },
}, { timestamps: true, optimisticConcurrency: true });
schema.plugin(require('../services/institutionAccess').tenantPlugin);
schema.index({ assessment: 1, user: 1 }, { unique: true });
schema.index({ institution: 1, user: 1 });
module.exports = mongoose.model('InstitutionAttempt', schema);
