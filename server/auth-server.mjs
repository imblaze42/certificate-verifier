import { readSavedBlock } from "./chain-state.mjs";
import { localChainHex } from "../registry-config.mjs";
import { databasePath } from "./db-path.mjs";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { saveIssuedCertificate } from "./save-issued-certificate.mjs";
import { handleIssuerRegistration } from "./issuer-registration.mjs";
import { allowedWebsiteOrigins, loginOrigin, loginPort, loopbackHost, websiteOrigin } from "../app-config.mjs";

const db = new DatabaseSync(
  databasePath,
  { readOnly: true },
);
const findStudent = db.prepare(`
  SELECT roll, name, password_salt, password_hash
  FROM student_accounts WHERE roll = ?
`);

const sessions = new Map();
const sessionSeconds = 3600;
const sessionCookie = "certificate_verifier_demo_session";
const sessionPattern = new RegExp("(?:^|;\\s*)" + sessionCookie + "=([a-f0-9]{64})(?:;|$)");
const dummySalt = randomBytes(16);
const dummyHash = randomBytes(64);
let attempts = 0;

setInterval(() => {
  attempts = 0;
}, 60_000).unref();
setInterval(() => {
  for (const [token, session] of sessions) {
    if (session.expiresAt <= Date.now()) sessions.delete(token);
  }
}, 60_000).unref();

createServer(async (req, res) => {
  function reply(status, data) {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(data));
  }

  const cookie = req.headers.cookie?.match(sessionPattern)?.[1];
  const session = sessions.get(cookie);

  if (req.method === "GET" && req.url === "/api/health") {
    try {
      return reply(200, { chainId: localChainHex, savedBlock: await readSavedBlock() });
    } catch {
      return reply(503, { error: "The demo blockchain checkpoint could not be read." });
    }
  }

  if (req.method === "GET" && req.url === "/api/session") {
    const student = session?.expiresAt > Date.now() ? session.student : null;
    return reply(200, { student });
  }
  const pdfRoute = req.url?.match(
    /^\/api\/certificates\/(0x[0-9a-f]{64})\/pdf$/,
  );

  if (req.method === "GET" && (req.url === "/api/certificates" || pdfRoute)) {
    if (!session || session.expiresAt <= Date.now()) {
      return reply(401, { error: "Please log in first." });
    }

    const roll = session.student.roll;

    if (!pdfRoute) {
      const certificates = db
        .prepare(
          `
      SELECT hash, file_name AS fileName
      FROM student_certificates
      WHERE roll = ?
      ORDER BY file_name, hash
    `,
        )
        .all(roll);

      return reply(200, { certificates });
    }

    const certificate = db
      .prepare(
        `
    SELECT pdf
    FROM student_certificates
    WHERE roll = ? AND hash = ?
  `,
      )
      .get(roll, pdfRoute[1]);

    if (!certificate) {
      return reply(404, { error: "Certificate not found." });
    }

    res.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": "attachment",
      "Content-Length": certificate.pdf.byteLength,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    return res.end(certificate.pdf);
  }

  if (
    req.method !== "POST" ||
    ![
      "/api/login",
      "/api/logout",
      "/api/issuer/certificates",
      "/api/issuer/students",
    ].includes(req.url)
  ) {
    return reply(404, { error: "Not found." });
  }

  if (!allowedWebsiteOrigins.has(req.headers.origin)) {
    return reply(403, {
      error: "Open Certificate Verifier at " + websiteOrigin + " and try again.",
    });
  }

  if (req.url === "/api/logout") {
    sessions.delete(cookie);
    res.setHeader(
      "Set-Cookie",
      sessionCookie + "=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0",
    );
    return reply(200, { student: null });
  }

  if (
    !/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")
  ) {
    return reply(415, { error: "Expected JSON." });
  }
  if (
    req.url === "/api/issuer/certificates" ||
    req.url === "/api/issuer/students"
  ) {
    try {
      let body = "";
      let bytes = 0;
      req.setEncoding("utf8");

      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        bytes += Buffer.byteLength(chunk);
        if (bytes > 14 * 1024 * 1024) {
          req.resume();
          return reply(413, { error: "Certificate upload is too large." });
        }
        body += chunk;
      }

      let input;
      try {
        input = JSON.parse(body);
      } catch {
        return reply(400, { error: "Invalid certificate upload JSON." });
      }

      if (!input || typeof input !== "object" || Array.isArray(input)) {
        return reply(400, { error: "Invalid certificate upload." });
      }
      if (req.url === "/api/issuer/students") {
        return reply(200, await handleIssuerRegistration(input));
      }

      const certificate = await saveIssuedCertificate(input);
      return reply(200, { certificate });
    } catch (error) {
      return reply(400, { error: error.shortMessage || error.message });
    }
  }
  if (attempts >= 10) {
    return reply(429, { error: "Too many attempts. Try again in a minute." });
  }
  attempts++;

  try {
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      body += chunk;
      if (Buffer.byteLength(body) > 2048) {
        req.resume();
        return reply(413, { error: "Login request is too large." });
      }
    }

    let fields;
    try {
      fields = JSON.parse(body);
    } catch {
      return reply(400, { error: "Invalid login request." });
    }

    const roll =
      typeof fields?.roll === "string" ? fields.roll.trim().toUpperCase() : "";
    const password = fields?.password;
    if (
      !roll ||
      roll.length > 30 ||
      typeof password !== "string" ||
      !password ||
      password.length > 256
    ) {
      return reply(400, { error: "Enter your roll number and password." });
    }

    const account = findStudent.get(roll);
    const hash = scryptSync(password, account?.password_salt ?? dummySalt, 64, {
      N: 131072,
      r: 8,
      p: 1,
      maxmem: 256 * 1024 * 1024,
    });
    const matches = timingSafeEqual(hash, account?.password_hash ?? dummyHash);
    if (!account || !matches) {
      return reply(401, { error: "Incorrect roll number or password." });
    }

    const student = { roll: account.roll, name: account.name };
    const token = randomBytes(32).toString("hex");
    sessions.delete(cookie);
    sessions.set(token, {
      student,
      expiresAt: Date.now() + sessionSeconds * 1000,
    });
    res.setHeader(
      "Set-Cookie",
      `${sessionCookie}=${token}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${sessionSeconds}`,
    );
    return reply(200, { student });
  } catch {
    return reply(500, { error: "Login server error." });
  }
}).listen(loginPort, loopbackHost, () => {
  console.log("Student login server ready at " + loginOrigin + ".");
});
