// routes/storyRoutes.js
const express = require('express');
const router = express.Router();
const Story = require('../models/Story');
const authenticate = require('../middleware/authenticate');

// Sanitation (CommonJS, avec extension .js)
const { sanitizeFields } = require('../middleware/sanitizeHtml.js');

// Rate limiters (création stricte / édition plus souple)
const { createWorkLimiter, updateWorkLimiter } =
  require('../middleware/rateLimiters.js');

// ---------------------------------------------------------------------
// Créer une story  (limite stricte + sanitation)
// ---------------------------------------------------------------------
router.post(
  '/',
  authenticate,
  createWorkLimiter, // anti-spam publications
  // title = texte simple, description = HTML riche, content = HTML riche
  sanitizeFields({ title: 'text', description: 'html', content: 'html' }),
  async (req, res) => {
    try {
      const title = (req.body.title || '').trim();
      const description = req.body.description || '';
      const content = typeof req.body.content === 'string' ? req.body.content : '';
      const { genre, recueil, publicationDate } = req.body;

      // validations simples
      if (!title) {
        return res.status(400).json({ error: 'Les champs "title" et "content" sont obligatoires.' });
      }
      if (genre === 'nouvelle' && !recueil) {
        return res.status(400).json({ error: 'recueil obligatoire pour une nouvelle' });
      }

      const newStory = new Story({
        title,           // déjà nettoyé
        description,     // déjà nettoyé
        content,         // vide autorisé
        genre,
        recueil,
        author: req.user.id,
        publicationDate,
      });

      let savedStory = await newStory.save();
      savedStory = await savedStory.populate('author', 'username');
      return res.status(201).json(savedStory);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  }
);

// ---------------------------------------------------------------------
// Récupérer toutes les stories
// ---------------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const stories = await Story.find().populate('author', 'username');
    return res.status(200).json(stories);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// Récupérer une story par ID
// ---------------------------------------------------------------------
router.get('/:id', async (req, res) => {
  try {
    const story = await Story.findById(req.params.id)
      .populate('author', 'username')
      .populate('recueil', 'title');
    if (!story) {
      return res.status(404).json({ error: 'Story not found' });
    }
    return res.status(200).json(story);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// Mettre à jour une story (limite plus large + sanitation)
// ---------------------------------------------------------------------
router.put(
  '/:id',
  authenticate,
  updateWorkLimiter, // compatible autosave
  sanitizeFields({ title: 'text', description: 'html', content: 'html' }),
  async (req, res) => {
    try {
      const updateData = {};
      if (req.body.title !== undefined)           updateData.title = (req.body.title || '').trim();       // nettoyé
      if (req.body.description !== undefined)     updateData.description = req.body.description;           // nettoyé
      if (req.body.content !== undefined)         updateData.content = req.body.content;                   // nettoyé
      if (req.body.publicationDate !== undefined) updateData.publicationDate = req.body.publicationDate;
      if (req.body.recueil !== undefined)         updateData.recueil = req.body.recueil;

      if (Object.keys(updateData).length === 0) {
        return res.status(400).json({ error: 'Aucune donnée à mettre à jour.' });
      }

      let updatedStory = await Story.findByIdAndUpdate(
        req.params.id,
        updateData,
        { new: true, runValidators: true }
      ).populate('author', 'username');

      if (!updatedStory) {
        return res.status(404).json({ error: 'Story not found' });
      }
      return res.status(200).json(updatedStory);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  }
);

// ---------------------------------------------------------------------
// Supprimer une story (si recueil => supprime ses nouvelles)
// ---------------------------------------------------------------------
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const recueil = await Story.findById(req.params.id);
    if (!recueil) return res.status(404).json({ error: 'Story not found' });

    if (recueil.genre === 'recueil') {
      await Story.deleteMany({ recueil: recueil._id });
    }
    await recueil.deleteOne();
    return res.status(200).json({ message: 'Recueil (et ses nouvelles) supprimé' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// DELETE /stories?recueil=<id> : supprimer toutes les nouvelles d’un recueil
// ---------------------------------------------------------------------
router.delete('/', authenticate, async (req, res) => {
  if (!req.query.recueil) {
    return res.status(400).json({ error: 'recueil id manquant' });
  }
  await Story.deleteMany({ recueil: req.query.recueil, genre: 'nouvelle' });
  return res.status(200).json({ message: 'Nouvelles du recueil supprimées' });
});

// ---------------------------------------------------------------------
// Toggle like/dislike (inchangé) — (optionnel) tu peux ajouter un petit rate-limit ici aussi
// ---------------------------------------------------------------------
async function toggleVote(action, req, res) {
  try {
    const doc = await Story.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Introuvable.' });
    const uid = req.user.id;

    doc.likedBy = doc.likedBy || [];
    doc.dislikedBy = doc.dislikedBy || [];

    const liked = doc.likedBy.includes(uid);
    const disliked = doc.dislikedBy.includes(uid);

    if (action === 'like') {
      if (liked) { doc.likes--; doc.likedBy.pull(uid); }
      else { if (disliked) { doc.dislikes--; doc.dislikedBy.pull(uid); } doc.likes++; doc.likedBy.push(uid); }
    } else {
      if (disliked) { doc.dislikes--; doc.dislikedBy.pull(uid); }
      else { if (liked) { doc.likes--; doc.likedBy.pull(uid); } doc.dislikes++; doc.dislikedBy.push(uid); }
    }

    await doc.save();
    return res.status(200).json({
      message: action === 'like'
        ? (liked ? 'Like annulé' : 'Like ajouté')
        : (disliked ? 'Dislike annulé' : 'Dislike ajouté'),
      likes: doc.likes,
      dislikes: doc.dislikes,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Erreur serveur.' });
  }
}

router.post('/:id/like', authenticate, (req, res) => toggleVote('like', req, res));
router.post('/:id/dislike', authenticate, (req, res) => toggleVote('dislike', req, res));

module.exports = router;
