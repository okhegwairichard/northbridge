const MEMPOOL_DEFAULT_HOST = "https://mempool.space";
const MEMPOOL_API_BASE = "/api/v1";

/**
 * Get mempool API base URL from environment or use default
 */
function getMempoolApiUrl() {
  const host = process.env.MEMPOOL_API_HOST || MEMPOOL_DEFAULT_HOST;
  return `${host}${MEMPOOL_API_BASE}`;
}

/**
 * Validate transaction ID format based on standard crypto hash conventions
 */
function isValidTxFormat(txId, network = "") {
  if (!txId || typeof txId !== "string") return false;
  const clean = txId.trim();
  const net = String(network).toLowerCase();

  // EVM (Ethereum, BSC, Polygon, Arbitrum, Base, Optimism, etc.): 0x + 64 hex characters (66 chars total)
  const isEvmFormat = /^0x[a-fA-F0-9]{64}$/.test(clean);

  // 32-byte Hex (Bitcoin, TRON, etc.): 64 hex characters
  const isHex64Format = /^[a-fA-F0-9]{64}$/.test(clean);

  // Solana Signature: Base58 string of 87-88 characters
  const isSolanaFormat = /^[1-9A-HJ-NP-Za-km-z]{87,88}$/.test(clean);

  if (net.includes("sol") || net.includes("solana")) {
    return isSolanaFormat || isHex64Format;
  }
  if (net.includes("eth") || net.includes("erc") || net.includes("evm") || net.includes("bsc") || net.includes("polygon")) {
    return isEvmFormat || isHex64Format;
  }
  if (net.includes("btc") || net.includes("bitcoin") || net.includes("tron") || net.includes("trc")) {
    return isHex64Format;
  }

  // Unknown network - reject to avoid misclassification
  return false;
}

/**
 * Verify a transaction exists on the specified blockchain network
 * @param {string} txId - Transaction hash/signature to verify
 * @param {string} network - Network identifier (e.g., "bitcoin", "ethereum", "tron", "solana")
 * @returns {Promise<{found: boolean, confirmed: boolean, confirmations: number, txid: string}>}
 */
async function verifyTransaction(txId, network = "bitcoin") {
  if (!txId || typeof txId !== "string") {
    return { found: false, confirmed: false, confirmations: 0, txid: null };
  }

  const normalizedTxId = txId.trim();
  const netLabel = String(network || "").toLowerCase();

  // 1. First check if hash/ID format is valid for crypto
  if (!isValidTxFormat(normalizedTxId, netLabel)) {
    return { found: false, confirmed: false, confirmations: 0, txid: normalizedTxId };
  }

  // 2. Network-specific blockchain queries
  // A) Bitcoin
  if (netLabel.includes("btc") || netLabel.includes("bitcoin")) {
    // Bitcoin txids are canonical lowercase hex; normalize in case a wallet/copied ID has uppercase
    const btcTxId = normalizedTxId.toLowerCase();
    const baseUrl = getMempoolApiUrl();
    try {
      const response = await fetch(`${baseUrl}/tx/${btcTxId}/status`, { signal: AbortSignal.timeout(6000) });
      if (response.status === 404) {
        return { found: false, confirmed: false, confirmations: 0, txid: btcTxId };
      }
      if (response.ok) {
        const data = await response.json();
        return {
          found: true,
          confirmed: Boolean(data.confirmed),
          confirmations: Number(data.confirmations) || (data.confirmed ? 1 : 0),
          txid: btcTxId
        };
      }
      console.warn(`Mempool.space API returned non-OK status: ${response.status}`);
    } catch (error) {
      console.warn("Bitcoin transaction lookup error:", error.message);
    }
    // Fallback explorer before giving up (handles mempool.space outages/regional blocks)
    try {
      const blockstreamResponse = await fetch(`https://blockstream.info/api/tx/${btcTxId}/status`, { signal: AbortSignal.timeout(6000) });
      if (blockstreamResponse.ok) {
        const data = await blockstreamResponse.json();
        return {
          found: true,
          confirmed: Boolean(data.confirmed),
          confirmations: Number(data.confirmations) || (data.confirmed ? 1 : 0),
          txid: btcTxId
        };
      }
      if (blockstreamResponse.status === 404) {
        return { found: false, confirmed: false, confirmations: 0, txid: btcTxId };
      }
    } catch (error) {
      console.warn("Blockstream BTC fallback error:", error.message);
    }
    // Both explorers unreachable - valid BTC hash format: allow for manual review
    return { found: true, confirmed: false, confirmations: 0, txid: btcTxId, unverified: true };
  }

  // B) Ethereum / EVM Networks (0x... 66 chars)
  if (netLabel.includes("eth") || netLabel.includes("erc") || netLabel.includes("evm") || netLabel.includes("bsc") || netLabel.includes("polygon")) {
    try {
      // Query Ethereum Blockscout API (free public v2 API)
      const bsResponse = await fetch(`https://eth.blockscout.com/api/v2/transactions/${normalizedTxId}`, { signal: AbortSignal.timeout(6000) });
      if (bsResponse.status === 404) {
        // Transaction not found - try fallback RPC
        console.debug("Blockscout returned 404, trying fallback RPC");
      } else if (bsResponse.ok) {
        const data = await bsResponse.json();
        // Blockscout v2 returns {status: "ok", result: {...}} for found transactions
        if (data && data.status === "ok" && data.result) {
          const result = data.result;
          const isConf = result?.blockNumber !== null && result?.blockNumber !== undefined;
          return {
            found: true,
            confirmed: isConf,
            confirmations: isConf ? 1 : 0,
            txid: normalizedTxId
          };
        }
        // If we got ok response but data doesn't look right, continue to fallback
      } else {
        console.warn(`Blockscout API returned status ${bsResponse.status}`);
      }

      // Backup: Public Cloudflare Ethereum RPC
      try {
        const rpcResponse = await fetch("https://cloudflare-eth.com", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", method: "eth_getTransactionByHash", params: [normalizedTxId], id: 1 }),
          signal: AbortSignal.timeout(6000)
        });
        if (rpcResponse.ok) {
          const rpcData = await rpcResponse.json();
          if (rpcData && rpcData.result === null) {
            return { found: false, confirmed: false, confirmations: 0, txid: normalizedTxId };
          }
          if (rpcData && rpcData.result) {
            const isConfirmed = Boolean(rpcData.result.blockNumber);
            return {
              found: true,
              confirmed: isConfirmed,
              confirmations: isConfirmed ? 1 : 0,
              txid: normalizedTxId
            };
          }
        }
      } catch (rpcError) {
        console.warn("EVM RPC fallback error:", rpcError.message);
      }
    } catch (error) {
      console.warn("EVM transaction lookup error:", error.message);
      // Valid EVM hash format: allow as pending manual review if APIs were unreachable
      return { found: true, confirmed: false, confirmations: 0, txid: normalizedTxId, unverified: true };
    }
    // If both Blockscout and RPC failed without exception, allow for manual review
    return { found: true, confirmed: false, confirmations: 0, txid: normalizedTxId, unverified: true };
  }

  // C) TRON (TRX / TRC-20)
  if (netLabel.includes("tron") || netLabel.includes("trc")) {
    // TronGrid is primary
    try {
      const gridResponse = await fetch(`https://trongrid.org/trongrid/v1/transactions/${normalizedTxId}`, {
        headers: {
          "TRON-GUID": "true",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        },
        signal: AbortSignal.timeout(6000)
      });
      if (gridResponse.ok) {
        const data = await gridResponse.json();
        const txData = data?.data?.[0];
        if (txData) {
          const confirmed = txData.confirmed === true || txData.receipt?.result === "SUCCESS";
          return {
            found: true,
            confirmed,
            confirmations: confirmed ? 1 : 0,
            txid: normalizedTxId
          };
        } else if (data?.success && data?.data?.length === 0) {
          // Transaction explicitly not found in TronGrid
          return { found: false, confirmed: false, confirmations: 0, txid: normalizedTxId };
        }
      }
    } catch (error) {
      console.warn("TronGrid lookup error:", error.message);
    }

    // Fallback to Tronscan API
    try {
      const tronResponse = await fetch(`https://api.tronscan.org/api/transaction-info?hash=${normalizedTxId}`, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        },
        signal: AbortSignal.timeout(6000)
      });
      if (tronResponse.ok) {
        const data = await tronResponse.json();
        if (data && Object.keys(data).length > 0 && !data.notFound) {
          const confirmed = data.confirmed === true || data.contractRet === "SUCCESS";
          return {
            found: true,
            confirmed,
            confirmations: confirmed ? 1 : 0,
            txid: normalizedTxId
          };
        } else if (data && (data.notFound || Object.keys(data).length === 0)) {
          return { found: false, confirmed: false, confirmations: 0, txid: normalizedTxId };
        }
      }
    } catch (error) {
      console.warn("Tronscan fallback error:", error.message);
    }

    // If both failed or timed out, allow as unverified for manual review
    return { found: true, confirmed: false, confirmations: 0, txid: normalizedTxId, unverified: true };
  }

  // D) Solana (Base58 signatures are 87-88 chars, but we need network to be specified)
  if (netLabel.includes("sol") || netLabel.includes("solana")) {
    try {
      const solResponse = await fetch("https://api.mainnet-beta.solana.com", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignatureStatuses", params: [[normalizedTxId]] }),
        signal: AbortSignal.timeout(6000)
      });
      if (solResponse.ok) {
        const data = await solResponse.json();
        const status = data?.result?.value?.[0];
        if (!status) {
          return { found: false, confirmed: false, confirmations: 0, txid: normalizedTxId };
        }
        const confirmed = status.confirmationStatus === "finalized" || status.confirmationStatus === "confirmed";
        return {
          found: true,
          confirmed,
          confirmations: confirmed ? 1 : 0,
          txid: normalizedTxId
        };
      }
      console.warn(`Solana API returned non-OK status: ${solResponse.status}`);
      // Allow for manual review if API is temporarily unavailable
      return { found: true, confirmed: false, confirmations: 0, txid: normalizedTxId, unverified: true };
    } catch (error) {
      console.warn("Solana transaction lookup error:", error.message);
      // Valid Solana signature format: allow as pending manual review if APIs were unreachable
      return { found: true, confirmed: false, confirmations: 0, txid: normalizedTxId, unverified: true };
    }
  }

  // Unknown network - reject as invalid
  return { found: false, confirmed: false, confirmations: 0, txid: normalizedTxId };
}

/**
 * Get raw transaction details from mempool
 * @param {string} txId - Transaction hash
 * @param {string} network - Network identifier
 * @returns {Promise<Object|null>}
 */
async function getTransactionDetails(txId, network = "bitcoin") {
  if (!txId || typeof txId !== "string") return null;
  const status = await verifyTransaction(txId, network);
  return status.found ? status : null;
}

module.exports = {
  verifyTransaction,
  getTransactionDetails,
  getMempoolApiUrl,
  isValidTxFormat
};
