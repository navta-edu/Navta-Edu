const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 180 },
  message: { type: String, required: true, maxlength: 5000 },
  classLevel: { type: String, default: '', maxlength: 40 },
  section: { type: String, default: '', maxlength: 30 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });
schema.plugin(require('../services/institutionAccess').tenantPlugin);
module.exports = mongoose.model('InstitutionAnnouncement', schema);
