import page from './mixit.html?raw';

/** Added to the MIXit page: the app picks the tool and hands it the current song. */
const BRIDGE = `<script>
addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.type !== 'gam-open') return;
  document.getElementById('t-' + m.tool)?.click();
  const id = { mix: 'file', split: 's-file', clean: 'c-file', fx: 'f-file', blend: 'b-file', midi: 'm-file' }[m.tool];
  const input = id && document.getElementById(id);
  if (!input || !m.file) return;
  const list = new DataTransfer();
  list.items.add(m.file);
  input.files = list.files;
  input.dispatchEvent(new Event('change'));
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') parent.postMessage({ type: 'gam-close' }, '*'); });
</script>`;

export function mixitPage(): Response {
  // The script goes last, after MIXit has wired up its own controls.
  const at = page.lastIndexOf('</body>');
  const html = at < 0 ? page + BRIDGE : page.slice(0, at) + BRIDGE + page.slice(at);
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}
