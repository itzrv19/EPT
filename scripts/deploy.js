const { ethers, artifacts, network } = require("hardhat");
const fs = require("node:fs");
const readline = require("node:readline/promises");

async function main() {
  const [a] = await ethers.getSigners();
  const chain = await ethers.provider.getNetwork();
  const id = Number(chain.chainId);
  if (![31337, 11155111].includes(id)) throw Error("Test only");

  const F = await ethers.getContractFactory("EventParticipationToken");
  const gas = await a.estimateGas(await F.getDeployTransaction());
  const fees = await ethers.provider.getFeeData();
  const price = fees.maxFeePerGas ?? fees.gasPrice;
  if (price === null) throw Error("No fee quote");
  const limit = (gas * 120n + 99n) / 100n;
  const maxFee = limit * price;

  console.log("Chain:", id, "Deployer:", a.address);
  console.log("Gas:", String(gas), "Max ETH:", ethers.formatEther(maxFee));

  if ((await ethers.provider.getBalance(a.address)) < maxFee) {
    throw Error("Insufficient test ETH");
  }

  if (id === 11155111) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    const answer = await rl.question("Type DEPLOY to confirm: ");
    rl.close();
    if (answer.trim() !== "DEPLOY") return;
  }

  const overrides =
    fees.maxFeePerGas !== null && fees.maxPriorityFeePerGas !== null
      ? {
          gasLimit: limit,
          maxFeePerGas: price,
          maxPriorityFeePerGas: fees.maxPriorityFeePerGas
        }
      : { gasLimit: limit, gasPrice: price };

  const token = await F.deploy(overrides);
  await token.waitForDeployment();
  const tx = token.deploymentTransaction();
  const receipt = await tx.wait();
  if (receipt.status !== 1) throw Error("Deployment failed");

  const { abi } = await artifacts.readArtifact("EventParticipationToken");
  const address = await token.getAddress();
  const config = { address, chainId: id, treasury: a.address, abi };

  fs.mkdirSync("frontend", { recursive: true });
  fs.writeFileSync("frontend/config.json", JSON.stringify(config, null, 2));

  console.log(network.name, address, tx.hash, receipt.blockNumber);
  console.log("Gas used:", String(receipt.gasUsed));
  console.log("Fee ETH:", ethers.formatEther(receipt.gasUsed * receipt.gasPrice));
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
