// models/ResetToken.js
const mongoose = require('mongoose');

const resetTokenSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true, required: true },
  jti: { type: String, unique: true, required: true },
  expiresAt: { type: Date, required: true, index: true },
  used: { type: Boolean, default: false, index: true },
  usedAt: { type: Date }
}, { timestamps: true });

module.exports = mongoose.model('ResetToken', resetTokenSchema);
