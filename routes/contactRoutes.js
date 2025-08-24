// routes/contactRoutes.js
const express = require('express');
const nodemailer = require('nodemailer');
require('dotenv').config();

// ⬇️ Ajouts
const { contactLimiter } = require('../middleware/rateLimiters.js');
const { sanitizeFields } = require('../middleware/sanitizeHtml.js');

const router = express.Router();

// Transporter Nodemailer
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// Vérification de la config mail (log seulement)
transporter.verify((error) => {
  if (error) {
    console.error('Erreur de configuration Nodemailer:', error);
  } else {
    console.log('Serveur prêt à envoyer des emails.');
  }
});

// POST /api/contact
router.post(
  '/contact',
  contactLimiter,                                     // ← rate limit anti-spam
  sanitizeFields({ name: 'text', email: 'text', message: 'text' }), // ← strip HTML
  async (req, res) => {
    try {
      const name = (req.body.name || '').trim();
      const email = (req.body.email || '').toLowerCase().trim();
      const message = (req.body.message || '').trim();

      if (!name || !email || !message) {
        return res.status(400).json({ error: 'Tous les champs sont requis.' });
      }
      // garde-fous simples
      if (message.length > 5000) {
        return res.status(413).json({ error: 'Message trop long.' });
      }
      // email très basique (facultatif; tu peux utiliser "validator" si tu veux être plus strict)
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return res.status(400).json({ error: 'Email invalide.' });
      }

      const mailOptions = {
        from: process.env.EMAIL_USER,                 // bon pour SPF/DKIM
        replyTo: `${name} <${email}>`,               // on peut répondre à l’expéditeur réel
        to: process.env.EMAIL_USER,
        subject: `Nouvelle demande de contact de ${name}`,
        text:
`Vous avez reçu un nouveau message de ${name} (${email}) :

${message}`,
      };

      await transporter.sendMail(mailOptions);
      return res.status(200).json({ message: 'Message envoyé avec succès.' });
    } catch (error) {
      console.error("Erreur lors de l'envoi de l'email:", error);
      return res.status(500).json({ error: "Erreur lors de l'envoi de l'email." });
    }
  }
);

module.exports = router;
