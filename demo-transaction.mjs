export async function waitForDemoReceipt(provider, transaction, timeoutMs = 15_000) {
  let receipt = await provider.getTransactionReceipt(transaction.hash);
  if (!receipt) {
    const nextNonce = await provider.getTransactionCount(transaction.from, "pending");
    if (transaction.nonce > nextNonce) {
      throw new Error("The transaction is queued with nonce " + transaction.nonce +
        ", but the demo chain is waiting for nonce " + nextNonce + ". Check the pending transaction before retrying.");
    }
    try {
      receipt = await provider.waitForTransaction(transaction.hash, 1, timeoutMs);
    } catch (error) {
      if (error.code !== "TIMEOUT") throw error;
      throw new Error("The transaction was submitted but has not confirmed yet. Check Verify or MetaMask Activity before retrying.");
    }
  }
  if (receipt?.status !== 1) throw new Error("The demo chain rejected this transaction.");
  return receipt;
}
