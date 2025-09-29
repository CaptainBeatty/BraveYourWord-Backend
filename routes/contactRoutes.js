// routes/contactRoutes.js
const express = require('express');
const nodemailer = require('nodemailer');
require('dotenv').config();

const { contactLimiter, contactEmailLimiter } = require('../middleware/rateLimiters.js');
const { sanitizeFields } = require('../middleware/sanitizeHtml.js');

const router = express.Router();

/* ---------- Sécurité légère spécifique à /contact ---------- */
// N'accepte que du JSON (évite un POST cross-site <form> classique)
function jsonOnly(req, res, next) {
  if (req.method === 'POST' && !req.is('application/json')) {
    return res.status(415).json({ error: 'Content-Type application/json requis.' });
  }
  next();
}

// Honeypot (champ caché) + délai minimal (anti-bot simple et efficace)
function antiBot(req, res, next) {
  const { hp_field, startedAt } = req.body || {};
  if (hp_field) return res.status(200).json({ ok: true }); // bot attrapé → réponse neutre
  const t0 = Number(startedAt);
  if (!t0 || (Date.now() - t0) < 1200) return res.status(200).json({ ok: true }); // trop rapide
  next();
}

/* ---------- Validation ---------- */
const ALLOWED_TYPES = new Set(['contact', 'signalement']);
const ALLOWED_REASONS = new Set([
  'apologie_ou_incitations_violence',
  'pedopornographie',
  'terrorisme',
  'diffamation',
  'atteinte_vie_privee',
  'contrefacon',
  'autre_illegal',
]);

function isEmail(s) {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
}

function isHttpUrl(s) {
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') && s.length <= 2000;
  } catch {
    return false;
  }
}

/* ---------- Mailer ---------- */
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
});

transporter.verify((error) => {
  if (error) console.error('Erreur de configuration Nodemailer:', error);
  else console.log('Serveur prêt à envoyer des emails.');
});

/* ---------- Route ---------- */
router.post(
  '/contact',
  jsonOnly,
  contactLimiter,          // limite par IP
  contactEmailLimiter,     // + limite par email
  antiBot,                 // honeypot + délai minimal
  sanitizeFields({
    name: 'text',
    email: 'text',
    message: 'text',
    reportedUrl: 'text',
    legalReason: 'text',
    type: 'text',
    goodFaith: 'text',
  }),
  async (req, res) => {
    try {
      const {
        type = 'contact',
        name = '',
        email = '',
        message = '',
        reportedUrl = '',
        legalReason = '',
        goodFaith = '',
      } = req.body;

      // Normalisation
      const _type = String(type).trim().toLowerCase();
      const _name = String(name).trim();
      const _email = String(email).trim().toLowerCase();
      const _message = String(message).trim();
      const _url = String(reportedUrl).trim();
      const _reason = String(legalReason).trim();
      const _goodFaith = String(goodFaith).toLowerCase() === 'true' || goodFaith === true;

      // Champs communs
      if (!_email || !isEmail(_email)) return res.status(400).json({ error: 'Email invalide.' });
      if (_message.length < 10 || _message.length > 2000) {
        return res.status(400).json({ error: 'Message: entre 10 et 2000 caractères.' });
      }
      if (!ALLOWED_TYPES.has(_type)) return res.status(400).json({ error: 'Type invalide.' });

      // Spécifique "signalement"
      let subject = 'Contact';
      let signalementBlock = '';
      if (_type === 'signalement') {
        if (!isHttpUrl(_url)) return res.status(400).json({ error: 'URL de signalement invalide.' });
        if (!ALLOWED_REASONS.has(_reason)) return res.status(400).json({ error: 'Motif invalide.' });
        if (!_goodFaith) return res.status(400).json({ error: 'Déclaration de bonne foi requise.' });
        subject = 'Signalement de contenu';
        signalementBlock =
`Type: signalement
URL signalée: ${_url}
Motif: ${_reason}
Bonne foi: ${_goodFaith ? 'oui' : 'non'}

`;
      }

      // Envoi email (From = ton domaine ; Reply-To = expéditeur vérifié)
      await transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: process.env.EMAIL_USER,
        replyTo: _name ? `${_name} <${_email}>` : _email,
        subject,
        text:
`De: ${_name || '[anonyme]'} <${_email}>

${signalementBlock}Message:
${_message}
`,
      });

      // Réponse neutre pour ne pas “entraîner” les bots
      return res.status(200).json({ ok: true });
    } catch (error) {
      console.error("Erreur lors de l'envoi de l'email:", error);
      return res.status(500).json({ error: "Erreur lors de l'envoi de l'email." });
    }
  }
);

module.exports = router;
