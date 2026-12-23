(() => {
  let campo, timer, texto = "", erros = [], aberto = false, falhou = false;
  let cfg = { ativo: true, bloqueados: [], dicionario: [] };
  const ignorados = new Set();
  chrome.storage.local.get(cfg).then(c => cfg = c);
  chrome.storage.onChanged.addListener(m => {
    for (const k in m) cfg[k] = m[k].newValue;
    if (!ligado()) limpar(); else if (campo) verificar();
  });
  const ligado = () => cfg.ativo && !cfg.bloqueados.includes(location.hostname);

  const host = document.createElement("div");
  const raiz = host.attachShadow({ mode: "closed" });
  raiz.innerHTML = `<style>
    :host{all:initial}
    .x{position:fixed;z-index:2147483647;font:14px/1.4 system-ui,sans-serif;color:#14231c}
    button{font:inherit;cursor:pointer;border:1px solid #c5d3cb;background:#fff;color:#14231c;border-radius:6px;padding:4px 9px}
    button:focus-visible{outline:2px solid #0b6e4f;outline-offset:2px}
    #selo{border-radius:20px;background:#0b6e4f;color:#fff;border:0;box-shadow:0 2px 8px #0005;font-weight:600}
    #selo.erro{background:#c1121f}
    #painel{width:300px;max-height:320px;overflow:auto;background:#f7faf8;border:1px solid #c5d3cb;border-radius:10px;box-shadow:0 8px 24px #0004;padding:10px}
    .item{border-bottom:1px solid #dde6e1;padding:8px 0}
    s{color:#c1121f;font-weight:600}
    .b{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}
    .s{background:#0b6e4f;color:#fff;border-color:#0b6e4f}
    a{color:#0b6e4f;font-size:12px}
    [hidden]{display:none}
  </style><div class="x" id="cs" hidden><button id="selo"></button></div><div class="x" id="painel" hidden></div>`;
  const cs = raiz.getElementById("cs"), selo = raiz.getElementById("selo"), painel = raiz.getElementById("painel");
  // impede que o clique tire o cursor do campo
  for (const el of [cs, painel]) el.addEventListener("mousedown", e => e.preventDefault());
  selo.onclick = () => { aberto = !aberto; desenhar(); };

  const simples = el => el.tagName === "TEXTAREA" || el.tagName === "INPUT";
  function editavel(el) {
    if (!el || el.readOnly || el.disabled) return null;
    if (el.tagName === "TEXTAREA") return el;
    if (el.tagName === "INPUT") return ["text", "search"].includes(el.type) && !/cc-|one-time|password/.test(el.autocomplete) ? el : null;
    if (!el.isContentEditable) return null;
    while (el.parentElement?.isContentEditable) el = el.parentElement;
    return el;
  }

  // Lê o texto e guarda onde cada trecho está no DOM
  function ler(el) {
    if (simples(el)) return { t: el.value, mapa: [] };
    let t = ""; const mapa = [];
    (function andar(n) {
      if (n.nodeType === 3) { mapa.push({ n, i: t.length }); t += n.data; return; }
      if (n.nodeName === "BR") { t += "\n"; return; }
      if (/^(P|DIV|LI|H\d|BLOCKQUOTE)$/.test(n.nodeName) && t && !t.endsWith("\n")) t += "\n";
      n.childNodes.forEach(andar);
    })(el);
    return { t: t.replace(/\u00a0/g, " "), mapa };
  }

  function faixa(mapa, ini, tam) {
    const ponto = (pos, fim) => {
      const m = mapa.find(m => fim ? pos > m.i && pos <= m.i + m.n.length : pos >= m.i && pos < m.i + m.n.length);
      return m && [m.n, pos - m.i];
    };
    const a = ponto(ini), b = ponto(ini + tam, true);
    if (!a || !b) return null;
    const r = document.createRange(); r.setStart(...a); r.setEnd(...b);
    return r;
  }

  const palavra = e => texto.substr(e.offset, e.length);

  async function verificar() {
    if (!campo || !ligado()) return;
    const atual = ler(campo).t;
    if (atual.trim().length < 2) return limpar();
    const res = await chrome.runtime.sendMessage({ tipo: "verificar", texto: atual.slice(0, 15000) }).catch(() => null);
    if (!campo || ler(campo).t !== atual) return;
    texto = atual;
    falhou = !res || res.falha;
    erros = falhou ? [] : res.erros.filter(e => {
      const p = texto.substr(e.offset, e.length);
      return !ignorados.has(p) && !cfg.dicionario.includes(p.toLowerCase());
    });
    desenhar();
  }

  function sublinhar() {
    if (!window.Highlight || !CSS.highlights) return;
    CSS.highlights.delete("corretor-ptbr");
    if (!campo || simples(campo)) return;
    const { mapa } = ler(campo);
    const faixas = erros.map(e => faixa(mapa, e.offset, e.length)).filter(Boolean);
    if (faixas.length) CSS.highlights.set("corretor-ptbr", new Highlight(...faixas));
  }

  const pausa = ms => new Promise(r => setTimeout(r, ms));
  async function trocar(e, novo) {
    const el = campo;
    if (!el || ler(el).t !== texto) return verificar();
    el.focus();
    if (simples(el)) el.setSelectionRange(e.offset, e.offset + e.length);
    else {
      const r = faixa(ler(el).mapa, e.offset, e.length);
      if (!r) return;
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    }
    await pausa(60); // o editor do WhatsApp precisa perceber a seleção
    if (!document.execCommand("insertText", false, novo) && simples(el)) {
      el.setRangeText(novo);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await pausa(60);
    const dif = novo.length - e.length;
    erros = erros.filter(x => x !== e).map(x => x.offset > e.offset ? { ...x, offset: x.offset + dif } : x);
    texto = ler(el).t;
    desenhar();
  }

  async function corrigirTudo() {
    // de trás para frente, para as posições não mudarem
    for (const e of [...erros].sort((a, b) => b.offset - a.offset)) {
      const atual = erros.find(x => x.offset === e.offset);
      if (atual?.replacements.length) await trocar(atual, atual.replacements[0].value);
    }
  }

  function botao(pai, rotulo, acao, classe = "") {
    const b = document.createElement("button");
    b.textContent = rotulo; b.className = classe; b.onclick = acao; pai.append(b);
  }
  const bloco = (pai, classe) => pai.appendChild(Object.assign(document.createElement("div"), { className: classe }));

  function desenhar() {
    if (!campo || !ligado()) return limpar();
    if (!host.isConnected) document.documentElement.append(host);
    cs.hidden = false;
    selo.textContent = falhou ? "Sem verificação" : erros.length ? `${erros.length} ${erros.length > 1 ? "erros" : "erro"}` : "✓";
    selo.className = erros.length || falhou ? "erro" : "";
    painel.hidden = !aberto;
    painel.replaceChildren();
    if (aberto) {
      if (falhou) bloco(painel, "item").textContent = "Não foi possível verificar. Confira a internet ou espere um minuto.";
      else if (!erros.length) bloco(painel, "item").textContent = "Nenhum erro encontrado.";
      if (erros.length > 1) botao(painel, "Corrigir tudo", corrigirTudo, "s");
      for (const e of erros) {
        const item = bloco(painel, "item"), p = palavra(e);
        item.append(Object.assign(document.createElement("s"), { textContent: p }));
        bloco(item, "").textContent = e.message;
        const b = bloco(item, "b");
        e.replacements.slice(0, 4).forEach(r => botao(b, r.value, () => trocar(e, r.value), "s"));
        botao(b, "Ignorar", () => { ignorados.add(p); erros = erros.filter(x => palavra(x) !== p); desenhar(); });
        botao(b, "Adicionar ao dicionário", () => {
          erros = erros.filter(x => palavra(x) !== p);
          chrome.storage.local.set({ dicionario: [...cfg.dicionario, p.toLowerCase()] });
          desenhar();
        });
      }
      const link = Object.assign(document.createElement("a"), { href: "https://languagetool.org", target: "_blank", textContent: "Verificação por LanguageTool" });
      painel.append(link);
    }
    posicionar(); sublinhar();
  }

  function posicionar() {
    if (!campo?.isConnected) return limpar();
    const r = campo.getBoundingClientRect();
    cs.style.left = Math.max(4, Math.min(r.right - 80, innerWidth - 130)) + "px";
    cs.style.top = Math.max(4, r.top - 34) + "px";
    painel.style.left = Math.max(4, Math.min(r.right - 320, innerWidth - 325)) + "px";
    const acima = r.top - 44;
    painel.style.top = acima > 200 ? "" : Math.min(r.bottom + 6, innerHeight - 200) + "px";
    painel.style.bottom = acima > 200 ? innerHeight - r.top + 40 + "px" : "";
    painel.style.maxHeight = (acima > 200 ? Math.min(acima, 320) : 190) + "px";
  }

  function limpar() {
    erros = []; aberto = false; falhou = false;
    cs.hidden = painel.hidden = true;
    window.CSS?.highlights?.delete("corretor-ptbr");
  }

  function agendar(el) {
    if (el !== campo) { limpar(); campo = el; }
    clearTimeout(timer);
    if (ligado()) timer = setTimeout(verificar, 1200);
  }
  document.addEventListener("focusin", e => { const el = editavel(e.composedPath()[0]); if (el) agendar(el); }, true);
  document.addEventListener("input", e => {
    const el = editavel(e.composedPath()[0]);
    if (!el) return;
    if (el === campo && ler(el).t !== texto) { erros = []; sublinhar(); if (!cs.hidden) desenhar(); }
    agendar(el);
  }, true);
  document.addEventListener("keyup", e => { if (e.key === "Enter" && campo) agendar(campo); }, true);
  addEventListener("scroll", () => { if (!cs.hidden) posicionar(); }, true);
  addEventListener("resize", () => { if (!cs.hidden) posicionar(); });
})();
