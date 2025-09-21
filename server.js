// backend/server.js
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const bodyParser = require('body-parser');
const helmet = require('helmet'); // ⬅️ AJOUT

const authRoutes = require('./routes/authRoutes');
const commentRoutes = require('./routes/commentRoutes');
const contactRoutes = require("./routes/contactRoutes");
const storyRoutes = require('./routes/storyRoutes');
const nouvelleRoutes = require('./routes/nouvelleRoutes');
const { apiLimiter } = require('./middleware/rateLimiters.js');
const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
dotenv.config();

const app = express();

// Vérification des variables d'environnement essentielles
if (
  !process.env.MONGO_URI ||
  !process.env.CLOUDINARY_CLOUD_NAME ||
  !process.env.CLOUDINARY_API_KEY ||
  !process.env.CLOUDINARY_API_SECRET ||
  !process.env.JWT_SECRET ||
  !process.env.RESET_SECRET
) {
  console.error("Veuillez configurer les variables d'environnement nécessaires dans le fichier .env");
  process.exit(1);
}

// Middlewares
app.use(cors({
  origin: allowedOrigins.length ? allowedOrigins : false,
  methods: ['POST','GET','PUT','PATCH','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
  credentials: true,
}));               // garde CORS simple (tu peux le restreindre plus tard)
app.use(bodyParser.json());
app.set('trust proxy', 1);            // si reverse proxy
app.use('/api', apiLimiter);          // limite globale
// Helmet de base (sans CSP en dev, CORP assoupli pour images cross-origin)
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// En production, on renforce avec une CSP + HSTS
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1); // utile derrière un proxy (Render/NGINX)

  // Force HTTPS après 1re visite (~180 jours)
  app.use(helmet.hsts({ maxAge: 15552000 }));

  // Content-Security-Policy compatible TinyMCE Cloud
  app.use(helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc:  ["'self'", "https://cdn.tiny.cloud"],
      connectSrc: ["'self'", "https://cdn.tiny.cloud", "https://api.tiny.cloud"],
      imgSrc:     ["'self'", "data:", "blob:", "https:"],
      styleSrc:   ["'self'", "'unsafe-inline'"], // TinyMCE injecte des styles inline
      objectSrc:  ["'none'"],
      baseUri:    ["'self'"],
      frameAncestors: ["'none'"],
      // upgradeInsecureRequests: [] // active si 100% HTTPS partout
    },
  }));

  app.use(helmet.referrerPolicy({ policy: 'strict-origin-when-cross-origin' }));
}

// Routes API
app.use('/api/auth', authRoutes);
app.use('/api/comments', commentRoutes);
app.use("/api", contactRoutes);
app.use('/api/stories', storyRoutes);
app.use('/api/nouvelles', nouvelleRoutes);


// MongoDB Connection
mongoose.connect(process.env.MONGO_URI, {})
  .then(() => console.log('Connexion à MongoDB réussie'))
  .catch((err) => {
    console.error('Erreur de connexion à MongoDB :', err);
    process.exit(1);
  });

// Gestion des erreurs pour les routes non trouvées
app.use((req, res, next) => {
  res.status(404).json({ error: 'Route non trouvée' });
});

// Gestion des erreurs globales
app.use((err, req, res, next) => {
  console.error('Erreur serveur :', err);
  res.status(500).json({ error: 'Erreur interne du serveur' });
});

// Start the server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Serveur en cours d'exécution sur le port ${PORT}`));
