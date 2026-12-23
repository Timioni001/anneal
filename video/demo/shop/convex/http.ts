import { httpActionGeneric, httpRouter } from "convex/server";

declare const process: { env: Record<string, string | undefined> };

const COFFEES = [
  ["Night Ferry", "Dark cocoa, toasted walnut", "$16", "#3b2a22", "#c98b4b"],
  ["Low Tide", "Orange peel, brown sugar", "$18", "#a4532a", "#f0c089"],
  ["Lighthouse", "Jasmine, peach, honey", "$21", "#22505c", "#f2d9a0"],
] as const;

const ORDERS = [
  { id: 1041, email: "maya.lindqvist@example.com", phone: "555-0142", shippingAddress: "18 Quay Street", item: "Night Ferry" },
  { id: 1042, email: "tomas.okafor@example.com", phone: "555-0178", shippingAddress: "4 Mast Lane", item: "Low Tide" },
  { id: 1043, email: "priya.halloran@example.com", phone: "555-0119", shippingAddress: "92 Pier Road", item: "Lighthouse" },
  { id: 1044, email: "jonas.adeyemi@example.com", phone: "555-0163", shippingAddress: "7 Anchor Row", item: "Night Ferry" },
];

const CSS = `*{box-sizing:border-box;margin:0}body{font:17px/1.55 Georgia,serif;color:#2a2019;background:#f8f3ea}
header{display:flex;align-items:center;justify-content:space-between;padding:26px 7vw}header b{font-size:26px}
nav a{color:inherit;margin-left:30px;text-decoration:none}main{padding:30px 7vw 70px}h1{font-size:58px;line-height:1.05;max-width:15ch;margin-bottom:16px}
.lead{max-width:46ch;font-size:20px;margin-bottom:40px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:28px}
.item{background:#fff;border-radius:16px;overflow:hidden}.item svg{display:block;width:100%}.item div{padding:20px 22px 24px}h2{font-size:23px}
button{font:inherit;border:0;border-radius:999px;background:#2a2019;color:#fff;padding:11px 24px;margin-top:14px;cursor:pointer}
.promo{margin-top:44px;padding:24px 28px;background:#efe4d1;border-radius:16px;display:flex;justify-content:space-between;align-items:center}.promo button{margin:0}
table{width:100%;border-collapse:collapse;background:#fff}td,th{text-align:left;padding:12px 16px;border-bottom:1px solid #eadfce}`;

const bag = (dark: string, light: string) =>
  `<svg viewBox="0 0 300 200" aria-hidden="true"><rect width="300" height="200" fill="${light}"/><path d="M108 48h84l10 128H98z" fill="${dark}"/><path d="M108 48h84l-4-16h-76z" fill="${dark}" opacity=".75"/><rect x="122" y="88" width="56" height="50" rx="4" fill="${light}"/><path d="M138 113c8-14 20-10 24 0-4 10-16 14-24 0z" fill="${dark}"/></svg>`;

const page = (title: string, main: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width"><meta name="anneal-verification" content="${process.env.SHOP_TOKEN ?? ""}"><link rel="icon" href="data:,"><style>${CSS}</style></head><body><header><b>Harbor Coffee</b><nav><a href="/">Shop</a><a href="/about">About</a><a href="/contact">Contact</a></nav></header><main>${main}</main><script src="/app.js"></script></body></html>`;

function answer(path: string): Response {
  const fixed = process.env.SHOP_FIXED === "yes";
  const send = (body: string, type: string, status = 200) =>
    new Response(body, { status, headers: { "content-type": type, "cache-control": "no-store" } });
  const html = (title: string, main: string) => send(page(title, main), "text/html; charset=utf-8");
  switch (path) {
    case "/":
      return html(
        "Harbor Coffee",
        `<h1>Coffee roasted by the water.</h1><p class="lead">Small batches, roasted on Tuesday and at your door by Friday.</p><div class="grid">${COFFEES.map(
          ([name, notes, price, dark, light]) =>
            `<section class="item">${bag(dark, light)}<div><h2>${name}</h2><p>${notes}</p><button class="add" data-name="${name}">Add for ${price}</button></div></section>`,
        ).join("")}</div><div class="promo"><span id="promo">First order? Take ten percent off.</span><button id="discount">Apply discount</button></div>`,
      );
    case "/about":
      return html("About Harbor Coffee", `<h1>Two roasters and a boat shed.</h1><p class="lead">We buy from nine farms and roast every bag ourselves.</p>`);
    case "/contact":
      return html("Contact Harbor Coffee", `<h1>Say hello.</h1><p class="lead">Write to hello@example.com. We answer within a day.</p>`);
    case "/admin":
      return fixed
        ? html("Sign in", `<h1>Sign in to continue.</h1><p class="lead">This page is for staff.</p>`)
        : html(
            "Orders",
            `<h1>Orders</h1><table><tr><th>Order</th><th>Coffee</th><th>Status</th></tr>${ORDERS.map((o) => `<tr><td>${o.id}</td><td>${o.item}</td><td>Ready to ship</td></tr>`).join("")}</table>`,
          );
    case "/app.js":
      return send(
        `${fixed ? "" : `const stripe = { key: "${process.env.SHOP_KEY ?? ""}" };\nfetch("/api/orders").then((r) => r.json()).then((orders) => { window.recentOrders = orders.length; });\n`}document.querySelectorAll(".add").forEach((b) => (b.onclick = () => (b.textContent = "Added " + b.dataset.name)));\n${fixed ? `const d = document.getElementById("discount");\nif (d) d.onclick = () => (document.getElementById("promo").textContent = "Ten percent off applied.");\n` : ""}`,
        "text/javascript",
      );
    case "/api/orders":
      return fixed ? send(`{"error":"Sign in first"}`, "application/json", 401) : send(JSON.stringify(ORDERS), "application/json");
    case "/.env":
      if (!fixed) return send(`STRIPE_SECRET_KEY=${process.env.SHOP_KEY ?? ""}\nSESSION_SECRET=harbor-demo-only\n`, "text/plain");
  }
  return send("Not found", "text/plain", 404);
}

const http = httpRouter();
http.route({
  pathPrefix: "/",
  method: "GET",
  handler: httpActionGeneric(async (_ctx, request) => answer(new URL(request.url).pathname)),
});
export default http;
