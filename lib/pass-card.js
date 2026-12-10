// 1080 x 1440 Digital Runner Pass Canvas Generator for Melattur Marathon 2026
// Uses the exact clean background template (/assets/runner-pass-template.jpg) without altering
// the white sky, official logo, runner illustration, colours, or proportions.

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

  async function renderToCanvas(canvas, runner, eventInfo, verifyUrl, qrLib) {
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext("2d");

    const img = await loadTemplateImage();
    // Draw exact uploaded background image (3:4 -> 1080x1440, zero stretching/cropping)
    ctx.drawImage(img, 0, 0, WIDTH, HEIGHT);

    // Right-side column positioned cleanly in open space (x = 636..1036), clear of runner illustration
    const rx = 636;
    const rw = 400;

    // 1. Official Runner Pass Banner
    ctx.save();
    ctx.shadowColor = "rgba(13, 27, 62, 0.22)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = "#F97316";
    roundRect(ctx, rx + 12, 338, rw - 24, 62, 12);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.font = "800 24px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText(eventInfo.passLabel || "OFFICIAL RUNNER PASS", rx + rw / 2, 378);

    // 2. White BIB Card
    ctx.save();
    ctx.shadowColor = "rgba(13, 27, 62, 0.25)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = "#FFFFFF";
    roundRect(ctx, rx, 416, rw, 238, 22);
    ctx.fill();
    ctx.restore();

    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(13, 27, 62, 0.10)";
    roundRect(ctx, rx, 416, rw, 238, 22);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#0D1B3E";
    ctx.font = "800 19px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText("BIB NUMBER", rx + rw / 2, 452);

    const bibText = String(runner.bibNumber || "000");
    const bibSize = fitText(ctx, bibText, rw - 44, 126, 72, "900");
    ctx.fillStyle = "#0D1B3E";
    ctx.font = `900 ${bibSize}px Inter, system-ui, -apple-system, sans-serif`;
    ctx.fillText(bibText, rx + rw / 2, 566);

    // Race Category Pill
    ctx.fillStyle = "#F97316";
    roundRect(ctx, rx + 24, 588, rw - 48, 46, 10);
    ctx.fill();
    const catText = String(runner.category || "OPEN RUN").toUpperCase();
    const catSize = fitText(ctx, catText, rw - 72, 23, 14, "800");
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 ${catSize}px Inter, system-ui, -apple-system, sans-serif`;
    ctx.fillText(catText, rx + rw / 2, 619);

    // 3. Participant & Jersey Card (navy frosted card for crisp contrast over skyline)
    const hasTeam = Boolean(runner.team && String(runner.team).trim());
    const pCardH = hasTeam ? 306 : 254;
    ctx.save();
    ctx.shadowColor = "rgba(4, 17, 51, 0.35)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = "rgba(13, 27, 62, 0.92)";
    roundRect(ctx, rx, 672, rw, pCardH, 20);
    ctx.fill();
    ctx.restore();

    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(147, 197, 253, 0.28)";
    roundRect(ctx, rx, 672, rw, pCardH, 20);
    ctx.stroke();

    const px = rx + 24;
    const pw = rw - 48;
    ctx.textAlign = "left";
    ctx.fillStyle = "#93C5FD";
    ctx.font = "700 17px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText("PARTICIPANT", px, 708);

    const nameText = String(runner.name || "RUNNER").toUpperCase();
    const nameSize = fitText(ctx, nameText, pw, 40, 22, "800");
    ctx.font = `800 ${nameSize}px Inter, system-ui, -apple-system, sans-serif`;
    const nameLines = wrapLines(ctx, nameText, pw, 2);
    ctx.fillStyle = "#FFFFFF";
    nameLines.forEach((ln, idx) => {
      ctx.fillText(ln, px, 752 + idx * (nameSize + 5));
    });

    const divY = 752 + (nameLines.length - 1) * (nameSize + 5) + 20;
    ctx.strokeStyle = "rgba(147, 197, 253, 0.3)";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px, divY); ctx.lineTo(px + pw, divY); ctx.stroke();

    const jY = divY + 32;
    ctx.fillStyle = "#93C5FD";
    ctx.font = "700 17px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText("JERSEY SIZE", px, jY);
    ctx.fillStyle = "#F97316";
    ctx.font = "900 50px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText(String(runner.jerseySize || "—"), px, jY + 50);

    if (hasTeam) {
      const tY = jY + 84;
      ctx.fillStyle = "#93C5FD";
      ctx.font = "700 16px Inter, system-ui, -apple-system, sans-serif";
      ctx.fillText("TEAM / CLUB", px, tY);
      const tText = String(runner.team).trim().toUpperCase();
      const tSize = fitText(ctx, tText, pw, 23, 15, "700");
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `700 ${tSize}px Inter, system-ui, -apple-system, sans-serif`;
      const tLines = wrapLines(ctx, tText, pw, 1);
      ctx.fillText(tLines[0] || tText, px, tY + 28);
    }

    // 4. Bottom Event Info Panel (Left)
    ctx.save();
    ctx.fillStyle = "rgba(4, 17, 51, 0.82)";
    roundRect(ctx, 48, 1138, 672, 206, 20);
    ctx.fill();
    ctx.restore();

    const evX = 76;
    const evY = 1184;
    ctx.textAlign = "left";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "800 28px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText(eventInfo.date || "SUNDAY, 20 DECEMBER 2026", evX + 42, evY);

    ctx.font = "600 22px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#E2E8F0";
    ctx.fillText(eventInfo.reportingTime || "Reporting: 6:30 AM", evX + 42, evY + 46);
    ctx.fillText(eventInfo.flagOffTime || "Flag-off: 7:00 AM onwards", evX + 42, evY + 88);
    ctx.fillText(eventInfo.venue || "Melattur, Malappuram, Kerala", evX + 42, evY + 130);

    // Minimal Orange Icons
    ctx.fillStyle = "#F97316";
    ctx.fillRect(evX, evY - 22, 24, 24);
    ctx.beginPath(); ctx.arc(evX + 12, evY + 38, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(evX + 3, evY + 72, 20, 16);
    ctx.beginPath(); ctx.arc(evX + 12, evY + 122, 11, 0, Math.PI * 2); ctx.fill();

    // 5. Scannable QR Code Card (Bottom Right)
    const qx = 760;
    const qy = 1094;
    const qSize = 236;
    ctx.save();
    ctx.shadowColor = "rgba(4, 17, 51, 0.35)";
    ctx.shadowBlur = 16;
    ctx.fillStyle = "#FFFFFF";
    roundRect(ctx, qx, qy, qSize, qSize, 20);
    ctx.fill();
    ctx.restore();

    ctx.lineWidth = 6;
    ctx.strokeStyle = "#F97316";
    roundRect(ctx, qx, qy, qSize, qSize, 20);
    ctx.stroke();

    if (typeof qrLib === "function") {
      const qr = qrLib(0, "M");
      qr.addData(verifyUrl);
      qr.make();
      const count = qr.getModuleCount();
      const pad = 18;
      const cell = (qSize - pad * 2) / count;
      ctx.fillStyle = "#0D1B3E";
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(
              Math.floor(qx + pad + c * cell),
              Math.floor(qy + pad + r * cell),
              Math.ceil(cell),
              Math.ceil(cell)
            );
          }
        }
      }
    }

    // SCAN TO VERIFY Pill
    ctx.fillStyle = "#F97316";
    roundRect(ctx, qx + 20, qy + qSize - 16, qSize - 40, 36, 8);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.font = "800 18px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText("SCAN TO VERIFY", qx + qSize / 2, qy + qSize + 8);

    // 6. Footer Bar
    ctx.fillStyle = "#041133";
    ctx.fillRect(0, 1364, WIDTH, 76);
    ctx.fillStyle = "#F97316";
    ctx.fillRect(64, 1400, 220, 3);
    ctx.fillRect(WIDTH - 284, 1400, 220, 3);
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.font = "700 25px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText(eventInfo.website || "mm26.sanshouofficial.com", WIDTH / 2, 1409);

    return canvas;
  }

  return { WIDTH, HEIGHT, renderToCanvas };
});
