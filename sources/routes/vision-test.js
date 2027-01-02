const vision = require("../vision-test");

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const limit = 14 * 1024 * 1024;
    let size = 0;
    let chunks = [];
    req.on("data", chunk => {
      size += chunk.length;
      if (size > limit) {
        chunks = [];
        reject(Object.assign(new Error("Requisição acima de 14 MB."), { status: 413 }));
      } else chunks.push(chunk);
    });
    req.on("end", () => {
      if (size > limit) return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch (_) { reject(Object.assign(new Error("JSON inválido."), { status: 400 })); }
    });
    req.on("error", reject);
    req.on("aborted", () => reject(new Error("Requisição interrompida.")));
  });
}

module.exports = async function handleVisionRoutes(req, res, url) {
  if (url.pathname === "/api/vision/status" && req.method === "GET") {
    send(res, 200, vision.getStatus());
    return true;
  }
  if (url.pathname === "/api/vision/start" && req.method === "POST") {
    req.resume();
    try { await vision.ensureReady(); send(res, 200, vision.getStatus()); }
    catch (error) { send(res, 503, { ok: false, error: error.message }); }
    return true;
  }
  if (url.pathname === "/api/vision/test" && req.method === "POST") {
    try {
      const data = await readJson(req);
      try { vision.validateInput(data); }
      catch (error) { error.status = 400; throw error; }
      send(res, 200, await vision.runVisionTest(data));
    } catch (error) { send(res, error.status || 503, { ok: false, error: error.message }); }
    return true;
  }
  return false;
};
