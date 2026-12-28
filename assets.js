'use strict';
// Only static dependencies are requested. URLs never include paper text or filenames.
const Assets = (() => {
  // prettier-ignore
  const manifest = {
  "pdf": [
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.min.mjs",
    "3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440"
  ],
  "worker": [
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs",
    "1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa"
  ],
  "ort": [
    "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.js",
    "65e09376df69107e881b5c34d2d37aed333a366b6d941073ec518168e269b87d"
  ],
  "module": [
    "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.mjs",
    "30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8"
  ],
  "wasm": [
    "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm",
    "71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4"
  ],
  "vocab": [
    "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/vocab.txt",
    "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3"
  ],
  "model": [
    "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/onnx/model_quantized.onnx",
    "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"
  ]
};
  const pending = new Map();
  const received = new Map();
  function aiMB() {
    const keys = ['ort', 'module', 'wasm', 'vocab', 'model'];
    return (keys.reduce((sum, k) => sum + (received.get(k) || 0), 0) / 1000000).toFixed(1);
  }
  async function download(key, url) {
    const controller = new AbortController();
    let timer;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), 120000);
    };
    received.set(key, 0);
    reset();
    try {
      const response = await fetch(url, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      if (!response.ok) throw Error('HTTP ' + response.status);
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value.length) continue;
        reset();
        size += value.length;
        if (size > 32_000_000) {
          controller.abort();
          throw Error('资源大小异常');
        }
        chunks.push(value);
        received.set(key, size);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      return bytes;
    } catch (err) {
      received.delete(key);
      if (err.name === 'AbortError') throw Error('下载已连续两分钟没有响应');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  async function read(key) {
    const [url, expected] = manifest[key];
    let bytes;
    if (globalThis.offlineAssets) {
      const encoded = offlineAssets[url.split('/').pop()];
      bytes = Uint8Array.fromBase64
        ? Uint8Array.fromBase64(encoded)
        : Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    } else {
      bytes = await download(key, url);
    }
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== expected)
      throw Error('文件校验失败');
    return bytes;
  }
  function get(key) {
    if (!pending.has(key))
      pending.set(
        key,
        read(key).catch((e) => {
          pending.delete(key);
          throw Error('无法加载 ' + key + '，请重试或使用离线版。' + e.message);
        }),
      );
    return pending.get(key);
  }
  function js(bytes) {
    return URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  }
  return { get, js, aiMB };
})();
