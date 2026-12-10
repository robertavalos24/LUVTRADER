import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import multer from 'multer';

// Use memory storage for the uploaded image so we don't save to disk
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }); // 10MB limit

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Route to download the standalone HTML app
  app.get('/api/download-html', (req, res) => {
    const htmlPath = path.join(process.cwd(), 'dist', 'index.html');
    res.download(htmlPath, 'shift-trader.html');
  });

  // Serve beautiful code view for copy-pasting
  app.get('/code.html', (req, res) => {
    try {
      const app_code = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
      const trade_logic_code = fs.readFileSync(path.join(process.cwd(), 'src', 'utils', 'tradeLogic.ts'), 'utf8');

      function escapeHtml(text: string) {
        return text
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#039;");
      }

      const escapedApp = escapeHtml(app_code);
      const escapedTradeLogic = escapeHtml(trade_logic_code);

      const html_content = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Shift Trader - Code Copy Tool</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap">
  <style>
    body {
      font-family: 'Inter', sans-serif;
      background-color: #0f172a;
      color: #f1f5f9;
    }
    pre, code {
      font-family: 'JetBrains Mono', monospace;
    }
  </style>
</head>
<body class="min-h-screen flex flex-col">
  <header class="bg-slate-900 border-b border-slate-800 py-4 px-6 shadow-md">
    <div class="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
      <div class="flex items-center gap-3">
        <span class="text-2xl">🔄</span>
        <div>
          <h1 class="text-xl font-bold tracking-tight text-white">Shift Trader Code Export</h1>
          <p class="text-xs text-slate-400">Copy or download the complete modified application source code</p>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <a href="/" class="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold px-4 py-2 rounded-lg border border-slate-700 transition">
          ← Back to App
        </a>
      </div>
    </div>
  </header>

  <main class="flex-grow max-w-6xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-6">
    <div class="bg-slate-900/60 border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 class="text-sm font-bold text-white uppercase tracking-wider">Easy-to-Follow Directions</h2>
          <p class="text-xs text-slate-400 mt-0.5">Choose either the ready-to-open offline HTML file or copy the source code below.</p>
        </div>
        <a href="/api/download-html" download class="inline-flex items-center justify-center gap-2 bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold px-4 py-2 rounded-lg transition whitespace-nowrap shrink-0">
          ⬇ Download Ready-to-Use HTML File
        </a>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-300 leading-relaxed border-t border-slate-800 pt-4">
        <div class="space-y-2">
          <h3 class="font-bold text-amber-300">Option 1: Open the Offline HTML File (Easiest)</h3>
          <ol class="list-decimal pl-4 space-y-1.5 text-slate-300">
            <li>Click <strong class="text-white">Download Ready-to-Use HTML File</strong> above to save <code class="text-amber-200">shift-trader.html</code> to your computer.</li>
            <li>If you email the file to yourself, <strong class="text-white">download it to your device first</strong> instead of opening the email preview.</li>
            <li>Double-click <code class="text-amber-200">shift-trader.html</code> (or right-click &rarr; <strong class="text-white">Open with Chrome, Edge, or Safari</strong>).</li>
            <li>Inside the app, click <strong class="text-white">Directions</strong> in the top bar anytime for full walkthrough steps.</li>
          </ol>
        </div>
        <div class="space-y-2">
          <h3 class="font-bold text-indigo-300">Option 2: Copy the Source Code (For Developers)</h3>
          <ol class="list-decimal pl-4 space-y-1.5 text-slate-300">
            <li>Pick <code class="text-amber-200">src/utils/tradeLogic.ts</code> or <code class="text-indigo-200">src/App.tsx</code> using the tabs below.</li>
            <li>Click <strong class="text-white">Copy Code</strong> on the right to copy the entire file to your clipboard.</li>
            <li>Paste it into the matching file inside your project folder.</li>
            <li>Includes full <strong class="text-white">My Protections</strong> and <strong class="text-white">Coworker Protections</strong> (Allow Shortbacks, Split Days Off, Protect 2 Days Off, and Protect Single Days Off).</li>
          </ol>
        </div>
      </div>
    </div>

    <!-- Tabs Container -->
    <div class="flex-grow flex flex-col bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
      <div class="flex border-b border-slate-800 bg-slate-950/50 p-2 justify-between items-center flex-wrap gap-2">
        <div class="flex gap-2">
          <button onclick="switchTab('tradelogic')" id="tab-tradelogic" class="px-4 py-2 text-sm font-semibold rounded-lg transition-all border border-slate-700 text-amber-400 bg-slate-800">
            src/utils/tradeLogic.ts
          </button>
          <button onclick="switchTab('app')" id="tab-app" class="px-4 py-2 text-sm font-semibold rounded-lg transition-all border border-transparent text-slate-400 hover:bg-slate-800 hover:text-slate-200">
            src/App.tsx
          </button>
        </div>
        <button onclick="copyCurrentCode()" class="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-4 py-2 rounded-lg transition shadow-md">
          <span id="copy-icon">📋</span> <span id="copy-text">Copy Code</span>
        </button>
      </div>

      <!-- Code Areas -->
      <div class="flex-grow p-4 relative overflow-auto max-h-[70vh]">
        <div id="code-tradelogic-container" class="block">
          <pre><code class="text-xs text-amber-100 whitespace-pre" id="code-tradelogic">${escapedTradeLogic}</code></pre>
        </div>
        <div id="code-app-container" class="hidden">
          <pre><code class="text-xs text-slate-100 whitespace-pre" id="code-app">${escapedApp}</code></pre>
        </div>
      </div>
    </div>
  </main>

  <footer class="bg-slate-950 border-t border-slate-900 py-4 text-center text-xs text-slate-500">
    Shift Trader Application Code Viewer • 2026
  </footer>

  <script>
    let activeTab = 'tradelogic';

    function switchTab(tab) {
      activeTab = tab;
      
      const tabTradeLogic = document.getElementById('tab-tradelogic');
      const tabApp = document.getElementById('tab-app');
      const codeTradeLogic = document.getElementById('code-tradelogic-container');
      const codeApp = document.getElementById('code-app-container');

      if (tab === 'tradelogic') {
        tabTradeLogic.className = "px-4 py-2 text-sm font-semibold rounded-lg transition-all border text-amber-400 bg-slate-800 border-slate-700";
        tabApp.className = "px-4 py-2 text-sm font-semibold rounded-lg transition-all border border-transparent text-slate-400 hover:bg-slate-800 hover:text-slate-200";
        codeTradeLogic.classList.remove('hidden');
        codeTradeLogic.classList.add('block');
        codeApp.classList.remove('block');
        codeApp.classList.add('hidden');
      } else {
        tabApp.className = "px-4 py-2 text-sm font-semibold rounded-lg transition-all border text-indigo-400 bg-slate-800 border-slate-700";
        tabTradeLogic.className = "px-4 py-2 text-sm font-semibold rounded-lg transition-all border border-transparent text-slate-400 hover:bg-slate-800 hover:text-slate-200";
        codeApp.classList.remove('hidden');
        codeApp.classList.add('block');
        codeTradeLogic.classList.remove('block');
        codeTradeLogic.classList.add('hidden');
      }
      
      // Reset copy button status
      const copyText = document.getElementById('copy-text');
      const copyIcon = document.getElementById('copy-icon');
      copyText.innerText = 'Copy Code';
      copyIcon.innerText = '📋';
    }

    function copyCurrentCode() {
      const codeId = activeTab === 'tradelogic' ? 'code-tradelogic' : 'code-app';
      const codeText = document.getElementById(codeId).innerText;
      
      navigator.clipboard.writeText(codeText).then(() => {
        const copyText = document.getElementById('copy-text');
        const copyIcon = document.getElementById('copy-icon');
        copyText.innerText = 'Copied!';
        copyIcon.innerText = '✅';
        
        setTimeout(() => {
          copyText.innerText = 'Copy Code';
          copyIcon.innerText = '📋';
        }, 2000);
      }).catch(err => {
        console.error('Failed to copy text: ', err);
        alert('Could not copy automatically. Please select all code in the window and copy manually.');
      });
    }
  </script>
</body>
</html>`;
      res.send(html_content);
    } catch (err: any) {
      res.status(500).send("Error rendering code view: " + err.message);
    }
  });

  // Check API keys
  const geminiApiKey = process.env.GEMINI_API_KEY;
  let ai: GoogleGenAI | null = null;
  if (geminiApiKey) {
    ai = new GoogleGenAI({ apiKey: geminiApiKey });
  }

  // API Route to parse schedule PNG
  app.post('/api/parse-schedule', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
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

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          prompt,
          {
            inlineData: {
              data: req.file.buffer.toString('base64'),
              mimeType: req.file.mimetype
            }
          }
        ]
      });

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
  if (process.env.NODE_ENV !== 'production') {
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
