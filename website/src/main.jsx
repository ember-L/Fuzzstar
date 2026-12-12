import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import App from './App.jsx';

const root = createRoot(document.body);
flushSync(() => root.render(<App />));

// The kit scans the mounted markup and loads sibling modules from its public directory.
const kit = new URL('assets/', document.baseURI);
async function initDesign() {
  await import(/* @vite-ignore */ new URL('backgrounds/backgrounds.js', kit).href);
  await import(/* @vite-ignore */ new URL('system.js', kit).href);
  await import(/* @vite-ignore */ new URL('motion/motion.js', kit).href);
}
initDesign().catch(error => console.warn('绒星官网：视觉模块未能加载', error));

if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
