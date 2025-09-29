// models/Nouvelle.js
const mongoose = require('mongoose');
const { Schema } = mongoose;

const nouvelleSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    content: { type: String, default: '', maxlength: 500000 }, // HTML autorisé (sanitization côté routes)

    // ⚠️ Correction : référence vers 'Story' (un recueil est une Story avec genre: 'recueil')
    recueil: { type: Schema.Types.ObjectId, ref: 'Story', required: true },

    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    publicationDate: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Pour lister les nouvelles d’un recueil par date
nouvelleSchema.index({ recueil: 1, publicationDate: -1 });

module.exports = mongoose.model('Nouvelle', nouvelleSchema);
