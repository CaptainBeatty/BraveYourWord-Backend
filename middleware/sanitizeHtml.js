// backend/middleware/sanitizeHtml.js
const sanitizeHtml = require('sanitize-html');

// Profil "HTML riche" (TinyMCE : paragraphes, listes, titres, liens, images)
const HTML_OPTS = {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat([
    'img', 'h2', 'h3', 'h4', 'blockquote', 'pre', 'code', 'figure', 'figcaption',
  ]),
  disallowedTagsMode: 'discard',
  allowedAttributes: {
    a: ['href', 'name', 'target', 'rel'],
    img: ['src', 'alt', 'width', 'height'],
  },
  // Pas de styles inline ni d'événements on* (défaut: non autorisés)
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['http', 'https', 'data'] }, // 'data' seulement si tu acceptes les collages base64
  transformTags: {
    a: (tag, attrs) => ({
      tagName: 'a',
      attribs: { ...attrs, rel: 'noopener noreferrer nofollow' },
    }),
  },
};

// Profil "texte" (strip total des balises)
const TEXT_OPTS = { allowedTags: [], allowedAttributes: {} };

/**
 * map = { champ: 'html' | 'text', ... }
 * Exemple : sanitizeFields({ content:'html', description:'html', title:'text' })
 */
function sanitizeFields(map) {
  return (req, _res, next) => {
    for (const [field, mode] of Object.entries(map)) {
      const val = req.body?.[field];
      if (typeof val === 'string') {
        req.body[field] = sanitizeHtml(val, mode === 'html' ? HTML_OPTS : TEXT_OPTS);
      }
    }
    next();
  };
}

module.exports = { sanitizeFields, HTML_OPTS, TEXT_OPTS };
