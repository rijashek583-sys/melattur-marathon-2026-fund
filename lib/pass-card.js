// 1080 x 1440 Digital Runner Pass Canvas Generator for Melattur Marathon 2026
// Uses the exact approved template image (/assets/runner-pass-template.jpg) without altering
// the illustration, header, event details, or footer, overlaying only dynamic BIB, category,
// participant name, numeric jersey size, optional team/club, and scannable QR code.

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MarathonPassCard = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  const WIDTH = 1080;
  const HEIGHT = 1440;
  const TEMPLATE_SRC = "/assets/runner-pass-template.jpg";

  let cachedTemplateImg = null;

  function loadTemplateImage() {
    if (cachedTemplateImg && cachedTemplateImg.complete) {
      return Promise.resolve(cachedTemplateImg);
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        cachedTemplateImg = img;
        resolve(img);
      };
      img.onerror = () => reject(new Error("Failed to load runner pass template image"));
      img.src = TEMPLATE_SRC;
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function fitText(ctx, text, maxWidth, startSize, minSize, weight = "800") {
    let size = startSize;
    while (size >= minSize) {
      ctx.font = `${weight} ${size}px Inter, system-ui, -apple-system, sans-serif`;
      if (ctx.measureText(text).width <= maxWidth) break;
      size -= 2;
    }
    return size;
  }

  function wrapLines(ctx, text, maxWidth, maxLines = 2) {
    const words = String(text || "").trim().split(/\s+/);
    const lines = [];
    let current = "";
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = w;
        if (lines.length === maxLines - 1) break;
      }
    }
    if (current && lines.length < maxLines) lines.push(current);
    return lines;
  }

  function sampleRgb(ctx, x, y) {
    const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    return `rgb(${d[0]}, ${d[1]}, ${d[2]})`;
  }

  async function renderToCanvas(canvas, runner, eventInfo, verifyUrl, qrLib) {
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext("2d");

    const img = await loadTemplateImage();
    // Draw exact supplied template scaled cleanly to 1080 x 1440
    ctx.drawImage(img, 0, 0, WIDTH, HEIGHT);

    // 1. Replace sample BIB & Category inside the existing white BIB card
    ctx.fillStyle = "#FFFFFF";
    roundRect(ctx, 518, 518, 495, 208, 18);
    ctx.fill();

    const bibText = String(runner.bibNumber || "000");
    const bibSize = fitText(ctx, bibText, 445, 148, 84, "900");
    ctx.textAlign = "center";
    ctx.fillStyle = "#0D1B3E";
    ctx.font = `900 ${bibSize}px Inter, system-ui, -apple-system, sans-serif`;
    ctx.fillText(bibText, 766, 648);

    // Category orange pill
    ctx.fillStyle = "#F97316";
    roundRect(ctx, 542, 668, 448, 48, 10);
    ctx.fill();
    const catText = String(runner.category || "OPEN RUN").toUpperCase();
    const catSize = fitText(ctx, catText, 420, 26, 16, "800");
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 ${catSize}px Inter, system-ui, -apple-system, sans-serif`;
    ctx.fillText(catText, 766, 701);

    // 2. Seamlessly cover sample PARTICIPANT / SANJU / JERSEY SIZE / 40 area using sampled background gradient
    const topLeftCol = sampleRgb(ctx, 595, 748);
    const botLeftCol = sampleRgb(ctx, 595, 1045);
    const patchGrad = ctx.createLinearGradient(0, 745, 0, 1052);
    patchGrad.addColorStop(0, topLeftCol);
    patchGrad.addColorStop(1, botLeftCol);
    ctx.fillStyle = patchGrad;
    ctx.fillRect(595, 745, 445, 308);

    const px = 610;
    const pw = 415;
    ctx.textAlign = "left";
    ctx.fillStyle = "#93C5FD";
    ctx.font = "700 20px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText("PARTICIPANT", px, 782);

    const nameText = String(runner.name || "RUNNER").toUpperCase();
    const nameSize = fitText(ctx, nameText, pw, 52, 28, "900");
    ctx.font = `900 ${nameSize}px Inter, system-ui, -apple-system, sans-serif`;
    const nameLines = wrapLines(ctx, nameText, pw, 2);
    ctx.fillStyle = "#FFFFFF";
    nameLines.forEach((ln, idx) => {
      ctx.fillText(ln, px, 834 + idx * (nameSize + 6));
    });

    const divY = 834 + (nameLines.length - 1) * (nameSize + 6) + 20;
    ctx.strokeStyle = "rgba(147, 197, 253, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px, divY); ctx.lineTo(px + pw, divY); ctx.stroke();

    const jY = divY + 32;
    ctx.fillStyle = "#93C5FD";
    ctx.font = "700 20px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText("JERSEY SIZE", px, jY);
    ctx.fillStyle = "#F97316";
    ctx.font = "900 60px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText(String(runner.jerseySize || "—"), px, jY + 58);

    // Optional Team / Club (completely hidden if empty)
    if (runner.team && String(runner.team).trim()) {
      const tx = px + 185;
      ctx.fillStyle = "#93C5FD";
      ctx.font = "700 18px Inter, system-ui, -apple-system, sans-serif";
      ctx.fillText("TEAM / CLUB", tx, jY);
      const tText = String(runner.team).trim().toUpperCase();
      const tSize = fitText(ctx, tText, pw - 190, 24, 15, "800");
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `800 ${tSize}px Inter, system-ui, -apple-system, sans-serif`;
      const tLines = wrapLines(ctx, tText, pw - 190, 2);
      tLines.forEach((ln, i) => ctx.fillText(ln, tx, jY + 34 + i * (tSize + 4)));
    }

    // 3. Replace sample QR matrix inside the existing orange-bordered white QR box
    const qrBoxX = 768;
    const qrBoxY = 1082;
    const qrBoxSize = 210;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);

    if (typeof qrLib === "function") {
      const qr = qrLib(0, "M");
      qr.addData(verifyUrl);
      qr.make();
      const count = qr.getModuleCount();
      const pad = 10;
      const cell = (qrBoxSize - pad * 2) / count;
      ctx.fillStyle = "#0D1B3E";
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(
              Math.floor(qrBoxX + pad + c * cell),
              Math.floor(qrBoxY + pad + r * cell),
              Math.ceil(cell),
              Math.ceil(cell)
            );
          }
        }
      }
    }

    return canvas;
  }

  return { WIDTH, HEIGHT, renderToCanvas };
});
