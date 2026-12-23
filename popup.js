(async () => {
  const c = await chrome.storage.local.get({ ativo: true, bloqueados: [], dicionario: [] });
  const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
  let h = ""; try { h = new URL(aba.url).hostname; } catch {}
  const $ = id => document.getElementById(id);
  $("ativo").checked = c.ativo;
  $("ativo").onchange = e => chrome.storage.local.set({ ativo: e.target.checked });
  $("site").checked = !c.bloqueados.includes(h);
  $("site").disabled = !h;
  $("site").onchange = e => {
    c.bloqueados = e.target.checked ? c.bloqueados.filter(x => x !== h) : [...c.bloqueados, h];
    chrome.storage.local.set({ bloqueados: c.bloqueados });
  };
  $("limpar").textContent = `Limpar dicionário (${c.dicionario.length})`;
  $("limpar").onclick = () => { chrome.storage.local.set({ dicionario: [] }); $("limpar").textContent = "Limpar dicionário (0)"; };
})();
