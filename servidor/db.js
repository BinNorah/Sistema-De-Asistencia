const { Pool } = require('pg');
require('dotenv').config(); // Esto lee tu archivo .env

// Configuramos la conexión usando tus credenciales ocultas
const pool = new Pool({
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME
});

// Probamos si la conexión fue exitosa al arrancar
// Sugerencia para un log más preciso
pool.connect()
    .then(() => console.log(`Conexión exitosa a la base de datos: ${process.env.DB_NAME}`))
    .catch(err => console.error('Error de conexión:', err.stack));

module.exports = pool;