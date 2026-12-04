#!/usr/bin/env node
import { main } from "../dist/src/index.js";

// Exit codes are part of the contract (see docs/03 §6):
//   0 ok · 2 usage · 3 conformance failure · 4 coded Gimbal error
process.exitCode = await main(process.argv.slice(2));
