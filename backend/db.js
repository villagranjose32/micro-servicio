const mysql = require('mysql2');

const conexion = mysql.createConnection({
  host: 'localhost',
  user: 'root',
  password: 'root',      // tu pass si tenés
  database: 'juvenilescentralcordobadb'
});

conexion.connect((err) => {
  if (err) {
    console.error('❌ Error MySQL:', err.message);
    process.exit(1);
  }
  console.log('✅ Conectado a MySQL');
});

module.exports = conexion;

