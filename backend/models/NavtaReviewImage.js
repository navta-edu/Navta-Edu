const mongoose = require('mongoose');

// Keep a temporary, tenant-scoped receipt for images attached before a
// question exists. Published questions retain their own image references.
const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  url: { type: String, required: true },
  publicId: String,
  width: Number,
  height: Number,
  imageContentHash: String,
  expiresAt: { type: Date, required: true, expires: 0 },
});
schema.plugin(require('../services/institutionAccess').tenantPlugin, { shared: false });
schema.index({ owner: 1, institution: 1, url: 1 });
module.exports = mongoose.models.NavtaReviewImage || mongoose.model('NavtaReviewImage', schema);
