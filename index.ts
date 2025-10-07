#!/usr/bin/env bun

import { Secp256k1, Signature, TypedData, Address, Hex, AbiFunction } from "ox";
import { RelayActions, Key } from "porto/viem";
import { createClient, http, parseUnits } from "viem";
import { baseSepolia } from "viem/chains";

// <https://sepolia.basescan.org/address/0x129958453Bd389a1F22d93A45316A1Cd6F6f9Dbc> funded with 10 USDC
const EOA = "0x129958453Bd389a1F22d93A45316A1Cd6F6f9Dbc";
// <https://sepolia.basescan.org/address/0xf03d0a0b66b563490e8afc5191e95bf77ebc4082> funded with 0.01 ETH
const MERCHANT_ADDRESS = "0xf03d0a0b66b563490e8afc5191e95bf77ebc4082";
const MERCHANT_PRIVATE_KEY =
  "0x92937814884fb755d9d1baaa6e4c924a8a18cfb122b82ccd8015843f78b1fdd9";
const SESSION_PK =
  "0x4f229029f46286d7de7189877f781ab4daa4925c8ea9ac512f3dec81485a1d3e"; // 0x9c58FEFeE54c2b6428D9e6d7eAB4068073BD7639

const USDC_ADDRESS = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

async function main() {
  // Create viem client
  const client = createClient({
    chain: baseSepolia,
    transport: http("https://rpc.porto.sh"),
  });

  try {
    // // Create key with permissions for USDC transfers
    const sessionKey = Key.fromSecp256k1({
      privateKey: SESSION_PK,
      role: "session",
      feeToken: {
        symbol: "ETH",
        limit: "1", // 1 ETH fee limit
      },
      expiry: Math.floor(new Date("2100-01-01").getTime() / 1000),
      permissions: {
        calls: [
          {
            to: USDC_ADDRESS,
            signature: "approve(address,uint256)",
          },
          {
            to: USDC_ADDRESS,
            signature: "transfer(address,uint256)",
          },
        ],
        spend: [
          {
            period: "day",
            limit: parseUnits("50000", 6), // 50,000 USDC daily limit
            token: USDC_ADDRESS,
          },
        ],
      },
    });

    const keys = await RelayActions.getKeys(client, {
      account: EOA as `0x${string}`,
      chainIds: [baseSepolia.id],
    });

    console.log(
      "Session key added ",
      keys.some((k) => k.hash === sessionKey.hash)
    );

    const receipient = Address.fromPublicKey(
      Secp256k1.createKeyPair().publicKey
    );

    const usdcAbi = [
      {
        inputs: [
          { internalType: "address", name: "to", type: "address" },
          { internalType: "uint256", name: "value", type: "uint256" },
        ],
        name: "transfer",
        outputs: [{ internalType: "bool", name: "", type: "bool" }],
        stateMutability: "nonpayable",
        type: "function",
      },
      {
        inputs: [
          { internalType: "address", name: "spender", type: "address" },
          { internalType: "uint256", name: "value", type: "uint256" },
        ],
        name: "approve",
        outputs: [{ internalType: "bool", name: "", type: "bool" }],
        stateMutability: "nonpayable",
        type: "function",
      },
    ];

    // Transfer 1 USDC
    const transfer = {
      to: USDC_ADDRESS as `0x${string}`,
      data: AbiFunction.encodeData(AbiFunction.fromAbi(usdcAbi, "transfer"), [
        receipient,
        parseUnits("1", 6),
      ]),
      value: 0n,
    };

    const prepare = await RelayActions.prepareCalls(client, {
      account: EOA as `0x${string}`,
      calls: [transfer],
      key: keys[0],
      chain: baseSepolia,
      feePayer: MERCHANT_ADDRESS,
    });

    const feePayload = TypedData.getSignPayload(prepare.typedData);

    const feeSignature = Signature.toHex(
      Secp256k1.sign({
        payload: feePayload,
        privateKey: MERCHANT_PRIVATE_KEY as `0x${string}`,
      })
    );

    console.log("Fee signature generated", feeSignature);

    const signature = Signature.toHex(
      Secp256k1.sign({
        payload: prepare.digest,
        privateKey: SESSION_PK as `0x${string}`,
      })
    );

    const { id } = await RelayActions.sendPreparedCalls(client, {
      context: prepare.context,
      key: keys[0],
      capabilities: {
        feeSignature,
      },
      signature,
    });

    console.log("Calls sent successfully:", {
      bundleId: id,
    });
  } catch (error) {
    console.error("failed:", error);
  }
}

// Run the script
main();
