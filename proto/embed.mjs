// E3: embeddings from a model already installed in Ollama. Vectors cached per text.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const MODEL = process.env.EMB ?? 'qwen3:4b';
const file = new URL(`./emb-${MODEL.replace(/\W/g, '_')}.local.json`, import.meta.url);
const cache = existsSync(file) ? JSON.parse(readFileSync(file)) : {};
export async function embed(texts) {
  const todo = [...new Set(texts.filter((t) => !(t in cache)))];
  for (let i = 0; i < todo.length; i += 16) {
    const batch = todo.slice(i, i + 16);
    const r = await fetch('http://localhost:11434/api/embed', { method: 'POST', body: JSON.stringify({ model: MODEL, input: batch, truncate: true }) });
    const { embeddings } = await r.json();
    batch.forEach((t, j) => (cache[t] = embeddings[j]));
  }
  if (todo.length) writeFileSync(file, JSON.stringify(cache));
  return texts.map((t) => cache[t]);
}
export const cos = (a, b) => {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) (d += a[i] * b[i]), (x += a[i] * a[i]), (y += b[i] * b[i]);
  return d / Math.sqrt(x * y);
};
