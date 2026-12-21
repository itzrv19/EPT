const assert = require("node:assert/strict");
const { ethers } = require("hardhat");

const units = (n) => ethers.parseUnits(String(n), 18);

describe("Event Participation Token", function () {
  let token, a, b, c;

  beforeEach(async function () {
    [a, b, c] = await ethers.getSigners();
    token = await ethers.deployContract("EventParticipationToken");
    await token.waitForDeployment();
  });

  it("checks metadata and initial supply", async function () {
    assert.equal(await token.name(), "Event Participation Token");
    assert.equal(await token.symbol(), "EPT");
    assert.equal(await token.decimals(), 18n);
    assert.equal(await token.totalSupply(), units(1000000));
    assert.equal(await token.balanceOf(a.address), units(1000000));
  });

  it("transfers 100 tokens", async function () {
    await (await token.transfer(b.address, units(100))).wait();
    assert.equal(await token.balanceOf(b.address), units(100));
    assert.equal(await token.balanceOf(a.address), units(999900));
  });

  it("approves spender B for 50 tokens without transferring balances", async function () {
    await (await token.approve(b.address, units(50))).wait();
    assert.equal(await token.allowance(a.address, b.address), units(50));
    assert.equal(await token.balanceOf(b.address), 0n);
  });

  it("allows spender B to transferFrom 30 tokens from A to C", async function () {
    await (await token.approve(b.address, units(50))).wait();
    await (await token.connect(b).transferFrom(a.address, c.address, units(30))).wait();
    assert.equal(await token.balanceOf(c.address), units(30));
    assert.equal(await token.balanceOf(a.address), units(999970));
    assert.equal(await token.allowance(a.address, b.address), units(20));
  });

  it("rejects transfer when sender has insufficient balance", async function () {
    await assert.rejects(token.connect(b).transfer(c.address, units(1)));
  });

  it("rejects transferFrom when amount exceeds allowance", async function () {
    await (await token.approve(b.address, units(50))).wait();
    await assert.rejects(token.connect(b).transferFrom(a.address, c.address, units(51)));
  });

  it("revokes approval to zero and rejects transfer to zero address", async function () {
    await (await token.approve(b.address, units(50))).wait();
    await (await token.approve(b.address, 0n)).wait();
    assert.equal(await token.allowance(a.address, b.address), 0n);
    await assert.rejects(token.transfer(ethers.ZeroAddress, units(1)));
  });
});
