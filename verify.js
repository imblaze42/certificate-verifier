import { sha256 } from "ethers";
import { readCertificateStatus } from "./registry-reader.mjs";
import { isLocalHostname } from "./registry-config.mjs";

const pdfInput = document.querySelector("#certificate-pdf");
const result = document.querySelector("#hash-result");
const issuerContext = document.querySelector("#issuer-context");
let issuer = new URLSearchParams(location.search).get("issuer") ?? "";
function showIssuer() {
  issuerContext.textContent = issuer
    ? "Issuer wallet: " + issuer
    : "Check a PDF or hash across issuer workspaces. Match the issuer wallet to the one you expect.";
}
showIssuer();

const statusLabels = {
  0: "Unregistered — no record for this PDF in the certificate registry.",
  1: "Active — this PDF matches an issued certificate.",
  2: "Revoked — the issuer has revoked this certificate.",
};

async function describeCertificate(hash, selectedIssuer) {
  if (isLocalHostname(location.hostname)) {
    const status = await readCertificateStatus(hash, selectedIssuer);
    return [{ label: statusLabels[status] ?? "Unknown registry status." }];
  }

  const params = new URLSearchParams({ hash, lookup: selectedIssuer ? "issuance" : "all" });
  if (selectedIssuer) params.set("issuer", selectedIssuer);
  const response = await fetch("/api/registry-status?" + params);
  if (!response.ok) throw new Error("Registry unavailable.");
  const { matches, needsIssuer, status, issuanceTx } = await response.json();
  if (selectedIssuer) {
    return [{ label: statusLabels[status] ?? "Unknown registry status.", issuanceTx }];
  }
  if (needsIssuer) {
    return [{ label: "Many issuers registered this hash. Open the verification link from the issuer you want to check." }];
  }
  if (matches.length === 0) return [{ label: statusLabels[0] }];
  return matches.map(({ issuer, status, issuanceTx }) => {
    const label = statusLabels[status] ?? "Unknown registry status.";
    return {
      label: issuer ? label + " Issuer wallet: " + issuer : label + " Original demo issuer.",
      issuanceTx,
    };
  });
}

function renderCertificateResults(output, records, prefix = "") {
  output.textContent = prefix;
  for (const { label, issuanceTx } of records) {
    const row = document.createElement("span");
    row.className = "block";
    row.textContent = label;
    if (/^0x[0-9a-f]{64}$/i.test(issuanceTx ?? "")) {
      const link = document.createElement("a");
      link.href = "https://sepolia.etherscan.io/tx/" + issuanceTx;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.className = "underline";
      link.textContent = "View issuance on Sepolia Etherscan";
      row.append(" · ", link);
    }
    output.append(row);
  }
}

pdfInput.addEventListener("change", async () => {
  const file = pdfInput.files[0];
  const selectedIssuer = issuer;
  result.textContent = "";
  if (!file) return;

  // Show results only for the file that is currently selected.
  function show(message) {
    if (pdfInput.files[0] === file && selectedIssuer === issuer) result.textContent = message;
  }

  let hash;
  try {
    show("Calculating SHA-256…");
    const bytes = new Uint8Array(await file.arrayBuffer());
    hash = sha256(bytes);
  } catch {
    show("Could not read this file. Please select the PDF again.");
    return;
  }

  try {
    show(`SHA-256: ${hash} · Checking registry…`);
    const records = await describeCertificate(hash, selectedIssuer);
    if (pdfInput.files[0] === file && selectedIssuer === issuer) {
      renderCertificateResults(result, records, `SHA-256: ${hash}`);
    }
  } catch {
    show(
      `SHA-256: ${hash} · Registry unavailable. Try again in a moment.`,
    );
  }
});
const hashForm = document.querySelector("#hash-form");
const hashInput = document.querySelector("#certificate-hash");
const lookupResult = document.querySelector("#lookup-result");
let lookupVersion = 0;

hashInput.addEventListener("input", () => {
  lookupVersion++;
  lookupResult.textContent = "";
});

hashForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const currentLookup = ++lookupVersion;

  // Browser ke 0x-prefixed aur PowerShell ke plain hash dono accept karo.
  const hex = hashInput.value.trim().replace(/^0x/i, "");
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    lookupResult.textContent =
      "Enter a SHA-256 hash with exactly 64 hex digits.";
    return;
  }

  lookupResult.textContent = "Checking registry…";
  try {
    const records = await describeCertificate(`0x${hex}`, issuer);
    if (currentLookup === lookupVersion) {
      renderCertificateResults(lookupResult, records);
    }
  } catch {
    if (currentLookup === lookupVersion) {
      lookupResult.textContent =
        "Registry unavailable. Try again in a moment.";
    }
  }
});
// Verification link se hash padho aur existing form se check karo.
const sharedHash = new URLSearchParams(window.location.search).get("hash");

if (sharedHash) {
  hashInput.value = sharedHash;
  hashForm.requestSubmit();
}
const qrPanel = document.querySelector("#qr-panel");
const qrCanvas = document.querySelector("#qr-canvas");
const qrLink = document.querySelector("#qr-link");
const qrMessage = document.querySelector("#qr-message");

hashInput.addEventListener("input", () => {
  qrPanel.hidden = true;
  qrMessage.textContent = "";
});

document.querySelector("#show-qr").addEventListener("click", async () => {
  const hex = hashInput.value.trim().replace(/^0x/i, "").toLowerCase();
  qrPanel.hidden = true;
  qrMessage.textContent = "";

  if (!/^[0-9a-f]{64}$/.test(hex)) {
    qrMessage.textContent = "Enter a valid SHA-256 hash to create its QR code.";
    return;
  }

  const link = new URL("./verify.html", window.location.href);
  link.searchParams.set("hash", `0x${hex}`);
  if (issuer) link.searchParams.set("issuer", issuer);

  try {
    const { default: QRCode } = await import("qrcode");
    await QRCode.toCanvas(qrCanvas, link.href, { width: 240, margin: 4 });
    if (hashInput.value.trim().replace(/^0x/i, "").toLowerCase() !== hex)
      return;

    qrLink.href = link.href;
    const downloadLink = document.querySelector("#download-qr");
    downloadLink.href = qrCanvas.toDataURL("image/png");
    downloadLink.download = `certificate-qr-${hex.slice(0, 12)}.png`;
    qrPanel.hidden = false;
  } catch {
    qrMessage.textContent = "Could not generate the QR code. Please try again.";
  }
});
const qrUpload = document.querySelector("#qr-upload");
const uploadMessage = document.querySelector("#qr-upload-message");

qrUpload.addEventListener("change", async () => {
  const file = qrUpload.files[0];

  // Clear the previous hash and result before reading the new image.
  hashInput.value = "";
  hashInput.dispatchEvent(new Event("input"));
  const version = lookupVersion;
  uploadMessage.textContent = "";
  if (!file) return;

  uploadMessage.textContent = "Reading QR image…";

  try {
    const image = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));

    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();

    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const { default: jsQR } = await import("jsqr");
    const code = jsQR(pixels.data, pixels.width, pixels.height);

    if (version !== lookupVersion) return;
    if (!code) {
      uploadMessage.textContent = "No QR found. Choose a clearer image.";
      return;
    }

    // Read the hash locally, then reuse the existing Check hash form.
    const link = URL.parse(code.data);
    const hash = link?.searchParams.get("hash") ?? "";
    if (
      link?.origin !== location.origin ||
      link.pathname !== location.pathname ||
      !/^0x[0-9a-f]{64}$/i.test(hash)
    ) {
      uploadMessage.textContent = "Choose a QR generated by this verifier.";
      return;
    }

    issuer = link.searchParams.get("issuer") ?? "";
    result.textContent = "";
    showIssuer();
    hashInput.value = hash;
    uploadMessage.textContent = "Certificate QR read. See the status below.";
    hashForm.requestSubmit();
  } catch {
    if (version === lookupVersion) {
      uploadMessage.textContent = "Could not read the image. Try a PNG or JPG.";
    }
  }
});

