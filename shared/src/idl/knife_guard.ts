/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/knife_guard.json`.
 */
export type KnifeGuard = {
  "address": "93YfAQJ3RfhCrKofsjHNFYZKbp98AytdyYPXHx7bCGNo",
  "metadata": {
    "name": "knifeGuard",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Knife Guard: a guarded dip-buy escrow (devnet)"
  },
  "instructions": [
    {
      "name": "cancel",
      "docs": [
        "The owner takes the money back at any time while the bid is open."
      ],
      "discriminator": [
        232,
        219,
        223,
        41,
        219,
        236,
        220,
        190
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "bid"
          ]
        },
        {
          "name": "bid",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  105,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "account",
                "path": "bid.bid_id",
                "account": "bid"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "bid"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "guardRefund",
      "docs": [
        "Keeper refunds the owner when the rug rule holds. Refund-only authority:",
        "funds can only go back to the bid owner, and only if the rule is",
        "re-checked true here against the signed snapshot."
      ],
      "discriminator": [
        68,
        203,
        22,
        71,
        101,
        233,
        7,
        9
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "keeper",
          "signer": true
        },
        {
          "name": "bid",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  105,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "bid.owner",
                "account": "bid"
              },
              {
                "kind": "account",
                "path": "bid.bid_id",
                "account": "bid"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "bid"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "docs": [
            "Refund-only: must be a USDC account owned by the bid owner."
          ],
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "snap",
          "type": {
            "defined": {
              "name": "snapshot"
            }
          }
        }
      ]
    },
    {
      "name": "initialize",
      "docs": [
        "One-time setup: who the keeper is, which mint is \"USDC\", where fills go."
      ],
      "discriminator": [
        175,
        175,
        109,
        31,
        13,
        152,
        155,
        237
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "treasury"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "keeper",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "keeperFill",
      "docs": [
        "Keeper fills the bid at the attested price, only if the price reached",
        "the bid AND the guard is not tripped at fill time (re-checked here)."
      ],
      "discriminator": [
        30,
        3,
        245,
        41,
        172,
        136,
        168,
        159
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "keeper",
          "signer": true
        },
        {
          "name": "bid",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  105,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "bid.owner",
                "account": "bid"
              },
              {
                "kind": "account",
                "path": "bid.bid_id",
                "account": "bid"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "bid"
              }
            ]
          }
        },
        {
          "name": "treasury",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "snap",
          "type": {
            "defined": {
              "name": "snapshot"
            }
          }
        }
      ]
    },
    {
      "name": "place",
      "docs": [
        "Escrow `usdc_amount` as a guarded dip bid on a mainnet pool."
      ],
      "discriminator": [
        143,
        53,
        56,
        40,
        41,
        16,
        5,
        75
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "bid",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  105,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "arg",
                "path": "args.bid_id"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "bid"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "placeArgs"
            }
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "bid",
      "discriminator": [
        143,
        246,
        48,
        245,
        42,
        145,
        180,
        88
      ]
    },
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    }
  ],
  "events": [
    {
      "name": "bidClosed",
      "discriminator": [
        34,
        163,
        44,
        172,
        23,
        66,
        254,
        237
      ]
    },
    {
      "name": "bidPlaced",
      "discriminator": [
        135,
        53,
        176,
        83,
        193,
        69,
        108,
        61
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "zeroAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6001,
      "name": "zeroPrice",
      "msg": "Bid price must be greater than zero"
    },
    {
      "code": 6002,
      "name": "badGuard",
      "msg": "Guard parameters are invalid"
    },
    {
      "code": 6003,
      "name": "notOpen",
      "msg": "Bid is not open"
    },
    {
      "code": 6004,
      "name": "notKeeper",
      "msg": "Signer is not the configured keeper"
    },
    {
      "code": 6005,
      "name": "staleSnapshot",
      "msg": "Snapshot is stale or from the future"
    },
    {
      "code": 6006,
      "name": "priceNotReached",
      "msg": "Price has not reached the bid"
    },
    {
      "code": 6007,
      "name": "guardTripped",
      "msg": "Guard is tripped: fill refused"
    },
    {
      "code": 6008,
      "name": "guardNotTripped",
      "msg": "Guard is not tripped: refund refused"
    },
    {
      "code": 6009,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    }
  ],
  "types": [
    {
      "name": "bid",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "bidId",
            "type": "u64"
          },
          {
            "name": "pool",
            "docs": [
              "Mainnet pool address (CoinGecko onchain pool id on Solana)."
            ],
            "type": "pubkey"
          },
          {
            "name": "usdcAmount",
            "type": "u64"
          },
          {
            "name": "bidPrice",
            "docs": [
              "USD per token × PRICE_SCALE."
            ],
            "type": "u64"
          },
          {
            "name": "reserveAtPlaceUsd",
            "docs": [
              "Whole USD."
            ],
            "type": "u64"
          },
          {
            "name": "floorReserveUsd",
            "type": "u64"
          },
          {
            "name": "maxDropBps",
            "type": "u16"
          },
          {
            "name": "priceAtPlace",
            "docs": [
              "USD per token × PRICE_SCALE at placement (keeper-attested, as CoinGecko reported it)."
            ],
            "type": "u64"
          },
          {
            "name": "minPriceDropBps",
            "docs": [
              "v3 guard: a reserve drop counts only with at least this price drop. 0 = reserve only."
            ],
            "type": "u16"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "bidStatus"
              }
            }
          },
          {
            "name": "createdTs",
            "type": "i64"
          },
          {
            "name": "fillPrice",
            "type": "u64"
          },
          {
            "name": "fillTokens",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "vaultBump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "bidClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "bid",
            "type": "pubkey"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "bidStatus"
              }
            }
          },
          {
            "name": "evidenceHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "bidPlaced",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "bid",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "usdcAmount",
            "type": "u64"
          },
          {
            "name": "bidPrice",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "bidStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "open"
          },
          {
            "name": "filled"
          },
          {
            "name": "refunded"
          },
          {
            "name": "cancelled"
          }
        ]
      }
    },
    {
      "name": "config",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "keeper",
            "type": "pubkey"
          },
          {
            "name": "usdcMint",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "placeArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "bidId",
            "type": "u64"
          },
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "usdcAmount",
            "type": "u64"
          },
          {
            "name": "bidPrice",
            "type": "u64"
          },
          {
            "name": "reserveAtPlaceUsd",
            "type": "u64"
          },
          {
            "name": "floorReserveUsd",
            "type": "u64"
          },
          {
            "name": "maxDropBps",
            "type": "u16"
          },
          {
            "name": "priceAtPlace",
            "type": "u64"
          },
          {
            "name": "minPriceDropBps",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "snapshot",
      "docs": [
        "What the keeper attests. `evidence_hash` = sha256 of the cached CoinGecko",
        "responses behind the numbers, so anyone can re-check the decision."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "priceNow",
            "type": "u64"
          },
          {
            "name": "reserveNowUsd",
            "type": "u64"
          },
          {
            "name": "observedTs",
            "type": "i64"
          },
          {
            "name": "evidenceHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    }
  ]
};
