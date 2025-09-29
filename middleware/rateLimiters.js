// backend/middleware/rateLimiters.js
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

// Utilitaire : clé = user authentifié OU IP normalisée (IPv4/IPv6 safe)
const byUserOrIp = (prefix = '') => (req) =>
  req.user ? `uid:${req.user.id}` : `${prefix}${ipKeyGenerator(req)}`;

// Filet global: 200 req / 15 min / IP
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === 'OPTIONS',
  message: { error: 'Trop de requêtes, réessayez plus tard.' },
});

// AUTH
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) =>
    `login:${(req.body?.email || 'anon').toLowerCase().trim()}:${ipKeyGenerator(req)}`,
  skipSuccessfulRequests: true, // on ne compte que les échecs
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives de connexion, réessayez plus tard.' },
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => `register:${ipKeyGenerator(req)}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Trop d'inscriptions depuis cette adresse IP." },
});

const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) =>
    `forgot:${(req.body?.email || 'anon').toLowerCase().trim()}:${ipKeyGenerator(req)}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de demandes, réessayez plus tard.' },
});

// COMMENTS
const createCommentLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  keyGenerator: byUserOrIp('comment:'),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de commentaires, patientez une minute.' },
});

// WORKS (stories / nouvelles)
const createWorkLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10, // 10 créations / h
  keyGenerator: byUserOrIp('work-create:'),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de publications, réessayez plus tard.' },
});

const updateWorkLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 100, // 100 éditions / 10 min
  keyGenerator: byUserOrIp('work-update:'),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de sauvegardes rapprochées, patientez un peu.' },
});

// CONTACT
const contactLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `contact:${ipKeyGenerator(req)}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de messages, réessayez plus tard.' },
});

const contactEmailLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => `contactEmail:${(req.body?.email || 'anon').toLowerCase().trim()}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de messages depuis cet email, réessayez plus tard.' },
});

// UPLOADS
const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  keyGenerator: byUserOrIp('upload:'),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Trop d'uploads, réessayez bientôt." },
});

const base = (opts) => rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, ...opts });

module.exports = {
  apiLimiter,
  loginLimiter,
  registerLimiter,
  forgotLimiter,
  createCommentLimiter,
  createWorkLimiter,
  updateWorkLimiter,
  contactLimiter,
  contactEmailLimiter,
  uploadLimiter,
  resetLimiter: base({ max: 10 })
};
