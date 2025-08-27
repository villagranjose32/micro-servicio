// backend/index.js
console.log('▶️ Cargando index.js...');

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const db = require('./db'); // pool mysql2 ya existente

const app = express();
const PORT = process.env.PORT || 4001;
const API_KEY = process.env.UPLOADS_API_KEY || 'super-secreta-123';

/* =========================
   Middlewares base + CORS
========================= */
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
  cors({
    origin: [
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:5173',
    ],
    methods: ['GET','HEAD','PUT','PATCH','POST','DELETE','OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
    credentials: true,
  })
);

/* =========================
   Multer en memoria
   - upload.single('archivo') para endpoints existentes
   - uploadAny (any) para aceptar 'archivo' o 'foto'
========================= */
const commonFileFilter = (req, file, cb) => {
  const ok =
    file.mimetype?.startsWith('image/') ||
    file.mimetype === 'application/pdf' ||
    file.mimetype === 'application/octet-stream';
  if (!ok) return cb(new Error('Tipo de archivo no permitido'));
  cb(null, true);
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB
  fileFilter: commonFileFilter,
});

const uploadAny = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: commonFileFilter,
}).any();

/* =========================
   Guard de API Key
========================= */
function apiKeyGuard(req, res, next) {
  const key = req.header('x-api-key');
  if (!key || key !== API_KEY) {
    return res.status(401).json({ error: 'API key inválida' });
  }
  next();
}

/* =========================
   Helper: detectar MIME por firma
========================= */
function detectarMimePorFirma(buf) {
  try {
    if (!buf || buf.length < 12) return 'application/octet-stream';
    const b = Uint8Array.from(buf);

    // PNG
    const png = [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a];
    if (png.every((v,i) => b[i] === v)) return 'image/png';

    // JPEG
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';

    // GIF
    const gif = [0x47,0x49,0x46,0x38];
    if (gif.every((v,i) => b[i] === v)) return 'image/gif';

    // WEBP (RIFF....WEBP)
    const riff = [0x52,0x49,0x46,0x46];
    const webp = [0x57,0x45,0x42,0x50];
    if (riff.every((v,i) => b[i] === v) && webp.every((v,i) => b[8+i] === v)) return 'image/webp';

    // PDF
    const pdf = [0x25,0x50,0x44,0x46,0x2d];
    if (pdf.every((v,i) => b[i] === v)) return 'application/pdf';

    return 'application/octet-stream';
  } catch {
    return 'application/octet-stream';
  }
}

/* =========================
   Healthcheck
========================= */
app.get('/api/health', (_req, res) =>
  res.json({ ok: true, service: 'proyecto-subida', mode: 'fichas_directo' })
);

/* =========================================================
   MÉDICA: subir documento a ficha_medica.documento (por ID)
   POST /api/medica/:id_ficha/documento  (campo: archivo)
========================================================= */
app.post('/api/medica/:id_ficha/documento', apiKeyGuard, upload.single('archivo'), (req, res) => {
  try {
    const idFicha = Number(req.params.id_ficha);
    if (!idFicha) return res.status(400).json({ error: 'id_ficha inválido' });
    if (!req.file) return res.status(400).json({ error: 'Falta archivo (campo: archivo)' });

    const contenido = req.file.buffer; // BLOB
    const sql = 'UPDATE ficha_medica SET documento = ? WHERE id_ficha_medica = ?';
    db.query(sql, [contenido, idFicha], (err, result) => {
      if (err) {
        console.error('❌ SQL /medica documento:', err.message);
        return res.status(500).json({ error: 'Error DB' });
      }
      if (result.affectedRows === 0) return res.status(404).json({ error: 'Ficha médica no encontrada' });
      res.json({ mensaje: 'Documento médico guardado', id_ficha_medica: idFicha, bytes: contenido.length });
    });
  } catch (e) {
    console.error('❌ /api/medica/:id_ficha/documento', e);
    res.status(500).json({ error: 'Error interno' });
  }
});

/* =========================================================
   MÉDICA: obtener documento por ID de ficha
   GET /api/medica/:id_ficha/documento
========================================================= */
app.get('/api/medica/:id_ficha/documento', apiKeyGuard, (req, res) => {
  try {
    const idFicha = Number(req.params.id_ficha);
    if (!idFicha) return res.status(400).send('id_ficha inválido');

    const sql = 'SELECT documento FROM ficha_medica WHERE id_ficha_medica = ?';
    db.query(sql, [idFicha], (err, results) => {
      if (err) return res.status(500).send('Error DB');
      if (results.length === 0) return res.status(404).send('Ficha médica no encontrada');

      const doc = results[0].documento;
      if (!doc) return res.status(404).send('Sin documento');

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename="documento_medico_${idFicha}"`);
      res.send(doc);
    });
  } catch (e) {
    console.error('❌ GET /api/medica/:id_ficha/documento', e);
    res.status(500).send('Error interno');
  }
});

/* =========================================================
   SOCIAL: subir archivo a ficha_social.archivo (por ID)
   POST /api/social/:id_ficha/archivo  (campo: archivo)
========================================================= */
app.post('/api/social/:id_ficha/archivo', apiKeyGuard, upload.single('archivo'), (req, res) => {
  try {
    const idFicha = Number(req.params.id_ficha);
    if (!idFicha) return res.status(400).json({ error: 'id_ficha inválido' });
    if (!req.file) return res.status(400).json({ error: 'Falta archivo (campo: archivo)' });

    const contenido = req.file.buffer;
    const sql = 'UPDATE ficha_social SET archivo = ? WHERE id_ficha_social = ?';
    db.query(sql, [contenido, idFicha], (err, result) => {
      if (err) {
        console.error('❌ SQL /social archivo:', err.message);
        return res.status(500).json({ error: 'Error DB' });
      }
      if (result.affectedRows === 0) return res.status(404).json({ error: 'Ficha social no encontrada' });
      res.json({ mensaje: 'Archivo social guardado', id_ficha_social: idFicha, bytes: contenido.length });
    });
  } catch (e) {
    console.error('❌ /api/social/:id_ficha/archivo', e);
    res.status(500).json({ error: 'Error interno' });
  }
});

/* =========================================================
   JUGADOR: subir foto a jugador.perfil (por ID)
   POST /api/jugadores/:id_jugador/foto  (campo: archivo | foto)
========================================================= */
app.post('/api/jugadores/:id_jugador/foto', apiKeyGuard, (req, res) => {
  uploadAny(req, res, (err) => {
    try {
      if (err) return res.status(400).json({ error: err.message || 'Error al procesar archivo' });

      const idJugador = Number(req.params.id_jugador);
      if (!idJugador) return res.status(400).json({ error: 'id_jugador inválido' });

      const file = (req.files || []).find(f => f.fieldname === 'archivo' || f.fieldname === 'foto');
      if (!file) return res.status(400).json({ error: 'Falta archivo (campo: archivo o foto)' });

      const contenido = file.buffer; // BLOB
      const sql = 'UPDATE jugador SET perfil = ? WHERE id_jugador = ?';
      db.query(sql, [contenido, idJugador], (err2, result) => {
        if (err2) {
          console.error('❌ SQL /jugadores foto:', err2.message);
          return res.status(500).json({ error: 'Error DB' });
        }
        if (result.affectedRows === 0) return res.status(404).json({ error: 'Jugador no encontrado' });

        const foto_url = `${req.protocol}://${req.get('host')}/api/jugadores/${idJugador}/foto?ts=${Date.now()}`;
        res.json({ mensaje: 'Foto de perfil guardada', id_jugador: idJugador, bytes: contenido.length, foto_url });
      });
    } catch (e) {
      console.error('❌ /api/jugadores/:id_jugador/foto', e);
      res.status(500).json({ error: 'Error interno' });
    }
  });
});

/* =========================================================
   JUGADOR: obtener foto por ID (público para <img>)
   GET /api/jugadores/:id_jugador/foto
========================================================= */
app.get('/api/jugadores/:id_jugador/foto', (req, res) => {
  try {
    const idJugador = Number(req.params.id_jugador);
    if (!idJugador) return res.status(400).send('id_jugador inválido');

    const sql = 'SELECT perfil FROM jugador WHERE id_jugador = ?';
    db.query(sql, [idJugador], (err, results) => {
      if (err) return res.status(500).send('Error DB');
      if (results.length === 0) return res.status(404).send('Jugador no encontrado');

      const bin = results[0].perfil;
      if (!bin) return res.status(404).send('Sin foto');

      const mime = detectarMimePorFirma(bin);
      const buf = Buffer.from(bin);

      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Content-Disposition', `inline; filename="foto_jugador_${idJugador}"`);
      res.setHeader('Content-Length', buf.length);

      if (req.method === 'HEAD') return res.end();
      return res.end(buf);
    });
  } catch (e) {
    console.error('❌ GET /api/jugadores/:id_jugador/foto', e);
    res.status(500).send('Error interno');
  }
});

/* =========================================================
   JUGADOR: eliminar foto
   DELETE /api/jugadores/:id_jugador/foto
========================================================= */
app.delete('/api/jugadores/:id_jugador/foto', apiKeyGuard, (req, res) => {
  try {
    const idJugador = Number(req.params.id_jugador);
    if (!idJugador) return res.status(400).json({ error: 'id_jugador inválido' });

    const sql = 'UPDATE jugador SET perfil = NULL WHERE id_jugador = ?';
    db.query(sql, [idJugador], (err, result) => {
      if (err) return res.status(500).json({ error: 'Error DB' });
      if (result.affectedRows === 0) return res.status(404).json({ error: 'Jugador no encontrado' });
      res.json({ ok: true, id_jugador: idJugador });
    });
  } catch (e) {
    console.error('❌ DELETE /api/jugadores/:id_jugador/foto', e);
    res.status(500).json({ error: 'Error interno' });
  }
});

/* ===== (Opcional) Últimos por jugador con archivo =====
app.get('/api/medica/by-jugador/:id_jugador', apiKeyGuard, (req, res) => {
  const idJugador = Number(req.params.id_jugador);
  if (!idJugador) return res.status(400).send('id_jugador inválido');
  const sql = `
    SELECT id_ficha_medica, documento
    FROM ficha_medica
    WHERE id_jugador = ? AND documento IS NOT NULL
    ORDER BY id_ficha_medica DESC LIMIT 1`;
  db.query(sql, [idJugador], (err, results) => {
    if (err) return res.status(500).send('Error DB');
    if (!results.length || !results[0].documento) return res.status(404).send('Sin documento');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="documento_medico_ult_${idJugador}"`);
    res.send(results[0].documento);
  });
});

app.get('/api/social/by-jugador/:id_jugador', apiKeyGuard, (req, res) => {
  const idJugador = Number(req.params.id_jugador);
  if (!idJugador) return res.status(400).send('id_jugador inválido');
  const sql = `
    SELECT id_ficha_social, archivo
    FROM ficha_social
    WHERE id_jugador = ? AND archivo IS NOT NULL
    ORDER BY id_ficha_social DESC LIMIT 1`;
  db.query(sql, [idJugador], (err, results) => {
    if (err) return res.status(500).send('Error DB');
    if (!results.length || !results[0].archivo) return res.status(404).send('Sin archivo');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="archivo_social_ult_${idJugador}"`);
    res.send(results[0].archivo);
  });
});
*/

/* =========================
   Levantar servidor
========================= */
app
  .listen(PORT, () => {
    console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
    console.log('📩 POST /api/medica/:id_ficha/documento  (x-api-key, campo "archivo")');
    console.log('📄 GET  /api/medica/:id_ficha/documento   (x-api-key)');
    console.log('📩 POST /api/social/:id_ficha/archivo     (x-api-key, campo "archivo")');
    console.log('📄 GET  /api/social/:id_ficha/archivo     (x-api-key)');
    console.log('📩 POST /api/jugadores/:id_jugador/foto   (x-api-key, campo "archivo" o "foto")');
    console.log('🖼️  GET  /api/jugadores/:id_jugador/foto    (público)');
    console.log('🗑️  DEL  /api/jugadores/:id_jugador/foto    (x-api-key)');
  })
  .on('error', (err) => {
    console.error('❌ Error al iniciar el servidor:', err);
    process.exit(1);
  });
