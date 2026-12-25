// DP Assistant — Point d'entrée du bundle (esbuild → dist/app.js).

import React from 'react';
import { createRoot } from 'react-dom/client';
import { bootstrap } from './bootstrap.ts';
import { App } from './App.tsx';

bootstrap();

const container = document.getElementById('root');
if (!container) throw new Error('Élément #root absent de index.html');
createRoot(container).render(<App />);
window.dispatchEvent(new Event('dp:appReady'));
