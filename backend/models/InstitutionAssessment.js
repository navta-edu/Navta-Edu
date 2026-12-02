const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 180 },
  description: { type: String, maxlength: 3000, default: '' },
  classLevel: { type: String, required: true, maxlength: 40 },
  section: { type: String, default: '', maxlength: 30 },
  duration: { type: Number, required: true, min: 1, max: 300 },
  opensAt: { type: Date, required: true },
  closesAt: { type: Date, required: true },
  status: { type: String, enum: ['published', 'archived'], default: 'published' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  questions: { type: [mongoose.Schema.Types.Mixed], required: true, select: false },
  totalMarks: { type: Number, required: true },
}, { timestamps: true });
schema.plugin(require('../services/institutionAccess').tenantPlugin);
schema.index({ institution: 1, status: 1, classLevel: 1, opensAt: -1 });
module.exports = mongoose.model('InstitutionAssessment', schema);
