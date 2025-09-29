// routes/authRoutes.js
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const crypto = require('crypto');                            // ✅ jti
const User = require('../models/User');
const Comment = require('../models/Comment');
const authenticate = require('../middleware/authenticate');
require('dotenv').config();
const cloudinary = require('cloudinary').v2;

// ✅ AJOUT : import des rate limiters, y compris resetLimiter
const {
  loginLimiter,
  registerLimiter,
  forgotLimiter,
  resetLimiter,                                             // ✅ assure-toi de l’exposer depuis rateLimiters.js
} = require('../middleware/rateLimiters.js');

// ✅ AJOUT : Jetons de reset persistés (one-time)
const ResetToken = require('../models/ResetToken');         // ✅ crée ce modèle (voir plus bas)

const router = express.Router();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Nodemailer
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
});

const RESET_SECRET = process.env.RESET_SECRET;
const JWT_SECRET = process.env.JWT_SECRET;
const FRONTEND_URL = process.env.FRONTEND_URL;

// Pour contraindre les tokens de reset à un contexte explicite
const RESET_AUD = 'pwd-reset';                              // ✅
const RESET_ISS = 'your-api';                               // ✅
const RESET_TTL = '15m';                                    // ✅ TTL court

/* ----------------------------- REGISTER ----------------------------- */
router.post('/register', registerLimiter, async (req, res) => {
  try {
    const username = (req.body.username || '').trim();
    const email = (req.body.email || '').toLowerCase().trim();
    const password = req.body.password || '';

    if (!username || !email || !password) {
      return res.status(400).json({ error: 'username, email et password sont requis.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) return res.status(400).json({ error: 'Cet utilisateur existe déjà.' });

    const existingUserByUsername = await User.findOne({ username });
    if (existingUserByUsername) {
      return res.status(400).json({ error: "Ce nom d'utilisateur est déjà pris." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = new User({ username, email, password: hashedPassword });
    await newUser.save();

    const welcomeMessage = `Bienvenue sur Liminal !\nHeureux de vous compter parmi nous.`;
    try {
      await transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: email,
        subject: 'Bienvenue chez nous !',
        text: welcomeMessage,
      });
    } catch (e) {
      // ✅ on ne révèle pas l’échec d’envoi
      console.error('[welcome mail error]', e);
    }

    return res.status(201).json({ message: 'Utilisateur enregistré avec succès.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur lors de l'enregistrement." });
  }
});

/* ------------------------------ LOGIN ------------------------------ */
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const email = (req.body.email || '').toLowerCase().trim();
    const password = req.body.password || '';

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ error: 'Identifiants incorrects.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ error: 'Identifiants incorrects.' });
    }

    // Note: pour invalider les sessions après reset, ton middleware authenticate
    // doit vérifier que iat >= user.passwordChangedAt (voir plus bas).
      const isProd = process.env.NODE_ENV === 'production';
      const access = jwt.sign({ id: user._id, email: user.email }, JWT_SECRET, { expiresIn: '15m' });
        res.cookie('access_token', access, {
        httpOnly: true, secure: isProd, sameSite: 'lax', path: '/', maxAge: 15*60*1000, });
        return res.json({ username: user.username, email: user.email, message: 'Connexion réussie.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur lors de la connexion." });
  }
});
// après /login
router.post('/logout', (req, res) => {
  const isProd = process.env.NODE_ENV === 'production';
  return res
    .clearCookie('access_token', { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/' })
    .json({ ok: true });
});

/* ------------------------- FORGOT PASSWORD ------------------------- */
router.post('/forgot-password', forgotLimiter, async (req, res) => {
  const genericMsg = 'Si un compte existe, un email de réinitialisation a été envoyé.'; // ✅
  try {
    const email = (req.body.email || '').toLowerCase().trim();
    const user = await User.findOne({ email });

    if (!user) {
      // ✅ on répond de manière générique
      return res.status(200).json({ message: genericMsg });
    }

    // ✅ jti unique et stockage en base
    const jti = crypto.randomUUID();
    const resetToken = jwt.sign(
      { sub: user._id.toString(), jti },
      RESET_SECRET,
      { expiresIn: RESET_TTL, audience: RESET_AUD, issuer: RESET_ISS }
    );

    // stocker le jeton (état serveur)
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await ResetToken.create({ userId: user._id, jti, expiresAt, used: false });

    const resetLink = `${FRONTEND_URL}/reset-password/${encodeURIComponent(resetToken)}`; // ✅ encodage

    try {
      await transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: user.email,
        subject: 'Réinitialisation de votre mot de passe',
        text: `Cliquez sur ce lien pour réinitialiser votre mot de passe : ${resetLink}`,
      });
    } catch (mailErr) {
      // ✅ on ne révèle pas l’échec d’envoi
      console.error('[reset mail error]', mailErr);
    }

    return res.status(200).json({ message: genericMsg });
  } catch (err) {
    console.error(err);
    // ✅ réponse générique
    return res.status(200).json({ message: 'Si un compte existe, un email de réinitialisation a été envoyé.' });
  }
});

/* -------------------------- RESET PASSWORD ------------------------- */
// ✅ ajouter un rate-limit côté consommation
router.post('/reset-password/:token', resetLimiter, async (req, res) => {
  const genericMsg = 'Si le lien est valide, le mot de passe a été réinitialisé.'; // ✅
  try {
    const { token } = req.params;
    const newPassword = req.body.newPassword || '';

    if (newPassword.length < 8) {
      // volontairement spécifique (UX) mais tu peux aussi rendre ce message générique
      return res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
    }

    // ✅ vérification stricte des claims + maxAge défensif
    const payload = jwt.verify(token, RESET_SECRET, {
      audience: RESET_AUD,
      issuer: RESET_ISS,
      maxAge: RESET_TTL,
    });

    // ✅ vérif état serveur (one-time)
    const rec = await ResetToken.findOne({ userId: payload.sub, jti: payload.jti, used: false });
    if (!rec || rec.expiresAt < new Date()) {
      return res.status(200).json({ message: genericMsg });
    }

    const user = await User.findById(payload.sub);
    if (!user) {
      // ne révèle rien
      return res.status(200).json({ message: genericMsg });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.passwordChangedAt = new Date();                    // ✅ aider à invalider les sessions existantes
    await user.save();

    rec.used = true;                                        // ✅ consommation du jeton
    rec.usedAt = new Date();
    await rec.save();

    // TODO: si tu gères des refresh tokens/sessions persistées, révoque-les ici.
    // await revokeAllSessions(user._id);

    // ✅ réponse neutre
    return res.status(200).json({ message: genericMsg });
  } catch (err) {
    console.error(err);
    // ✅ réponse neutre
    return res.status(200).json({ message: genericMsg });
  }
});

/* ---------------------------- UPDATE EMAIL ------------------------- */
router.put('/update-email', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;
    const email = (req.body.email || '').toLowerCase().trim();

    if (!email) return res.status(400).json({ error: "L'email est requis." });

    const existingUser = await User.findOne({ email });
    if (existingUser && existingUser._id.toString() !== userId) {
      return res.status(400).json({ error: 'Email already used' });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });

    user.email = email;
    await user.save();

    try {
      await transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: email,
        subject: 'Email changed successfully',
        text: 'Glad to see you again. Your email has been successfully changed.',
      });
    } catch (mailErr) {
      console.error('[update-email mail error]', mailErr);  // ✅ on n’échoue pas la requête
    }

    return res.status(200).json({ message: 'Email mis à jour avec succès.' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Erreur lors de la mise à jour de l'email." });
  }
});

/* ------------------------------- ME -------------------------------- */
router.get('/me', authenticate, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });

    return res.json({ email: user.email, username: user.username });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Erreur lors de la récupération du profil.' });
  }
});

/* ------------------------- DELETE ACCOUNT -------------------------- */
// ⚠️ Idem que ton code original : adapte si tu as un modèle Photo.
router.delete('/delete-account', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;
    await Comment.deleteMany({ userId });
    await User.findByIdAndDelete(userId);
    return res.status(200).json({ message: 'Compte et données supprimés avec succès.' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Erreur lors de la suppression du compte.' });
  }
});

module.exports = router;
