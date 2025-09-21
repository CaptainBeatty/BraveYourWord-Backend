const jwt = require('jsonwebtoken');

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

const methodRequiresCsrf = (method = '') => {
  const upper = method.toUpperCase();
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(upper);
};

// Middleware pour authentifier les requêtes via JWT
const authenticate = (req, res, next) => {
  const cookies = parseCookies(req.headers.cookie || '');
  const cookieToken = cookies.token;
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : '';
  const token = cookieToken || bearerToken;

  if (!token) {
    return res.status(401).json({ error: 'Accès non autorisé : Aucun token fourni' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret_key');
    if (cookieToken && methodRequiresCsrf(req.method)) {
      const csrfCookie = cookies.csrfToken;
      const csrfHeader = req.headers['x-csrf-token'];
      if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
        return res.status(403).json({ error: 'Protection CSRF : jeton manquant ou invalide' });
      }
    }

    req.user = decoded;
    req.user._id = decoded.id;
    next();
  } catch (err) {
    console.error('Erreur de validation du token:', err);
    return res.status(403).json({ error: 'Token invalide ou expiré' });
  }
};

module.exports = authenticate;
