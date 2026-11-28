// Servidor local ultrarrápido sin dependencias para KHIPUMATCH
// Incluye compresión Brotli/Gzip en memoria, ETag y Cache-Control.
// Uso desde la raíz del proyecto: node server/abrir_visor.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PORT = Number(process.env.PORT) || 8080;
const ROOT = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.csv':  'text/csv; charset=utf-8',
  '.scv':  'text/csv; charset=utf-8',
  '.svc':  'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt':  'text/plain; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.webp': 'image/webp'
};

const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.csv', '.scv', '.svc', '.json', '.txt', '.svg']);
// Caché en memoria de respuestas comprimidas (invalida automáticamente si cambia mtime)
const gzCache = new Map();

function getCompressed(fullPath, mtimeMs, encoding, cb) {
  const key = `${fullPath}|${mtimeMs}|${encoding}`;
  const hit = gzCache.get(key);
  if (hit) return cb(null, hit);

  fs.readFile(fullPath, (err, raw) => {
    if (err) return cb(err);
    const done = (zErr, buf) => {
      if (zErr) return cb(zErr);
      // Limpiar versiones viejas de este archivo
      for (const k of gzCache.keys()) {
        if (k.startsWith(fullPath + '|') && !k.includes(`|${mtimeMs}|`)) gzCache.delete(k);
      }
      gzCache.set(key, buf);
      cb(null, buf);
    };
    if (encoding === 'br') {
      zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }, done);
    } else {
      zlib.gzip(raw, { level: 6 }, done);
    }
  });
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const target = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = path.resolve(ROOT, target);

  if (!fullPath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Acceso denegado');
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404);
      return res.end('Archivo no encontrado');
    }

    const ext = path.extname(fullPath).toLowerCase();
    const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
    const isAsset = ext === '.png' || ext === '.jpg' || ext === '.webp' || ext === '.csv';
    const cacheControl = isAsset ? 'public, max-age=3600' : 'no-cache';

    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': cacheControl });
      return res.end();
    }

    const baseHeaders = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      ETag: etag,
      'Cache-Control': cacheControl,
      Vary: 'Accept-Encoding'
    };

    const ae = String(req.headers['accept-encoding'] || '');
    const canCompress = COMPRESSIBLE.has(ext) && stat.size > 1024;
    const encoding = canCompress ? (ae.includes('br') ? 'br' : (ae.includes('gzip') ? 'gzip' : null)) : null;

    if (encoding) {
      getCompressed(fullPath, stat.mtimeMs, encoding, (zErr, buf) => {
        if (zErr) {
          res.writeHead(500);
          return res.end('Error de lectura');
        }
        res.writeHead(200, {
          ...baseHeaders,
          'Content-Encoding': encoding,
          'Content-Length': buf.length
        });
        res.end(buf);
      });
    } else {
      res.writeHead(200, { ...baseHeaders, 'Content-Length': stat.size });
      fs.createReadStream(fullPath).pipe(res);
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`KHIPUMATCH listo (Brotli/Gzip + ETag) en: http://127.0.0.1:${PORT}/`);
  console.log(`Prototipo grabado original en:            http://127.0.0.1:${PORT}/prototypes/khipu-grabado.html`);
  console.log('Presiona Ctrl+C para detener el servidor.');
});
