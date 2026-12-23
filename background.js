let fila = Promise.resolve(), ultimo = 0;
chrome.runtime.onMessage.addListener((msg, _s, responder) => {
  if (msg.tipo !== "verificar") return;
  fila = fila.then(async () => {
    // A API gratuita aceita 20 pedidos por minuto
    const espera = ultimo + 3100 - Date.now();
    if (espera > 0) await new Promise(r => setTimeout(r, espera));
    ultimo = Date.now();
    try {
      const r = await fetch("https://api.languagetool.org/v2/check", {
        method: "POST",
        body: new URLSearchParams({ text: msg.texto, language: "pt-BR" })
      });
      if (!r.ok) throw new Error(r.status);
      responder({ erros: (await r.json()).matches });
    } catch (e) { responder({ falha: true }); }
  });
  return true;
});
