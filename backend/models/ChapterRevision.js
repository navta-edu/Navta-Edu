const mongoose = require('mongoose');
const card = new mongoose.Schema({
  front: { type: String, required: true, trim: true, maxlength: 2000 },
  back: { type: String, required: true, trim: true, maxlength: 6000 },
}, { _id: false });
const flow = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  steps: { type: [{ type: String, trim: true, maxlength: 2000 }], validate: value => value.length >= 2 && value.length <= 30 && value.every(Boolean) },
}, { _id: false });
const schema = new mongoose.Schema({
  subject: { type: String, required: true },
  classLevel: { type: String, required: true },
  exam: { type: String, required: true, enum: ['Boards', 'NEET', 'JEE'] },
  chapter: { type: String, required: true },
  cards: { type: [card], validate: value => value.length <= 100 },
  flowcharts: { type: [flow], validate: value => value.length <= 15 },
  published: { type: Boolean, default: false },
  revision: { type: Number, default: 1 },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
schema.index({ institution: 1, subject: 1, classLevel: 1, exam: 1, chapter: 1 }, { unique: true });
schema.plugin(require('../services/institutionAccess').tenantPlugin, { shared: true });

module.exports = mongoose.model('ChapterRevision', schema);
