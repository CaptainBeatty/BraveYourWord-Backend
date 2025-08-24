// models/Story.js
const mongoose = require('mongoose');
const { Schema } = mongoose;

const storySchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', maxlength: 5000 }, // HTML autorisé (sanitization côté routes)
    content: { type: String, default: '', maxlength: 500000 },   // ~500 Ko; ajuste si besoin
    genre: { type: String, enum: ['roman', 'nouvelle', 'recueil'], required: true },

    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },

    // Pour les contenus datés; garde si tu l’utilises déjà
    publicationDate: { type: Date, default: Date.now },

    // Si tu stockes des URLs d’images associées
    images: [{ type: String, maxlength: 1000 }],

    // Pour les nouvelles rattachées à un recueil : self-ref vers Story
    recueil: { type: Schema.Types.ObjectId, ref: 'Story' },

    // Votes
    likes: { type: Number, default: 0, min: 0 },
    dislikes: { type: Number, default: 0, min: 0 },
    likedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    dislikedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true } // createdAt / updatedAt automatiques
);

// Index utiles (liste par recueil, par auteur, etc.)
storySchema.index({ recueil: 1, genre: 1, publicationDate: -1 });
storySchema.index({ author: 1, publicationDate: -1 });

module.exports = mongoose.model('Story', storySchema);
