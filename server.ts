import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import multer from 'multer';
import {
  requireFirebaseUser,
  rateLimitPerUser,
  sniffImageType,
  SUPPORTED_IMAGE_TYPES,
} from './serverSecurity';
import { securityHeaders, inlineScriptHashes } from './securityHeaders';
import firebaseConfig from './firebase-applet-config.json';

// Use memory storage for the uploaded image so we don't save to disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 }, // 10MB, one file per request
  fileFilter: (_req, file, cb) => {
    cb(null, (SUPPORTED_IMAGE_TYPES as readonly string[]).includes(file.mimetype));
  },
});

// Gemini model for reading schedule images. "gemini-flash-latest" follows
// Google's current Flash model; set GEMINI_MODEL to pin a specific one.
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
const GEMINI_FALLBACK_MODEL = 'gemini-2.5-flash';

// Per-account cap on schedule images (override with env vars if needed).
const IMAGE_LIMIT_MAX = Number(process.env.IMAGE_PARSE_LIMIT || 30);
const IMAGE_LIMIT_WINDOW_MS = Number(process.env.IMAGE_PARSE_WINDOW_MINUTES || 60) * 60 * 1000;

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers (CSP, nosniff, ...). In production the CSP allows the
  // single-file build's inline script by hash, so it must be read at startup.
  const isProduction = process.env.NODE_ENV === 'production';
  let scriptHashes: string[] = [];
  if (isProduction) {
    const indexPath = path.join(process.cwd(), 'dist', 'index.html');
    try {
      scriptHashes = inlineScriptHashes(fs.readFileSync(indexPath, 'utf8'));
    } catch (err) {
      console.error(`Could not read ${indexPath} for the CSP script hashes:`, err);
    }
  }
  app.use(securityHeaders({
    dev: !isProduction,
    scriptHashes,
    firebaseAuthDomain: firebaseConfig.authDomain,
    frameAncestors: process.env.FRAME_ANCESTORS ? process.env.FRAME_ANCESTORS.split(/\s+/) : undefined,
  }));
  app.use(express.json({ limit: '1mb' }));

  // API Route to download the standalone HTML app
  app.get('/api/download-html', (req, res) => {
    const htmlPath = path.join(process.cwd(), 'dist', 'index.html');
    res.download(htmlPath, 'shift-trader.html');
  });


  // Check API keys
  const geminiApiKey = process.env.GEMINI_API_KEY;
  let ai: GoogleGenAI | null = null;
  if (geminiApiKey) {
    ai = new GoogleGenAI({ apiKey: geminiApiKey });
  }

  // API Route to parse schedule PNG
  const imageRateLimit = rateLimitPerUser({ max: IMAGE_LIMIT_MAX, windowMs: IMAGE_LIMIT_WINDOW_MS });
  const handleUpload = (req: express.Request, res: express.Response, next: express.NextFunction) =>
    upload.single('file')(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        const msg = err.code === 'LIMIT_FILE_SIZE' ? 'That image is too large (10 MB max).' : 'Could not read the uploaded file.';
        return res.status(400).json({ error: msg });
      }
      if (err) return next(err);
      return next();
    });

  app.post('/api/parse-schedule', requireFirebaseUser, imageRateLimit, handleUpload, async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Please upload a PNG, JPEG, WebP or HEIC image of your schedule.' });
      }
      const realType = sniffImageType(req.file.buffer);
      if (!realType) {
        return res.status(400).json({ error: 'That file is not a supported image (PNG, JPEG, WebP or HEIC).' });
      }

      if (!ai) {
        return res.status(500).json({ error: 'GEMINI_API_KEY is not configured in the application environment variables.' });
      }

      const prompt = `You are a data extraction bot. Extract the schedule grid from this image.
The output MUST be in valid TSV (Tab-Separated Values) format.
Rules:
1. The first column is "Employee Name".
2. The remaining columns are the dates, formatted exactly as "MM/DD/YY Day" from the header (e.g., "06/01/26 Mon").
3. For each employee row, extract their shift information for each day.
4. If it's an active shift, capture the role, time, and any parentheses text exactly as shown. Separate multiple lines within a cell with a literal '\\n' string.
5. Use exactly ONE tab character to separate columns.
6. Provide ONLY the TSV output, no markdown blocks, no other text.
`;

      const contents = [
        prompt,
        {
          inlineData: {
            data: req.file.buffer.toString('base64'),
            mimeType: realType,
          },
        },
      ];
      let response;
      try {
        response = await ai.models.generateContent({ model: GEMINI_MODEL, contents });
      } catch (modelErr: any) {
        // If the configured model name isn't available, retry once with the fallback.
        const status = modelErr?.status ?? modelErr?.code;
        if (GEMINI_MODEL !== GEMINI_FALLBACK_MODEL && (status === 404 || /not found/i.test(String(modelErr?.message)))) {
          console.warn(`Gemini model ${GEMINI_MODEL} unavailable, retrying with ${GEMINI_FALLBACK_MODEL}`);
          response = await ai.models.generateContent({ model: GEMINI_FALLBACK_MODEL, contents });
        } else {
          throw modelErr;
        }
      }

      const extractedText = response.text || '';
      
      // Clean up markdown if the model hallucinated it
      const cleaned = extractedText.replace(/^```[a-z]*\n/, '').replace(/\n```$/, '').trim();

      res.status(200).json({ text: cleaned });
    } catch (error: any) {
      console.error('Error parsing schedule:', error);
      res.status(500).json({ error: 'Failed to process image with Gemini AI.' });
    }
  });

  // Vite middleware for development
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
