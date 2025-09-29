// routes/commentRoutes.js
const express = require('express');
const authenticate = require('../middleware/authenticate');
const Comment = require('../models/Comment');
const { sanitizeFields } = require('../middleware/sanitizeHtml.js');

// ⬇️ AJOUT : limiter dédié aux commentaires
const { createCommentLimiter } = require('../middleware/rateLimiters.js');

const router = express.Router();

/**
 * POST /comments
 * Ajouter un commentaire (ou une réponse)
 * - content : texte uniquement (balises supprimées)
 */
router.post(
  '/',
  authenticate,
  createCommentLimiter,                 // ⬅️ rate limit appliqué ici
  sanitizeFields({ content: 'text' }),
  async (req, res) => {
    try {
      const { storyId, content, parentId } = req.body;

      if (!storyId || typeof content !== 'string' || content.trim().length === 0) {
        return res
          .status(400)
          .json({ error: 'Les champs "storyId" et "content" sont obligatoires.' });
      }

      const newComment = new Comment({
        storyId,
        userId: req.user.id,
        content,                // déjà nettoyé (texte brut)
        parentId: parentId || null,
      });

      await newComment.save();
      const populatedComment = await newComment.populate('userId', 'username');

      return res.status(201).json(populatedComment);
    } catch (err) {
      console.error("Erreur lors de l'ajout du commentaire :", err);
      return res
        .status(500)
        .json({ error: "Erreur lors de l'ajout du commentaire." });
    }
  }
);

/**
 * GET /comments/:storyId
 * Récupérer les commentaires d'une story
 */
router.get('/:storyId', async (req, res) => {
  try {
    const comments = await Comment.find({ storyId: req.params.storyId })
      .populate('userId', 'username')
      .populate('parentId', 'userId content')
      .sort({ createdAt: -1 });

    return res.status(200).json(comments);
  } catch (err) {
    console.error('Erreur lors de la récupération des commentaires :', err);
    return res
      .status(500)
      .json({ error: 'Erreur lors de la récupération des commentaires.' });
  }
});

/**
 * PUT /comments/:id
 * Modifier un commentaire (propriétaire uniquement)
 * - content : texte uniquement (balises supprimées)
 */
router.put(
  '/:id',
  authenticate,
  sanitizeFields({ content: 'text' }),
  async (req, res) => {
    try {
      const { content } = req.body;

      if (typeof content !== 'string' || content.trim().length === 0) {
        return res.status(400).json({ error: 'Le champ "content" est obligatoire.' });
      }

      const comment = await Comment.findById(req.params.id);
      if (!comment) {
        return res.status(404).json({ error: 'Commentaire non trouvé.' });
      }
      if (comment.userId.toString() !== req.user.id) {
        return res.status(403).json({ error: 'Accès interdit.' });
      }

      comment.content = content;      // déjà nettoyé (texte brut)
      comment.updatedAt = Date.now();
      await comment.save();

      const populatedComment = await comment.populate('userId', 'username _id');
      return res.status(200).json(populatedComment);
    } catch (err) {
      console.error('Erreur lors de la modification du commentaire :', err);
      return res
        .status(500)
        .json({ error: 'Erreur lors de la modification du commentaire.' });
    }
  }
);

/**
 * DELETE /comments/:id
 * Supprimer un commentaire (propriétaire uniquement)
 */
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const comment = await Comment.findById(req.params.id);
    if (!comment) {
      return res.status(404).json({ error: 'Commentaire non trouvé.' });
    }
    if (comment.userId.toString() !== req.user.id) {
      return res.status(403).json({ error: 'Accès interdit.' });
    }

    await Comment.findByIdAndDelete(req.params.id);
    return res.status(200).json({ message: 'Commentaire supprimé avec succès.' });
  } catch (err) {
    console.error('Erreur lors de la suppression du commentaire :', err);
    return res
      .status(500)
      .json({ error: 'Erreur lors de la suppression du commentaire.' });
  }
});

module.exports = router;
