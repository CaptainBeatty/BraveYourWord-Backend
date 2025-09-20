// routes/authRoutes.js
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const User = require('../models/User');
const Comment = require('../models/Comment');
const authenticate = require('../middleware/authenticate');
require('dotenv').config();
const cloudinary = require('cloudinary').v2;

// ⬇️ AJOUT : import des rate limiters dédiés à l'auth
const {
  loginLimiter,
  registerLimiter,
  forgotLimiter,
} = require('../middleware/rateLimiters.js');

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

/* ----------------------------- REGISTER ----------------------------- */
// Limite anti-spam sur la création de comptes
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

    const welcomeMessage = `
Bienvenue sur Liminal !
Heureux de vous compter parmi nous.
    `;

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: email,
      subject: 'Bienvenue chez nous !',
      text: welcomeMessage,
    });

    return res.status(201).json({ message: 'Utilisateur enregistré avec succès et email de bienvenue envoyé.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur lors de l'enregistrement." });
  }
});

/* ------------------------------ LOGIN ------------------------------ */
// Limite anti brute-force / credential stuffing
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const email = (req.body.email || '').toLowerCase().trim();
    const password = req.body.password || '';

    const user = await User.findOne({ email });
    if (!user) {
      // message générique pour éviter l’énumération
      return res.status(400).json({ error: 'Identifiants incorrects.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ error: 'Identifiants incorrects.' });
    }

    const token = jwt.sign({ id: user._id, email: user.email }, JWT_SECRET, { expiresIn: '12h' });

    return res.json({ token, username: user.username, message: 'Connexion réussie.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur lors de la connexion." });
  }
});

/* ------------------------- FORGOT PASSWORD ------------------------- */
// Limite stricte sur la demande de reset
router.post('/forgot-password', forgotLimiter, async (req, res) => {
  try {
    const email = (req.body.email || '').toLowerCase().trim();

    const user = await User.findOne({ email });
    // (Option sécurité) : répondre succès même si pas d’utilisateur pour éviter l’énumération
    if (!user) {
      return res.json({ message: 'Si un compte existe, un email de réinitialisation a été envoyé.' });
    }

    const resetToken = jwt.sign({ id: user._id, email: user.email }, RESET_SECRET, { expiresIn: '15m' });
    const resetLink = `${FRONTEND_URL}/reset-password/${resetToken}`;

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: user.email,
      subject: 'Réinitialisation de votre mot de passe',
      text: `Cliquez sur ce lien pour réinitialiser votre mot de passe : ${resetLink}`,
    });

    return res.json({ message: 'Email de réinitialisation envoyé avec succès.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur lors de l'envoi de l'email." });
  }
});

/* -------------------------- RESET PASSWORD ------------------------- */
router.post('/reset-password/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const newPassword = req.body.newPassword || '';

    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
    }

    const decoded = jwt.verify(token, RESET_SECRET);
    const user = await User.findById(decoded.id);
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    return res.json({ message: 'Mot de passe réinitialisé avec succès.' });
  } catch (err) {
    console.error(err);
    return res.status(400).json({ error: 'Lien de réinitialisation invalide ou expiré.' });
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

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: email,
      subject: 'Email changed successfully',
      text: 'Glad to see you again. Your email has been successfully changed.',
    });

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
// ⚠️ Attention : cette route fait référence à un modèle Photo non importé.
// Si tu n’as pas de `models/Photo.js`, il faut supprimer/adapter cette section.
router.delete('/delete-account', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;

    // Si tu utilises un modèle Photo, importe-le :
    // const Photo = require('../models/Photo');
    // et garde le bloc suivant, sinon supprime-le.

    // await Photo.deleteMany({ userId: userId }); // et destruction Cloudinary associée

    await Comment.deleteMany({ userId: userId });
    await User.findByIdAndDelete(userId);

    return res.status(200).json({ message: 'Compte et données supprimés avec succès.' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Erreur lors de la suppression du compte.' });
  }
});

module.exports = router;
