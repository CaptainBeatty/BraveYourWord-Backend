// routes/nouvelleRoutes.js
const express = require('express');
const router = express.Router();
const Nouvelle = require('../models/Nouvelle');
const authenticate = require('../middleware/authenticate');

// ⬇️ AJOUTS
const { sanitizeFields } = require('../middleware/sanitizeHtml.js');
const { createWorkLimiter, updateWorkLimiter } =
  require('../middleware/rateLimiters.js');

// ---------------------------------------------------------------------
// Créer une nouvelle  (limite stricte + sanitation)
// ---------------------------------------------------------------------
router.post(
  '/',
  authenticate,
  createWorkLimiter,                           // anti-spam de créations
  sanitizeFields({ title: 'text', content: 'html' }),
  async (req, res) => {
    try {
      const title = (req.body.title || '').trim();
      const content = typeof req.body.content === 'string' ? req.body.content : '';
      const recueil = req.body.recueil;       // facultatif selon ton modèle

      if (!title) {
        return res.status(400).json({ error: 'Les champs "title" et "content" sont obligatoires.' });
      }

      const newNouvelle = new Nouvelle({
        title,                // déjà nettoyé (texte)
        content,              // vide autorisé
        recueil,
        author: req.user.id,
      });

      const savedNouvelle = await newNouvelle.save();
      await savedNouvelle.populate('author', 'username');
      return res.status(201).json(savedNouvelle);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  }
);

// ---------------------------------------------------------------------
// Lister les nouvelles (option ?recueil=...)
// ---------------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const query = {};
    if (req.query.recueil) query.recueil = req.query.recueil;

    const nouvelles = await Nouvelle.find(query).populate('author', 'username');
    return res.status(200).json(nouvelles);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// Récupérer une nouvelle
// ---------------------------------------------------------------------
router.get('/:id', async (req, res) => {
  try {
    const nouvelle = await Nouvelle.findById(req.params.id)
      .populate('author', 'username');

    if (!nouvelle) return res.status(404).json({ error: 'Nouvelle non trouvée' });
    return res.status(200).json(nouvelle);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// Mettre à jour une nouvelle (limite plus large + sanitation)
// ---------------------------------------------------------------------
router.put(
  '/:id',
  authenticate,
  updateWorkLimiter,                           // compatible autosave
  sanitizeFields({ title: 'text', content: 'html' }),
  async (req, res) => {
    try {
      const update = {};
      if (req.body.title !== undefined)   update.title = (req.body.title || '').trim();
      if (req.body.content !== undefined) update.content = req.body.content;
      if (req.body.recueil !== undefined) update.recueil = req.body.recueil;

      if (Object.keys(update).length === 0) {
        return res.status(400).json({ error: 'Aucune donnée à mettre à jour.' });
      }

      const nouvelle = await Nouvelle.findByIdAndUpdate(
        req.params.id,
        { $set: update },
        { new: true, runValidators: true }
      ).populate('author', 'username');

      if (!nouvelle) return res.status(404).json({ error: 'Nouvelle non trouvée' });
      return res.status(200).json(nouvelle);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  }
);

// ---------------------------------------------------------------------
// Supprimer une nouvelle
// ---------------------------------------------------------------------
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const deleted = await Nouvelle.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Nouvelle non trouvée' });

    return res.status(200).json({ message: 'Nouvelle supprimée avec succès.' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
