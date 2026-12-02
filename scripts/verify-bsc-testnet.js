const fs = require('fs');
const path = require('path');
const solc = require('solc');

function getCompilerVersion() {
  const raw = solc.version();
  const match = raw.match(/^(\d+\.\d+\.\d+\+commit\.[0-9a-fA-F]+)/);
  if (!match) {
    throw new Error(`Unable to parse solc version: ${raw}`);
  }
  return match[1];
}

function getEtherscanApiKey() {
  const envPath = path.resolve('.env');
  if (!fs.existsSync(envPath)) return null;
  const envContent = fs.readFileSync(envPath, 'utf8');
  const match = envContent.match(/ETHERSCAN_API=([^\r\n]+)/);
  return match ? match[1].trim() : null;
}

async function verifySourcify(chainId, contractAddress, stdJsonInput, compilerVersion) {
  console.log(`\n[Sourcify] Submitting verification for ${contractAddress} on chain ${chainId}...`);
  const res = await fetch(`https://sourcify.dev/server/v2/verify/${chainId}/${contractAddress}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      stdJsonInput,
      compilerVersion,
      contractIdentifier: 'EvidenceNFT.sol:EvidenceNFT'
    })
  });

  const data = await res.json();
  console.log('[Sourcify] Initial response:', data);

  if (!res.ok && !data.verificationId) {
    throw new Error(`Sourcify error: ${JSON.stringify(data)}`);
  }

  if (data.verificationId) {
    for (let i = 0; i < 15; i++) {
      await new Promise(r => setTimeout(r, 3000));
      const statusRes = await fetch(`https://sourcify.dev/server/v2/verify/${data.verificationId}`);
      const statusData = await statusRes.json();
      const matchState = statusData.contract?.match || statusData.match;
      console.log(`[Sourcify] Poll #${i + 1}:`, {
        isJobCompleted: statusData.isJobCompleted,
        match: matchState,
        error: statusData.error
      });
      if (statusData.isJobCompleted) {
        if (matchState === 'exact_match' || matchState === 'match' || statusData.contract?.matchId) {
          console.log(`[Sourcify] Verified successfully (${matchState})!`);
          return true;
        }
        throw new Error(`Sourcify job failed: ${JSON.stringify(statusData.error || statusData)}`);
      }
    }
  }
  return false;
}

async function verifyBscScan(chainId, contractAddress, stdJsonInput, compilerVersion, apiKey) {
  if (!apiKey) {
    console.warn('\n[BscScan] Skipped: ETHERSCAN_API not found in .env');
    return false;
  }

  console.log(`\n[BscScan] Submitting verification via Etherscan V2 API for ${contractAddress}...`);
  const params = new URLSearchParams({
    apikey: apiKey,
    module: 'contract',
    action: 'verifysourcecode',
    contractaddress: contractAddress,
    sourceCode: JSON.stringify(stdJsonInput),
    codeformat: 'solidity-standard-json-input',
    contractname: 'EvidenceNFT.sol:EvidenceNFT',
    compilerversion: `v${compilerVersion}`
  });

  const res = await fetch(`https://api.etherscan.io/v2/api?chainid=${chainId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString()
  });
  const data = await res.json();
  console.log('[BscScan] Submit response:', data);

  if (data.status !== '1' || !data.result) {
    throw new Error(`BscScan submit failed: ${JSON.stringify(data)}`);
  }

  const guid = data.result;
  for (let i = 0; i < 15; i++) {
    await new Promise(r => setTimeout(r, 4000));
    const checkUrl = `https://api.etherscan.io/v2/api?chainid=${chainId}&module=contract&action=checkverifystatus&guid=${encodeURIComponent(guid)}&apikey=${encodeURIComponent(apiKey)}`;
    const checkRes = await fetch(checkUrl);
    const checkData = await checkRes.json();
    console.log(`[BscScan] Poll #${i + 1}:`, checkData);
    if (checkData.status === '1' || (typeof checkData.result === 'string' && checkData.result.toLowerCase().includes('pass'))) {
      console.log('[BscScan] Verified successfully!');
      return true;
    }
    if (typeof checkData.result === 'string' && checkData.result.toLowerCase().includes('already verified')) {
      console.log('[BscScan] Contract already verified!');
      return true;
    }
    if (typeof checkData.result === 'string' && checkData.result.toLowerCase().includes('fail')) {
      throw new Error(`BscScan verification failed: ${checkData.result}`);
    }
  }
  return false;
}

async function main() {
  const contractAddress = process.argv[2];
  const chainId = Number(process.argv[3] || 97);

  if (!contractAddress || !/^0x[a-fA-F0-9]{40}$/.test(contractAddress)) {
    throw new Error('Usage: node scripts/verify-bsc-testnet.js <contractAddress> [chainId=97]');
  }

  const stdInputPath = path.resolve('contracts/EvidenceNFT_StandardInput.json');
  if (!fs.existsSync(stdInputPath)) {
    throw new Error('contracts/EvidenceNFT_StandardInput.json not found');
  }

  const stdJsonInput = JSON.parse(fs.readFileSync(stdInputPath, 'utf8'));
  const compilerVersion = getCompilerVersion();
  const apiKey = getEtherscanApiKey();

  console.log(`Contract: ${contractAddress} (Chain ID: ${chainId})`);
  console.log(`Compiler: v${compilerVersion}`);

  const results = await Promise.allSettled([
    verifySourcify(chainId, contractAddress, stdJsonInput, compilerVersion),
    verifyBscScan(chainId, contractAddress, stdJsonInput, compilerVersion, apiKey)
  ]);

  results.forEach((r, idx) => {
    const target = idx === 0 ? 'Sourcify' : 'BscScan';
    if (r.status === 'rejected') {
      console.error(`[${target}] Failed:`, r.reason?.message || r.reason);
    }
  });

  if (results.every(r => r.status === 'rejected' || r.value === false)) {
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Verification error:', err);
  process.exit(1);
});
