import { analyzeWindow } from './analysis.js';
let definitions, unitTypes;
self.onmessage = ({ data }) => {
  if (data.type === 'init') { definitions = data.definitions; unitTypes = data.unitTypes; return; }
  const began = performance.now();
  try { self.postMessage({ generation: data.generation, result: analyzeWindow(data.fragment, definitions, unitTypes), ms: performance.now() - began }); }
  catch (error) { self.postMessage({ generation: data.generation, error: String(error) }); }
};
