/** The WebAssembly bytes are handed to the runtime by postMessage, so its built-in file URL must go. */
export const ortWithoutUrl = () => ({
  name: 'ort-without-url',
  enforce: 'pre',
  transform(code, id) {
    if (!id.includes('onnxruntime-web')) return null;
    const out = code.replaceAll(/new URL\("ort-wasm-simd-threaded\.wasm",\s*import\.meta\.url\)\.href/g, '""');
    if (out === code) this.warn(`no wasm URL found in ${id}`);
    return { code: out, map: null };
  },
});
