import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { join } from "node:path";
import { loopbackHost } from "../app-config.mjs";
import { localChainId, rpcPort } from "../registry-config.mjs";
import { dataFolder } from "./db-path.mjs";

const require = createRequire(import.meta.url);
export const chainStatePath = join(dataFolder, "chain-state.json");

export function anvilCommand({ port = rpcPort, statePath } = {}) {
  const arch = process.arch === "x64" ? "amd64" : process.arch;
  const binary = process.platform === "win32" ? "anvil.exe" : "anvil";
  const packagePath = "@foundry-rs/anvil-" + process.platform + "-" + arch + "/bin/" + binary;
  let executable;
  try {
    executable = require.resolve(packagePath);
  } catch {
    throw new Error("Anvil is missing for this platform. Run npm install in the demo project folder.");
  }
  return { executable, args: [
    "--host", loopbackHost, "--port", String(port), "--chain-id", String(localChainId),
    "--quiet", ...(statePath ? ["--load-state", statePath] : []),
  ] };
}

export async function readSavedBlock() {
  try {
    const state = JSON.parse(await readFile(chainStatePath, "utf8"));
    const block = Number(state.best_block_number);
    return Number.isSafeInteger(block) && block >= 0 ? block : null;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    if (error instanceof SyntaxError) {
      throw new Error("The demo chain state file is incomplete. Restore a verified snapshot before starting.");
    }
    throw error;
  }
}

export async function writeChainCheckpoint(encodedState, minimumBlock) {
  if (typeof encodedState !== "string" || !/^0x[0-9a-f]+$/i.test(encodedState)) {
    throw new Error("The demo node returned an invalid checkpoint.");
  }
  const data = gunzipSync(Buffer.from(encodedState.slice(2), "hex"));
  const state = JSON.parse(data);
  const block = Number(state.best_block_number);
  if (!Number.isSafeInteger(block) || block < minimumBlock || !state.accounts || !Array.isArray(state.blocks)) {
    throw new Error("The demo node returned an incomplete checkpoint.");
  }

  // Only publish a complete, flushed snapshot. Killing the process during a
  // write can leave a temporary file, but cannot truncate the previous state.
  const temporaryPath = chainStatePath + "." + process.pid + ".tmp";
  try {
    await writeFile(temporaryPath, data, { flush: true });
    await rename(temporaryPath, chainStatePath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
  return block;
}
