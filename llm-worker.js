// Maya's on-device brain. Runs in a background worker so the chat UI never freezes.
// Uses Transformers.js: tries the phone's GPU (WebGPU) first and falls back to the
// CPU (WebAssembly) when the GPU is missing or can't run the model (for example the
// "shader memory" errors some Android GPUs hit).
import { pipeline, TextStreamer, InterruptableStoppingCriteria, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

env.allowLocalModels = false;

let gen = null, genModel = null, device = null;
let queue = Promise.resolve();
let current = null; // { id, stopper }
const cancelled = new Set(); // ids interrupted before they started

const post = (m) => self.postMessage(m);

async function gpuOk() {
  try { return !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch { return false; }
}
async function gpuHasF16() {
  try { return (await navigator.gpu.requestAdapter())?.features.has('shader-f16'); } catch { return false; }
}

async function build(model, dev) {
  const dtype = dev === 'webgpu' ? ((await gpuHasF16()) ? 'q4f16' : 'q4') : 'q8';
  const p = await pipeline('text-generation', model, {
    device: dev, dtype,
    progress_callback: (i) => {
      if (i.status === 'progress_total') post({ type: 'progress', progress: i.progress / 100, loaded: i.loaded, total: i.total });
    },
  });
  // A tiny warm-up run: GPU shader problems usually show up here, not during download.
  await p([{ role: 'user', content: 'hi' }], { max_new_tokens: 1 });
  return p;
}

async function load(model) {
  if (gen && genModel === model) return;
  if (gen) { try { await gen.dispose(); } catch {} gen = null; genModel = null; }
  if (await gpuOk()) {
    post({ type: 'status', text: 'Loading on your GPU…' });
    try { gen = await build(model, 'webgpu'); device = 'gpu'; }
    catch (e) {
      post({ type: 'status', text: "GPU can't run this model, switching to the CPU (slower)…" });
      try { await gen?.dispose(); } catch {}
      gen = null;
    }
  }
  if (!gen) {
    post({ type: 'status', text: 'Loading on your CPU…' });
    gen = await build(model, 'wasm'); device = 'cpu';
  }
  genModel = model;
}

async function generate({ id, model, messages, maxTokens }) {
  await load(model);
  if (cancelled.delete(id)) return;
  const stopper = new InterruptableStoppingCriteria();
  current = { id, stopper };
  const streamer = new TextStreamer(gen.tokenizer, {
    skip_prompt: true, skip_special_tokens: true,
    callback_function: (text) => { if (text) post({ type: 'token', id, text }); },
  });
  try {
    await gen(messages, {
      max_new_tokens: maxTokens, do_sample: true, temperature: 0.9, top_p: 0.95,
      repetition_penalty: 1.1, streamer, stopping_criteria: stopper,
    });
  } finally { current = null; }
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'interrupt') {
    if (current && (m.id == null || current.id === m.id)) current.stopper.interrupt();
    else if (m.id != null) cancelled.add(m.id);
    return;
  }
  if (m.type === 'load') {
    queue = queue.then(() => load(m.model))
      .then(() => post({ type: 'ready', device }))
      .catch((err) => post({ type: 'load-error', message: String(err?.message || err) }));
    return;
  }
  if (m.type === 'generate') {
    queue = queue.then(() => generate(m))
      .then(() => post({ type: 'done', id: m.id, device }))
      .catch((err) => post({ type: 'error', id: m.id, message: String(err?.message || err) }));
  }
};
