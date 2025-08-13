// backend/index.js
console.log('▶️ Cargando index.js...');

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const db = require('./db');
require('dotenv').config(); // ✅ Cargar variables .env

const app = express();
const PORT = 4001;

/* =========================
   Middlewares base
========================= */
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

/* =========================
   CORS (whitelist)
========================= */
app.use(
  cors({
    origin: [
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:5173',
    ],
  })
);

/* =========================
   Carpeta temporal de uploads
========================= */
const uploadsDir = path.join(__dirname, '..', 'archivos');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
  console.log('📁 Carpeta creada:', uploadsDir);
}

/* =========================
   Multer (disco) con límites y filtro simple
========================= */
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname),
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok =
      file.mimetype.startsWith('image/') ||
      file.mimetype === 'application/pdf' ||
      file.mimetype === 'application/octet-stream';
    if (!ok) return cb(new Error('Tipo de archivo no permitido'));
    cb(null, true);
  },
});

/* =========================
   ✅ Middleware de API key
========================= */
function apiKeyGuard(req, res, next) {
  const key = req.header('x-api-key');
  if (!key || key !== process.env.UPLOADS_API_KEY) {
    return res.status(401).json({ error: 'API key inválida' });
  }
  next();
}

/* =========================
   Healthcheck
========================= */
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'proyecto-subida' }));

/* =========================
   1) Subir archivo -> guarda BLOB en MySQL
   🔐 Protegida con API key
========================= */
app.post('/api/upload', apiKeyGuard, upload.single('archivo'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No se subió ningún archivo (campo: archivo)' });

    const { originalname, mimetype, path: filepath } = req.file;
    const contenido = fs.readFileSync(filepath);

    const sql = 'INSERT INTO archivos (nombre, tipo, contenido) VALUES (?, ?, ?)';
    db.query(sql, [originalname, mimetype, contenido], (err, result) => {
      try { fs.unlinkSync(filepath); } catch {}

      if (err) {
        console.error('❌ Error DB:', err.message);
        return res.status(500).json({ error: 'Error al guardar en la base de datos' });
      }
      res.json({ mensaje: 'Archivo guardado correctamente', id: result.insertId });
    });
  } catch (e) {
    console.error('❌ Error en /api/upload:', e);
    res.status(500).json({ error: 'Error interno' });
  }
});

/* =========================
   2) Obtener archivo por ID -> visualiza/descarga
========================= */
app.get('/api/archivo/:id', (req, res) => {
  const { id } = req.params;
  const sql = 'SELECT nombre, tipo, contenido FROM archivos WHERE id = ?';
  db.query(sql, [id], (err, results) => {
    if (err) return res.status(500).send('Error al obtener el archivo');
    if (results.length === 0) return res.status(404).send('Archivo no encontrado');

    const a = results[0];
    res.setHeader('Content-Type', a.tipo || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${a.nombre}"`);
    res.send(a.contenido);
  });
});

/* =========================
   3) Listar TODOS los archivos (metadatos)
========================= */
app.get('/api/archivos', (req, res) => {
  const sql = `
    SELECT id, nombre, tipo, OCTET_LENGTH(contenido) AS size
    FROM archivos
    ORDER BY id DESC
  `;
  db.query(sql, (err, results) => {
    if (err) return res.status(500).json({ error: 'Error al listar archivos' });
    res.json(results);
  });
});

/* =========================
   4) Listar SOLO imágenes (metadatos)
========================= */
app.get('/api/imagenes', (req, res) => {
  const sql = `
    SELECT id, nombre, tipo, OCTET_LENGTH(contenido) AS size
    FROM archivos
    WHERE tipo LIKE 'image/%'
    ORDER BY id DESC
  `;
  db.query(sql, (err, results) => {
    if (err) return res.status(500).json({ error: 'Error al listar imágenes' });
    res.json(results);
  });
});

/* =========================
   Levantar servidor
========================= */
app
  .listen(PORT, () => {
    console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
    console.log('✅ Conectado a MySQL');
    console.log('📩 Subida protegida: POST /api/upload (x-api-key + campo "archivo")');
  })
  .on('error', (err) => {
    console.error('❌ Error al iniciar el servidor:', err);
    process.exit(1);
  });
