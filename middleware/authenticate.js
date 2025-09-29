// middleware/authenticate.js (exemple)
const jwt = require('jsonwebtoken');
const User = require('../models/User');

module.exports = async function authenticate(req, res, next) {
  try {
    const token = req.cookies?.access_token || null;
    if (!token) return res.status(401).json({ error: 'Non autorisé' });

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(payload.id).select('passwordChangedAt');
    if (!user) return res.status(401).json({ error: 'Non autorisé' });

    if (user.passwordChangedAt) {
      const iatMs = (payload.iat || 0) * 1000;
      if (iatMs < new Date(user.passwordChangedAt).getTime()) {
        return res.status(401).json({ error: 'Session invalide. Veuillez vous reconnecter.' });
      }
    }

    req.user = { id: payload.id, email: payload.email };
    next();
  } catch (e) {
    console.error('[auth error]', e);
    return res.status(401).json({ error: 'Non autorisé' });
  }
};
