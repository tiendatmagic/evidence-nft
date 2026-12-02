const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const solc = require('solc');

async function main() {
  console.log('--- BẮT ĐẦU QUY TRÌNH DEPLOY & VERIFY EVIDENCE NFT LÊN BSC TESTNET ---');

  // 1. Read .env
  const envPath = path.resolve('.env');
  if (!fs.existsSync(envPath)) {
    throw new Error('.env file not found!');
  }
  const envContent = fs.readFileSync(envPath, 'utf8');
  const pKeyMatch = envContent.match(/PRIVATE_KEY=([a-fA-F0-9]+)/);
  if (!pKeyMatch) {
    throw new Error('PRIVATE_KEY not found in .env!');
  }
  const privateKey = '0x' + pKeyMatch[1];

  // 2. Resolve all Solidity sources for Standard JSON Input
  const allSources = {};

  function resolveSources(importPath) {
    let normalized = importPath.replace(/\\/g, '/');
    let resolvedFilePath;

    if (normalized.startsWith('@openzeppelin/')) {
      resolvedFilePath = path.resolve('node_modules', normalized);
    } else {
      resolvedFilePath = path.resolve(normalized);
    }

    if (!fs.existsSync(resolvedFilePath)) {
      throw new Error(`Source file not found: ${resolvedFilePath} (import was: ${importPath})`);
    }

    const key = normalized.startsWith('contracts/') ? normalized.replace(/^contracts\//, '') : normalized;
    if (allSources[key]) return key;

    const sourceCode = fs.readFileSync(resolvedFilePath, 'utf8');
    allSources[key] = { content: sourceCode };

    // Regex for imports
    const regex = /import\s+(?:(?:{[^}]*}|\*\s+as\s+\w+|\w+)\s+from\s+)?['"]([^'"]+)['"];/g;
    let match;
    while ((match = regex.exec(sourceCode)) !== null) {
      let dep = match[1];
      if (dep.startsWith('./') || dep.startsWith('../')) {
        const dir = path.dirname(normalized);
        dep = path.normalize(path.join(dir, dep)).replace(/\\/g, '/');
      }
      resolveSources(dep);
    }
    return key;
  }

  const rootContractKey = resolveSources('contracts/EvidenceNFT.sol');
  console.log(`[1/5] Đã giải quyết ${Object.keys(allSources).length} tập tin Solidity phụ thuộc.`);

  const standardJsonInput = {
    language: 'Solidity',
    sources: allSources,
    settings: {
      optimizer: {
        enabled: true,
        runs: 200
      },
      evmVersion: 'cancun',
      outputSelection: {
        '*': {
          '*': ['abi', 'evm.bytecode', 'metadata']
        }
      }
    }
  };

  // 3. Compile with solc
  console.log('[2/5] Đang biên dịch EvidenceNFT.sol bằng solc 0.8.38 (evmVersion: cancun, optimizer: 200)...');
  const compileOutput = JSON.parse(solc.compile(JSON.stringify(standardJsonInput)));

  if (compileOutput.errors) {
    const errors = compileOutput.errors.filter(e => e.severity === 'error');
    if (errors.length > 0) {
      console.error('Lỗi biên dịch:');
      errors.forEach(e => console.error(e.formattedMessage));
      process.exit(1);
    }
  }

  const targetContract = compileOutput.contracts['EvidenceNFT.sol']['EvidenceNFT'];
  if (!targetContract) {
    throw new Error('Không tìm thấy contract EvidenceNFT trong kết quả biên dịch!');
  }

  const abi = targetContract.abi;
  const bytecode = targetContract.evm.bytecode.object;
  console.log(`[2/5] Biên dịch thành công! Kích thước bytecode: ${bytecode.length / 2} bytes.`);

  // Save standard JSON input for manual verification fallback
  fs.writeFileSync('contracts/EvidenceNFT_StandardInput.json', JSON.stringify(standardJsonInput, null, 2), 'utf8');
  fs.writeFileSync('contracts/EvidenceNFT_ABI.json', JSON.stringify(abi, null, 2), 'utf8');

  // 4. Connect to BSC Testnet and deploy
  const rpcUrl = 'https://bsc-testnet-rpc.publicnode.com';
  console.log(`[3/5] Đang kết nối mạng BSC Testnet (Chain ID: 97) qua RPC: ${rpcUrl}...`);
  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const wallet = new ethers.Wallet(privateKey, provider);

  const balance = await provider.getBalance(wallet.address);
  console.log(`[3/5] Ví deployer: ${wallet.address}`);
  console.log(`[3/5] Số dư tBNB: ${ethers.formatEther(balance)} tBNB`);

  if (balance === 0n) {
    throw new Error('Số dư ví bằng 0, không thể deploy!');
  }

  const factory = new ethers.ContractFactory(abi, bytecode, wallet);
  console.log('[4/5] Đang gửi giao dịch khởi tạo hợp đồng EvidenceNFT...');
  const contract = await factory.deploy();
  console.log(`[4/5] Transaction Hash: ${contract.deploymentTransaction().hash}`);
  console.log('Đang chờ transaction được xác nhận trên khối...');

  await contract.waitForDeployment();
  const contractAddress = await contract.getAddress();
  console.log(`>>> HOÀN TẤT DEPLOY: Hợp đồng EvidenceNFT đã được triển khai tại: ${contractAddress}`);
  console.log(`>>> BscScan Testnet URL: https://testnet.bscscan.com/address/${contractAddress}`);

  // 5. Submit verification to Sourcify
  console.log('[5/5] Đang gửi mã nguồn Standard JSON lên Sourcify để verify...');
  try {
    const rawVersion = solc.version();
    const versionMatch = rawVersion.match(/^(\d+\.\d+\.\d+\+commit\.[0-9a-fA-F]+)/);
    const compilerVersion = versionMatch ? versionMatch[1] : '0.8.38+commit.1835d247';

    const sourcifyRes = await fetch(`https://sourcify.dev/server/v2/verify/97/${contractAddress}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stdJsonInput: standardJsonInput,
        compilerVersion,
        contractIdentifier: 'EvidenceNFT.sol:EvidenceNFT'
      })
    });

    const sourcifyData = await sourcifyRes.json();
    console.log('Sourcify response:', sourcifyData);

    if (sourcifyData.verificationId) {
      console.log(`Đang kiểm tra tiến trình xác minh (Job ID: ${sourcifyData.verificationId})...`);
      for (let i = 0; i < 10; i++) {
        await new Promise(r => setTimeout(r, 3000));
        const statusRes = await fetch(`https://sourcify.dev/server/v2/verify/${sourcifyData.verificationId}`);
        const statusData = await statusRes.json();
        console.log(`Trạng thái verify (lần ${i + 1}):`, statusData);
        if (statusData.isVerified || statusData.status === 'SUCCESS' || statusData.match) {
          console.log('>>> XÁC MINH SOURCIFY THÀNH CÔNG RỰC RỠ!');
          break;
        }
        if (statusData.error) {
          console.warn('Sourcify report:', statusData.error);
          break;
        }
      }
    }
  } catch (err) {
    console.warn('Sourcify verification warning:', err.message);
  }

  return contractAddress;
}

main().then(addr => {
  console.log(`\nDEPLOY THÀNH CÔNG: ${addr}`);
  process.exit(0);
}).catch(err => {
  console.error('\nLỖI QUY TRÌNH:', err);
  process.exit(1);
});
