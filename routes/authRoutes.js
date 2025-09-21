// routes/authRoutes.js
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const sanitizeHtml = require('sanitize-html');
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
const buildTransporter = () => {
  if (
    process.env.EMAIL_USER &&
    process.env.EMAIL_OAUTH_CLIENT_ID &&
    process.env.EMAIL_OAUTH_CLIENT_SECRET &&
    process.env.EMAIL_OAUTH_REFRESH_TOKEN
  ) {
    return nodemailer.createTransport({
      service: 'gmail',
      auth: {
        type: 'OAuth2',
        user: process.env.EMAIL_USER,
        clientId: process.env.EMAIL_OAUTH_CLIENT_ID,
        clientSecret: process.env.EMAIL_OAUTH_CLIENT_SECRET,
        refreshToken: process.env.EMAIL_OAUTH_REFRESH_TOKEN,
        accessToken: process.env.EMAIL_OAUTH_ACCESS_TOKEN,
      },
    });
  }

  console.warn('Transport SMTP en mode login/mot de passe. Envisagez OAuth2 pour plus de sécurité.');
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  });
};

const transporter = buildTransporter();

transporter.verify().catch((err) => {
  console.error('Erreur de configuration du transporteur email :', err);
});

const RESET_SECRET = process.env.RESET_SECRET;
const JWT_SECRET = process.env.JWT_SECRET;
const FRONTEND_URL = process.env.FRONTEND_URL;

const isProduction = process.env.NODE_ENV === 'production';
const ACCESS_TOKEN_TTL = 12 * 60 * 60; // 12 heures en secondes
const REFRESH_TOKEN_TTL = 7 * 24 * 60 * 60; // 7 jours en secondes
const RESET_TOKEN_TTL = 15 * 60 * 1000; // 15 minutes en ms
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\da-zA-Z]).{8,}$/;
const USERNAME_REGEX = /^[A-Za-z0-9_\- ]+$/;

const parseCookies = (cookieHeader = '') => {
  return cookieHeader.split(';').reduce((acc, part) => {
    const [rawKey, ...rest] = part.trim().split('=');
    if (!rawKey) {
      return acc;
    }
    const key = decodeURIComponent(rawKey);
    const value = rest.length ? decodeURIComponent(rest.join('=')) : '';
    acc[key] = value;
    return acc;
  }, {});
};

const sanitizePlainText = (value = '') =>
  sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} }).trim();

const normalizeUsername = (value = '') => sanitizePlainText(value).replace(/\s+/g, ' ');

const isValidUsername = (value = '') => {
  const username = normalizeUsername(value);
  return username.length >= 3 && username.length <= 32 && USERNAME_REGEX.test(username);
};

const isValidEmail = (value = '') => {
  const email = sanitizePlainText(value).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
};

const isStrongPassword = (value = '') => PASSWORD_REGEX.test(value);

const createAccessToken = (user) =>
  jwt.sign({ id: user._id, email: user.email }, JWT_SECRET, { expiresIn: ACCESS_TOKEN_TTL });

const generateRefreshToken = () => {
  const refreshToken = crypto.randomBytes(48).toString('hex');
  const hashedRefreshToken = crypto.createHash('sha256').update(refreshToken).digest('hex');
  return { refreshToken, hashedRefreshToken };
};

const hashWithResetSecret = (value) =>
  crypto.createHmac('sha256', RESET_SECRET || 'fallback_reset_secret').update(value).digest('hex');

const setAuthCookies = (res, accessToken, refreshToken, csrfToken) => {
  const baseCookie = {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: '/',
  };

  res.cookie('token', accessToken, {
    ...baseCookie,
    maxAge: ACCESS_TOKEN_TTL * 1000,
  });

  res.cookie('refreshToken', refreshToken, {
    ...baseCookie,
    maxAge: REFRESH_TOKEN_TTL * 1000,
  });

  res.cookie('csrfToken', csrfToken, {
    httpOnly: false,
    secure: isProduction,
    sameSite: 'strict',
    path: '/',
    maxAge: ACCESS_TOKEN_TTL * 1000,
  });
};

const clearAuthCookies = (res) => {
  const baseOptions = { path: '/', sameSite: 'strict', secure: isProduction };
  res.clearCookie('token', baseOptions);
  res.clearCookie('refreshToken', baseOptions);
  res.clearCookie('csrfToken', { ...baseOptions, httpOnly: false });
};

const removeExpiredRefreshTokens = (user) => {
  if (!Array.isArray(user.refreshTokens)) {
    user.refreshTokens = [];
    return;
  }

  const now = Date.now();
  user.refreshTokens = user.refreshTokens.filter((tokenEntry) => tokenEntry.expiresAt && tokenEntry.expiresAt.getTime() > now);
};

/* ----------------------------- REGISTER ----------------------------- */
// Limite anti-spam sur la création de comptes
router.post('/register', registerLimiter, async (req, res) => {
  try {
    const rawUsername = req.body.username || '';
    const rawEmail = req.body.email || '';
    const password = req.body.password || '';

    if (!isValidUsername(rawUsername)) {
      return res.status(400).json({
        error: "Le nom d'utilisateur doit contenir entre 3 et 32 caractères (lettres, chiffres, espaces, -, _).",
      });
    }

    if (!isValidEmail(rawEmail)) {
      return res.status(400).json({ error: "Adresse email invalide." });
    }

    if (!isStrongPassword(password)) {
      return res.status(400).json({
        error: 'Le mot de passe doit comporter au moins 8 caractères dont une majuscule, une minuscule, un chiffre et un caractère spécial.',
      });
    }

    const username = normalizeUsername(rawUsername);
    const email = sanitizePlainText(rawEmail).toLowerCase();

    const existingUser = await User.findOne({ email });
    if (existingUser) return res.status(400).json({ error: 'Cet utilisateur existe déjà.' });

    const existingUserByUsername = await User.findOne({ username });
    if (existingUserByUsername) {
      return res.status(400).json({ error: "Ce nom d'utilisateur est déjà pris." });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const newUser = new User({ username, email, password: hashedPassword });
    await newUser.save();

    const welcomeMessage = `
Bienvenue sur Liminal !
Heureux de vous compter parmi nous.
    `;

    try {
      await transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: email,
        subject: 'Bienvenue chez nous !',
        text: welcomeMessage,
      });
    } catch (mailError) {
      console.error("Erreur lors de l'envoi de l'email de bienvenue :", mailError);
    }

    return res.status(201).json({ message: 'Utilisateur enregistré avec succès.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur lors de l'enregistrement." });
  }
});

/* ------------------------------ LOGIN ------------------------------ */
// Limite anti brute-force / credential stuffing
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const emailInput = sanitizePlainText(req.body.email || '').toLowerCase();
    const password = req.body.password || '';

    if (!isValidEmail(emailInput) || !password) {
      return res.status(400).json({ error: 'Identifiants incorrects.' });
    }

    const user = await User.findOne({ email: emailInput });
    if (!user) {
      return res.status(400).json({ error: 'Identifiants incorrects.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ error: 'Identifiants incorrects.' });
    }

    removeExpiredRefreshTokens(user);

    const accessToken = createAccessToken(user);
    const { refreshToken, hashedRefreshToken } = generateRefreshToken();
    const csrfToken = crypto.randomBytes(32).toString('hex');

    if (user.refreshTokens.length >= 5) {
      user.refreshTokens.shift();
    }
    user.refreshTokens.push({ token: hashedRefreshToken, expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL * 1000) });
    await user.save();

    setAuthCookies(res, accessToken, refreshToken, csrfToken);

    return res.json({ username: user.username, message: 'Connexion réussie.', csrfToken });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur lors de la connexion." });
  }
});

router.post('/refresh', async (req, res) => {
  try {
    const cookies = parseCookies(req.headers.cookie || '');
    const presentedRefreshToken = cookies.refreshToken;

    if (!presentedRefreshToken) {
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Aucun jeton de rafraîchissement fourni.' });
    }

    const hashedPresentedToken = crypto.createHash('sha256').update(presentedRefreshToken).digest('hex');
    const user = await User.findOne({ 'refreshTokens.token': hashedPresentedToken });

    if (!user) {
      clearAuthCookies(res);
      return res.status(403).json({ error: 'Jeton de rafraîchissement invalide.' });
    }

    removeExpiredRefreshTokens(user);

    const storedToken = user.refreshTokens.find((entry) => entry.token === hashedPresentedToken);
    if (!storedToken || storedToken.expiresAt.getTime() <= Date.now()) {
      user.refreshTokens = user.refreshTokens.filter((entry) => entry.token !== hashedPresentedToken);
      await user.save();
      clearAuthCookies(res);
      return res.status(403).json({ error: 'Jeton de rafraîchissement expiré.' });
    }

    user.refreshTokens = user.refreshTokens.filter((entry) => entry.token !== hashedPresentedToken);

    const accessToken = createAccessToken(user);
    const { refreshToken: newRefreshToken, hashedRefreshToken: newHashedRefreshToken } = generateRefreshToken();
    const csrfToken = crypto.randomBytes(32).toString('hex');

    if (user.refreshTokens.length >= 5) {
      user.refreshTokens.shift();
    }
    user.refreshTokens.push({ token: newHashedRefreshToken, expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL * 1000) });
    await user.save();

    setAuthCookies(res, accessToken, newRefreshToken, csrfToken);

    return res.json({ message: 'Token rafraîchi.', csrfToken });
  } catch (err) {
    console.error(err);
    clearAuthCookies(res);
    return res.status(500).json({ error: "Erreur lors du rafraîchissement du token." });
  }
});

/* ------------------------- FORGOT PASSWORD ------------------------- */
// Limite stricte sur la demande de reset
router.post('/forgot-password', forgotLimiter, async (req, res) => {
  try {
    const emailInput = sanitizePlainText(req.body.email || '').toLowerCase();

    if (!isValidEmail(emailInput)) {
      return res.json({ message: 'Si un compte existe, un email de réinitialisation a été envoyé.' });
    }

    const user = await User.findOne({ email: emailInput });
    if (!user) {
      return res.json({ message: 'Si un compte existe, un email de réinitialisation a été envoyé.' });
    }

    const resetToken = crypto.randomBytes(48).toString('hex');
    const hashedResetToken = hashWithResetSecret(resetToken);

    user.resetPasswordToken = hashedResetToken;
    user.resetPasswordExpires = new Date(Date.now() + RESET_TOKEN_TTL);
    await user.save({ validateBeforeSave: false });

    if (!FRONTEND_URL) {
      console.error('FRONTEND_URL manquant. Impossible de générer un lien de réinitialisation.');
    } else {
      const resetLink = `${FRONTEND_URL}/reset-password/${resetToken}`;
      try {
        await transporter.sendMail({
          from: process.env.EMAIL_USER,
          to: user.email,
          subject: 'Réinitialisation de votre mot de passe',
          text: `Cliquez sur ce lien pour réinitialiser votre mot de passe : ${resetLink}`,
        });
      } catch (mailError) {
        console.error("Erreur lors de l'envoi de l'email de réinitialisation :", mailError);
      }
    }

    return res.json({ message: 'Si un compte existe, un email de réinitialisation a été envoyé.' });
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

    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        error: 'Le mot de passe doit comporter au moins 8 caractères dont une majuscule, une minuscule, un chiffre et un caractère spécial.',
      });
    }

    const hashedToken = hashWithResetSecret(token);
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpires: { $gt: new Date() },
    });

    if (!user) {
      return res.status(400).json({ error: 'Lien de réinitialisation invalide ou expiré.' });
    }

    const isSamePassword = await bcrypt.compare(newPassword, user.password);
    if (isSamePassword) {
      return res.status(400).json({ error: "Le nouveau mot de passe doit être différent de l'ancien." });
    }

    user.password = await bcrypt.hash(newPassword, 12);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    user.refreshTokens = [];
    await user.save();

    return res.json({ message: 'Mot de passe réinitialisé avec succès.' });
  } catch (err) {
    console.error(err);
    return res.status(400).json({ error: 'Lien de réinitialisation invalide ou expiré.' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    const cookies = parseCookies(req.headers.cookie || '');
    const presentedRefreshToken = cookies.refreshToken;

    if (presentedRefreshToken) {
      const hashedPresentedToken = crypto.createHash('sha256').update(presentedRefreshToken).digest('hex');
      const user = await User.findOne({ 'refreshTokens.token': hashedPresentedToken });

      if (user) {
        user.refreshTokens = user.refreshTokens.filter((entry) => entry.token !== hashedPresentedToken);
        await user.save();
      }
    }

    clearAuthCookies(res);
    return res.json({ message: 'Déconnexion réussie.' });
  } catch (err) {
    console.error(err);
    clearAuthCookies(res);
    return res.status(500).json({ error: 'Erreur lors de la déconnexion.' });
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
    const currentPassword = req.body?.currentPassword || '';

    if (!currentPassword) {
      return res.status(400).json({ error: 'Le mot de passe actuel est requis pour supprimer le compte.' });
    }

    const user = await User.findById(userId);
    if (!user) {
      clearAuthCookies(res);
      return res.status(404).json({ error: 'Utilisateur introuvable.' });
    }

    const isPasswordValid = await bcrypt.compare(currentPassword, user.password);
    if (!isPasswordValid) {
      return res.status(403).json({ error: 'Mot de passe invalide.' });
    }

    // Si tu utilises un modèle Photo, importe-le :
    // const Photo = require('../models/Photo');
    // await Photo.deleteMany({ userId: userId });

    await Comment.deleteMany({ userId: userId });
    await User.deleteOne({ _id: userId });

    clearAuthCookies(res);
    return res.status(200).json({ message: 'Compte et données supprimés avec succès.' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Erreur lors de la suppression du compte.' });
  }
});

module.exports = router;
