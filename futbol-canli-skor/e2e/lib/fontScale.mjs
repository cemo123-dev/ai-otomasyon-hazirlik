// Büyük yazı benzetimi (T5-6, tasarım tur 5/7): Android "yazı boyutu" ayarının web karşılığı.
// fontSize VE lineHeight çarpılır (yalnız fontSize büyütülürse sabit satır yüksekliği yanlış kırpılma alarmı verir ya da
// gerçek kırpılmayı gizler). `data-maxfontscale` (ui.tsx maxFontScale) taşıyan metinde çarpan o değerle sınırlanır.
// Kullanım: `await scaleFonts(page, 1.3)`; `inputs: true` ile input'lar da büyütülür.
export function scaleFonts(page, scale, { inputs = true } = {}) {
  return page.evaluate(
    ([s, withInputs]) => {
      const sel = withInputs ? 'div[dir="auto"], span, input' : 'div[dir="auto"], span';
      for (const el of document.querySelectorAll(sel)) {
        if (el.dataset.scaled) continue;
        const st = getComputedStyle(el);
        const fs = parseFloat(st.fontSize);
        const cap = Number(el.closest('[data-maxfontscale]')?.dataset.maxfontscale ?? Infinity);
        const k = Math.min(s, cap);
        if (!fs) continue;
        el.style.fontSize = `${fs * k}px`;
        const lh = parseFloat(st.lineHeight); // "normal" → NaN: dokunulmaz
        if (lh) el.style.lineHeight = `${lh * k}px`;
        el.dataset.scaled = '1';
      }
    },
    [scale, inputs],
  );
}
