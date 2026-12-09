import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { localChainHex, localChainId, registryAddress, rpcUrl } from "../registry-config.mjs";
import { loginOrigin, websiteOrigin } from "../app-config.mjs";
import { anvilCommand, chainStatePath, readSavedBlock, writeChainCheckpoint } from "./chain-state.mjs";
import { dataFolder } from "./db-path.mjs";

const root = new URL("../", import.meta.url);
const blockchain = new URL("blockchain/", root);
const authUrl = loginOrigin + "/api/health";
const children = new Set();
let stopping = false;
let serviceError;
let checkpointTimer;

function stop(exitCode = 0) {
  stopping = true;
  process.exitCode = exitCode;
  clearInterval(checkpointTimer);
  for (const child of children) child.kill();
}

process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());

function start(label, directory, script, args = [], oneOff = false) {
  return startProcess(label, directory, process.execPath, [script, ...args], oneOff);
}

function startProcess(label, directory, executable, args, oneOff = false) {
  const child = spawn(executable, args, {
    cwd: fileURLToPath(directory),
    stdio: "inherit",
    windowsHide: true,
  });

  children.add(child);
  child.once("exit", () => children.delete(child));

  const finished = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (oneOff && code === 0) resolve();
      else reject(new Error(`${label} exited (${signal ?? code}).`));
    });
  });

  if (oneOff) return finished;

  finished.catch((error) => {
    if (stopping) return;
    serviceError = error;
    console.error(error.message);
    stop(1);
  });
}

async function rpc(method, params = []) {
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(1500),
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(`${method} failed.`);
  return data.result;
}

async function authReady() {
  const response = await fetch(authUrl, { signal: AbortSignal.timeout(1500) });
  if (!response.ok) return false;
  const data = await response.json();
  return data.chainId === localChainHex && Object.hasOwn(data, "savedBlock");
}

async function websiteReady() {
  const options = { signal: AbortSignal.timeout(1500) };
  const [page, api] = await Promise.all([
    fetch(websiteOrigin + "/admin.html", options),
    fetch(websiteOrigin + "/api/health", options),
  ]);
  return page.ok && (await page.text()).includes('id="connect-issuer"') &&
    api.ok && (await api.json()).chainId === localChainHex;
}

async function ready(check) {
  try {
    return await check();
  } catch {
    return false;
  }
}

async function waitFor(label, check) {
  const deadline = Date.now() + 30_000;
  while (!stopping && Date.now() < deadline) {
    if (await ready(check)) return;
    await delay(300);
  }
  throw serviceError ?? new Error(`${label} did not start.`);
}

try {
  const existingChain = await ready(() => rpc("eth_chainId"));
  if (existingChain) {
    if (existingChain !== localChainHex) {
      throw new Error("Unexpected network at " + rpcUrl + ". Expected chain " + localChainId + ".");
    }
    const client = await rpc("web3_clientVersion");
    if (!/^anvil\//i.test(client)) {
      throw new Error("The old demo blockchain is still running. Stop its demo terminal and run npm run dev again.");
    }
  } else {
    await mkdir(dataFolder, { recursive: true });
    const savedBlock = await readSavedBlock();
    const { executable, args } = anvilCommand({ statePath: savedBlock === null ? undefined : chainStatePath });
    startProcess("Persistent demo blockchain", root, executable, args);
    await waitFor("Persistent demo blockchain", () => rpc("eth_chainId"));
  }

  if ((await rpc("eth_chainId")) !== localChainHex) {
    throw new Error("Unexpected network at " + rpcUrl + ". Expected chain " + localChainId + ".");
  }

  let registryCode = await rpc("eth_getCode", [registryAddress, "latest"]);
  if (registryCode === "0x" && !existingChain && Number(await rpc("eth_blockNumber")) === 0) {
    await start("Registry deployment", blockchain, "scripts/deploy.js", [], true);
    registryCode = await rpc("eth_getCode", [registryAddress, "latest"]);
  }
  if (registryCode === "0x") {
    throw new Error("The persistent demo chain has no Certificate Registry at " + registryAddress + ".");
  }

  const currentBlock = Number(await rpc("eth_blockNumber"));
  if (existingChain) {
    await waitFor("Demo blockchain disk checkpoint", async () => {
      const savedBlock = await readSavedBlock();
      return savedBlock !== null && savedBlock >= currentBlock;
    });
  } else {
    let savedBlock = await readSavedBlock();
    if (savedBlock !== currentBlock) {
      savedBlock = await writeChainCheckpoint(await rpc("anvil_dumpState"), currentBlock);
    }
    let checkpointing = false;
    checkpointTimer = setInterval(async () => {
      if (checkpointing || stopping) return;
      checkpointing = true;
      try {
        const latestBlock = Number(await rpc("eth_blockNumber"));
        if (latestBlock > savedBlock) {
          savedBlock = await writeChainCheckpoint(await rpc("anvil_dumpState"), latestBlock);
        }
      } catch (error) {
        if (!stopping) console.error("Could not save demo chain state: " + error.message);
      } finally {
        checkpointing = false;
      }
    }, 750);
  }

  if (!(await ready(authReady))) {
    if (await ready(async () => (await fetch(loginOrigin, { signal: AbortSignal.timeout(1500) })).status)) {
      throw new Error("An older login service is using " + loginOrigin + ". Stop that demo terminal and run npm run dev again.");
    }
    await start("Student database setup", root, "server/init-db.mjs", [], true);
    start("Login API", root, "server/auth-server.mjs");
    await waitFor("Login API", authReady);
  }

  if (!(await ready(websiteReady))) {
    start("Vite", root, "node_modules/vite/bin/vite.js");
    await waitFor("Vite", websiteReady);
  }

  console.log(`\nCertificate Verifier ready at ${websiteOrigin}\n`);
} catch (error) {
  if (!stopping) {
    console.error(error.message);
    stop(1);
  }
}
