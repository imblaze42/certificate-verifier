export const loopbackHost = "127.0.0.1";
export const websitePort = 5174;
export const loginPort = 3003;
export const websiteOrigin = "http://" + loopbackHost + ":" + websitePort;
export const loginOrigin = "http://" + loopbackHost + ":" + loginPort;
export const allowedWebsiteOrigins = new Set([
  websiteOrigin,
  "http://localhost:" + websitePort,
]);
