// WhatsApp: open the installed app instead of the wa.me / WhatsApp Web page.
// Every "https://wa.me/?text=…" link or window.open on these pages goes through here:
//  · phones/tablets: whatsapp://send?text=… (opens the app straight away; wa.me only if the app did not open)
//  · computers: WhatsApp Web's chat picker (web.whatsapp.com/send goes straight to the chats when
//    already signed in, without the wa.me landing page)
(function(){
  const movil = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const esWa = u => /^https:\/\/(wa\.me|api\.whatsapp\.com\/send)/i.test(String(u || ""));
  const texto = u => { try { const x = new URL(u); return x.searchParams.get("text") || ""; } catch { return ""; } };
  function abrir(text){
    const t = encodeURIComponent(text || "");
    if (!movil) { open("https://web.whatsapp.com/send?text=" + t, "_blank", "noopener"); return; }
    // if the page is left (the app opened), skip the fallback
    let fuera = false; const marca = () => { fuera = true; };
    addEventListener("pagehide", marca, {once:true}); document.addEventListener("visibilitychange", marca, {once:true});
    location.href = "whatsapp://send?text=" + t;
    setTimeout(() => { if (!fuera && !document.hidden) location.href = "https://wa.me/?text=" + t; }, 1800);
  }
  window.waAbrir = abrir;
  // links
  document.addEventListener("click", e => {
    const a = e.target.closest?.("a[href]"); if (!a || !esWa(a.href)) return;
    e.preventDefault(); abrir(texto(a.href));
  }, true);
  // window.open("https://wa.me/?text=…")
  const o = window.open;
  window.open = function(u, ...r){ if (esWa(u)) { abrir(texto(u)); return null; } return o.call(window, u, ...r); };
})();
